import { afterEach, describe, expect, it, vi } from "vitest";
import { app, CAPACITY_ERROR } from "./api";
import { ERROR_RETRY_AFTER_MS, SEASON, STALE_SYNC_AFTER_MS } from "./config";
import { isBrowserSameOrigin, rateLimitKey, secondsUntilNextUtcDay } from "./guards";
import { runArchive } from "./ingest/archive";
import { createTestDb, createTestEnv, insertManager, SAME_ORIGIN } from "./testing";

const post = (env: Env, id: number | string, headers: Record<string, string> = SAME_ORIGIN) =>
  app.request(`/api/managers/${id}`, { method: "POST", headers }, env);

const managerRow = (sql: ReturnType<typeof createTestEnv>["sql"], id: number) =>
  sql.prepare("SELECT * FROM managers WHERE id = ?").get(id) as Record<string, unknown> | undefined;
const budgetN = (sql: ReturnType<typeof createTestEnv>["sql"]) =>
  (sql.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM budget").get() as { n: number }).n;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("H1: daily new-manager budget and total cap", () => {
  it("lets unknown ids through until the daily budget is used, then 503s with Retry-After", async () => {
    const t = createTestEnv({ vars: { DAILY_NEW_MANAGERS: "2" } });
    expect((await post(t.env, 101)).status).toBe(202);
    expect((await post(t.env, 102)).status).toBe(202);
    const res = await post(t.env, 103);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: CAPACITY_ERROR });
    expect(CAPACITY_ERROR).toBe("FPLTree is at capacity for today, try again tomorrow");
    const retry = Number(res.headers.get("retry-after"));
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(86_400);
    expect(managerRow(t.sql, 103)).toBeUndefined();
    expect(t.sent).toEqual([
      { t: "sync", id: 101 },
      { t: "sync", id: 102 },
    ]);
  });

  it("never spends budget on known ids or on GETs", async () => {
    const t = createTestEnv({ vars: { DAILY_NEW_MANAGERS: "1" } });
    expect((await post(t.env, 101)).status).toBe(202);
    expect(budgetN(t.sql)).toBe(1);
    // budget is empty now, but the known id and reads still work
    for (let i = 0; i < 3; i++) expect((await post(t.env, 101)).status).toBe(202);
    expect((await app.request("/api/managers/101", {}, t.env)).status).toBe(200);
    expect((await app.request("/api/managers/999", {}, t.env)).status).toBe(404);
    expect((await app.request("/api/managers/999/bundle", {}, t.env)).status).toBe(404);
    expect((await app.request("/api/managers/999/manifest", {}, t.env)).status).toBe(404);
    expect(budgetN(t.sql)).toBe(1);
    expect(t.sent.length).toBe(1);
  });

  it("starts a new budget on the next UTC day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T23:59:00Z"));
    const t = createTestEnv({ vars: { DAILY_NEW_MANAGERS: "1" } });
    expect((await post(t.env, 101)).status).toBe(202);
    const blocked = await post(t.env, 102);
    expect(blocked.status).toBe(503);
    expect(Number(blocked.headers.get("retry-after"))).toBe(60);
    vi.setSystemTime(new Date("2026-12-11T00:00:01Z"));
    expect((await post(t.env, 102)).status).toBe(202);
    expect(t.sql.prepare("SELECT day, n FROM budget ORDER BY day").all().map((r) => ({ ...r }))).toEqual([
      { day: "2026-12-10", n: 1 },
      { day: "2026-12-11", n: 1 },
    ]);
  });

  it("enforces MAX_TOTAL_MANAGERS", async () => {
    const t = createTestEnv({ vars: { MAX_TOTAL_MANAGERS: "2" } });
    expect((await post(t.env, 101)).status).toBe(202);
    expect((await post(t.env, 102)).status).toBe(202);
    const res = await post(t.env, 103);
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe(CAPACITY_ERROR);
    expect(managerRow(t.sql, 103)).toBeUndefined();
    expect(budgetN(t.sql)).toBe(2); // the failed attempt did not burn budget
    expect((await post(t.env, 101)).status).toBe(202); // known ids are fine at the cap
  });

  it("is atomic: concurrent POSTs never exceed the budget", async () => {
    const t = createTestEnv({ vars: { DAILY_NEW_MANAGERS: "3" } });
    const results = await Promise.all([201, 202, 203, 204, 205, 206].map((id) => post(t.env, id)));
    expect(results.filter((r) => r.status === 202).length).toBe(3);
    expect(results.filter((r) => r.status === 503).length).toBe(3);
    expect(budgetN(t.sql)).toBe(3);
    expect((t.sql.prepare("SELECT COUNT(*) AS n FROM managers").get() as { n: number }).n).toBe(3);
  });

  it("two POSTs for the same new id use one slot and one sync message", async () => {
    const t = createTestEnv({ vars: { DAILY_NEW_MANAGERS: "5" } });
    const [a, b] = await Promise.all([post(t.env, 301), post(t.env, 301)]);
    expect([a.status, b.status]).toEqual([202, 202]);
    expect(budgetN(t.sql)).toBe(1);
    expect(t.sent).toEqual([{ t: "sync", id: 301 }]);
  });

  it("accepts ids up to 20,000,000 only", async () => {
    const t = createTestEnv();
    expect((await post(t.env, 20_000_000)).status).toBe(202);
    expect((await post(t.env, 20_000_001)).status).toBe(400);
    expect((await app.request("/api/managers/20000001", {}, t.env)).status).toBe(400);
  });

  it("defaults to 100 new managers a day", async () => {
    const t = createTestEnv();
    const ids = Array.from({ length: 101 }, (_, i) => 1000 + i);
    const statuses: number[] = [];
    for (const id of ids) statuses.push((await post(t.env, id)).status);
    expect(statuses.filter((s) => s === 202).length).toBe(100);
    expect(statuses[100]).toBe(503);
  });
});

describe("H1: last_seen_at", () => {
  it("is set on registration and touched at most once a day", async () => {
    const t = createTestEnv({ objects: {} });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
    await post(t.env, 401);
    const first = managerRow(t.sql, 401)?.last_seen_at as number;
    expect(first).toBe(Date.parse("2026-12-10T10:00:00Z"));

    vi.setSystemTime(new Date("2026-12-10T20:00:00Z")); // same day: no write
    await post(t.env, 401);
    expect(managerRow(t.sql, 401)?.last_seen_at).toBe(first);

    vi.setSystemTime(new Date("2026-12-11T10:00:01Z")); // a day later: touched
    await post(t.env, 401);
    await new Promise((r) => setTimeout(r, 0));
    expect(managerRow(t.sql, 401)?.last_seen_at).toBe(Date.parse("2026-12-11T10:00:01Z"));
  });

  it("is touched by manifest and bundle reads of a ready manager", async () => {
    const old = Date.now() - 3 * 86_400_000;
    const t = createTestEnv({ objects: {} });
    insertManager(t.sql, { id: 501, status: "ready", lastGw: 1, lastSeenAt: old, playerIds: "[]" });
    insertManager(t.sql, { id: 502, status: "ready", lastGw: 1, lastSeenAt: old, playerIds: "[]" });
    await app.request("/api/managers/501/manifest", {}, t.env); // 409: data incomplete, still counts as opened
    await app.request("/api/managers/502/bundle", {}, t.env);
    await new Promise((r) => setTimeout(r, 0));
    expect(managerRow(t.sql, 501)?.last_seen_at as number).toBeGreaterThan(old);
    expect(managerRow(t.sql, 502)?.last_seen_at as number).toBeGreaterThan(old);
  });

  it("migration 0002 marks existing rows as seen now and existing GWs as fanned out", () => {
    const { sql } = createTestDb((db) => {
      db.exec("INSERT INTO managers (id, season, first_seen_at, updated_at) VALUES (1, '2026-27', 1000, 1000)");
      db.exec("INSERT INTO gameweeks (season, id, finished, archived_at) VALUES ('2026-27', 1, 1, 5000), ('2026-27', 2, 1, NULL)");
    });
    const m = sql.prepare("SELECT last_seen_at AS t FROM managers").get() as { t: number };
    expect(Math.abs(m.t - Date.now())).toBeLessThan(60_000);
    expect(sql.prepare("SELECT id, fanned_out_at AS f FROM gameweeks ORDER BY id").all().map((r) => ({ ...r }))).toEqual([
      { id: 1, f: 5000 },
      { id: 2, f: null },
    ]);
    expect(sql.prepare("SELECT COUNT(*) AS n FROM budget").get()).toEqual({ n: 0 });
  });
});

describe("M1: no stuck rows, retryable fan-out", () => {
  it("marks the row retryable (not pending forever) when the queue send fails, and retries on the next POST", async () => {
    const failing = createTestEnv({ sendFails: true });
    const res = await post(failing.env, 601);
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("60");
    const row = managerRow(failing.sql, 601);
    expect(row?.status).toBe("error");
    expect(row?.status).not.toBe("pending");

    // same database, queue healthy again: the next POST starts the sync without using budget
    const budgetBefore = budgetN(failing.sql);
    const sent: unknown[] = [];
    const healthy = { ...(failing.env as unknown as Record<string, unknown>), INGEST: { send: async (m: unknown) => void sent.push(m) } } as unknown as Env;
    expect((await post(healthy, 601)).status).toBe(202);
    expect(sent).toEqual([{ t: "sync", id: 601 }]);
    expect(managerRow(failing.sql, 601)?.status).toBe("pending");
    expect(budgetN(failing.sql)).toBe(budgetBefore);
  });

  it("marks a reopened (previously errored) manager retryable too when the send fails", async () => {
    const t = createTestEnv({ sendFails: true });
    insertManager(t.sql, { id: 602, status: "error", error: "old", updatedAt: Date.now() - ERROR_RETRY_AFTER_MS - 1000 });
    expect((await post(t.env, 602)).status).toBe(503);
    expect(managerRow(t.sql, 602)?.status).toBe("error");
    expect(managerRow(t.sql, 602)?.updated_at as number).toBeLessThanOrEqual(Date.now() - ERROR_RETRY_AFTER_MS);
  });

  it("re-enqueues a pending/syncing manager with no progress for 3+ minutes, once", async () => {
    const t = createTestEnv();
    insertManager(t.sql, { id: 603, status: "pending", updatedAt: Date.now() - STALE_SYNC_AFTER_MS - 1000 });
    insertManager(t.sql, { id: 604, status: "syncing", updatedAt: Date.now() - STALE_SYNC_AFTER_MS - 1000 });
    insertManager(t.sql, { id: 605, status: "syncing", updatedAt: Date.now() - 60_000 }); // recent progress
    for (const id of [603, 604, 605]) expect((await post(t.env, id)).status).toBe(202);
    expect(t.sent).toEqual([
      { t: "sync", id: 603 },
      { t: "sync", id: 604 },
    ]);
    // stamped: a second POST right away does not enqueue again
    await post(t.env, 603);
    await post(t.env, 604);
    expect(t.sent.length).toBe(2);
  });

  it("does not re-enqueue ready managers", async () => {
    const t = createTestEnv();
    insertManager(t.sql, { id: 606, status: "ready", updatedAt: Date.now() - 10 * 86_400_000 });
    expect((await post(t.env, 606)).status).toBe(200);
    expect(t.sent).toEqual([]);
  });

  describe("GW fan-out", () => {
    const setup = () => {
      const t = createTestEnv();
      const day = 86_400_000;
      const now = Date.now();
      insertManager(t.sql, { id: 1, status: "ready", lastSeenAt: now });
      insertManager(t.sql, { id: 2, status: "pending", lastSeenAt: now - 29 * day });
      insertManager(t.sql, { id: 3, status: "ready", lastSeenAt: now - 31 * day }); // ghost: not seen for 30 days
      insertManager(t.sql, { id: 4, status: "error", lastSeenAt: now });
      t.sql.prepare("INSERT INTO gameweeks (season, id, finished, archived_at) VALUES (?, 1, 1, ?)").run(SEASON, now);
      return t;
    };
    const fannedOutAt = (t: ReturnType<typeof setup>) =>
      (t.sql.prepare("SELECT fanned_out_at AS f FROM gameweeks WHERE id = 1").get() as { f: number | null }).f;

    it("only goes to managers seen in the last 30 days that are not errored", async () => {
      const t = setup();
      const r = await runArchive(t.env, { resume: true });
      expect(r.fannedOut).toBe(true);
      expect(t.sent).toEqual([
        { t: "sync", id: 1 },
        { t: "sync", id: 2 },
      ]);
      expect(fannedOutAt(t)).not.toBeNull();
    });

    it("retries a failed fan-out on the next cron and does not repeat a finished one", async () => {
      const t = setup();
      const sendBatch = vi.spyOn(t.INGEST, "sendBatch").mockRejectedValueOnce(new Error("queue down"));
      await expect(runArchive(t.env, { resume: true })).rejects.toThrow("queue down");
      expect(fannedOutAt(t)).toBeNull();

      const r = await runArchive(t.env, { resume: true });
      expect(r.fannedOut).toBe(true);
      expect(sendBatch).toHaveBeenCalledTimes(2);
      expect(fannedOutAt(t)).not.toBeNull();

      const again = await runArchive(t.env, { resume: true });
      expect(again.fannedOut).toBe(false);
      expect(sendBatch).toHaveBeenCalledTimes(2);
    });
  });
});

describe("M2: rate-limit keys and browser-only POST", () => {
  it("keys IPv4 as is and IPv6 by /64", () => {
    expect(rateLimitKey("203.0.113.7")).toBe("203.0.113.7");
    expect(rateLimitKey(undefined)).toBe("local");
    const a = rateLimitKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(a).toBe("2001:db8:1:2::/64");
    expect(rateLimitKey("2001:db8:1:2::1")).toBe(a); // compressed form, same /64
    expect(rateLimitKey("2001:0DB8:0001:0002:0000:0000:0000:0001")).toBe(a);
    expect(rateLimitKey("2001:db8:1:3::1")).not.toBe(a);
    expect(rateLimitKey("::1")).toBe("0:0:0:0::/64");
    expect(rateLimitKey("2001:db8::")).toBe("2001:db8:0:0::/64");
    expect(rateLimitKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(rateLimitKey("not an ip")).toBe("not an ip");
  });

  it("uses the /64 as the limiter key for POST and GET", async () => {
    const t = createTestEnv();
    await app.request(
      "/api/managers/701",
      { method: "POST", headers: { ...SAME_ORIGIN, "cf-connecting-ip": "2001:db8:aaaa:bbbb:1:2:3:4" } },
      t.env,
    );
    await app.request("/api/managers/701/bundle", { headers: { "cf-connecting-ip": "2001:db8:aaaa:bbbb:9::9" } }, t.env);
    expect(t.postKeys).toEqual(["2001:db8:aaaa:bbbb::/64"]);
    expect(t.getKeys).toEqual(["2001:db8:aaaa:bbbb::/64"]);
  });

  it("detects same-origin browsers", () => {
    const r = (headers: Record<string, string>) => new Request("https://fpltree.example/api/managers/1", { method: "POST", headers });
    expect(isBrowserSameOrigin(r({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isBrowserSameOrigin(r({ "sec-fetch-site": "none" }))).toBe(true);
    expect(isBrowserSameOrigin(r({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isBrowserSameOrigin(r({ "sec-fetch-site": "same-site" }))).toBe(false);
    expect(isBrowserSameOrigin(r({ origin: "https://fpltree.example" }))).toBe(true);
    expect(isBrowserSameOrigin(r({ origin: "https://evil.example" }))).toBe(false);
    expect(isBrowserSameOrigin(r({ origin: "https://fpltree.example.evil.example" }))).toBe(false);
    expect(isBrowserSameOrigin(r({}))).toBe(false);
    // Fetch Metadata wins over a (forged-looking) matching Origin
    expect(isBrowserSameOrigin(r({ "sec-fetch-site": "cross-site", origin: "https://fpltree.example" }))).toBe(false);
  });

  it("403s a cross-site or header-less POST before touching the limiter, D1 or the queue", async () => {
    const t = createTestEnv();
    const cases: Record<string, string>[] = [{ "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { origin: "https://evil.example" }, {}];
    for (const headers of cases) {
      const res = await post(t.env, 702, headers);
      expect(res.status, JSON.stringify(headers)).toBe(403);
    }
    expect(t.postKeys).toEqual([]);
    expect(t.sent).toEqual([]);
    expect(managerRow(t.sql, 702)).toBeUndefined();
    expect(budgetN(t.sql)).toBe(0);
  });

  it("accepts an Origin equal to the request's own origin", async () => {
    const t = createTestEnv();
    const res = await app.request("http://fpltree.example/api/managers/703", { method: "POST", headers: { origin: "http://fpltree.example" } }, t.env);
    expect(res.status).toBe(202);
  });

  it("429s when the POST limiter says no, without spending budget", async () => {
    const t = createTestEnv({ postAllowed: false });
    const res = await post(t.env, 704);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(budgetN(t.sql)).toBe(0);
  });

  it("limits manifest and bundle with the GET limiter, not the status poll or raw", async () => {
    const t = createTestEnv({ getAllowed: false });
    expect((await app.request("/api/managers/705/manifest", {}, t.env)).status).toBe(429);
    expect((await app.request("/api/managers/705/bundle", {}, t.env)).status).toBe(429);
    expect((await app.request("/api/managers/705", {}, t.env)).status).toBe(404); // not limited
    expect((await app.request(`/api/raw/${SEASON}/live/1.json`, {}, t.env)).status).toBe(404); // not limited
    expect(t.getKeys.length).toBe(2);
  });

  it("computes the seconds until the next UTC midnight", () => {
    expect(secondsUntilNextUtcDay(Date.parse("2026-12-10T23:59:00Z"))).toBe(60);
    expect(secondsUntilNextUtcDay(Date.parse("2026-12-10T00:00:00Z"))).toBe(86_400);
  });
});

describe("M3: API security headers", () => {
  const expected = {
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "same-origin",
  };
  const has = (res: Response) => {
    for (const [k, v] of Object.entries(expected)) expect(res.headers.get(k), k).toBe(v);
  };

  it("sets them on JSON, errors, 304 and streamed responses", async () => {
    const t = createTestEnv({
      objects: { [`${SEASON}/live/3.json`]: { body: "{}", etag: "abc" } },
    });
    has(await app.request("/api/health", {}, t.env));
    has(await app.request("/api/managers/abc", {}, t.env)); // 400
    has(await app.request("/api/nope", {}, t.env)); // 404
    has(await post(t.env, 801, {})); // 403
    has(await app.request(`/api/raw/${SEASON}/live/3.json`, {}, t.env));
    has(await app.request(`/api/raw/${SEASON}/live/3.json`, { headers: { "if-none-match": '"abc"' } }, t.env));
  });

  it("also covers responses served from the Cache API (their headers may be immutable)", async () => {
    const cached = Response.redirect("https://x.example/", 302); // headers are immutable on this Response
    expect(() => cached.headers.set("a", "b")).toThrow();
    const cacheMatch = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("caches", { default: { match: cacheMatch, put: vi.fn() } });
    try {
      const t = createTestEnv();
      const res = await app.request(`/api/raw/${SEASON}/live/3.json`, {}, t.env);
      expect(cacheMatch).toHaveBeenCalled();
      has(res);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("L2: raw cache key", () => {
  const key = `${SEASON}/live/3.json`;

  it("rejects query strings with 400 and never reaches R2 or the cache", async () => {
    const t = createTestEnv({ objects: { [key]: { body: "{}" } } });
    const match = vi.fn(async () => undefined);
    vi.stubGlobal("caches", { default: { match, put: vi.fn() } });
    try {
      for (const q of ["?cb=1", "?x=%00", "?a=b&c=d"]) {
        expect((await app.request(`/api/raw/${key}${q}`, {}, t.env)).status, q).toBe(400);
      }
      expect(match).not.toHaveBeenCalled();
      expect(t.gets).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("builds the cache key from the path only (no request headers)", async () => {
    const t = createTestEnv({ objects: { [key]: { body: '{"a":1}' } } });
    const match = vi.fn(async (_req: Request) => undefined);
    const put = vi.fn(async (_req: Request, _res: Response) => {});
    vi.stubGlobal("caches", { default: { match, put } });
    try {
      const res = await app.request(`http://h.example/api/raw/${key}`, { headers: { range: "bytes=0-1", "x-evil": "1" } }, t.env);
      expect(res.status).toBe(200);
      await res.text();
      const k = match.mock.calls[0]?.[0] as Request;
      expect(k.url).toBe(`http://h.example/api/raw/${key}`);
      expect(k.headers.get("range")).toBeNull();
      expect(k.headers.get("x-evil")).toBeNull();
      expect(put).toHaveBeenCalledTimes(1);
      expect((put.mock.calls[0]?.[0] as Request).url).toBe(k.url);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
