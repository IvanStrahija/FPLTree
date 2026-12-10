import { describe, expect, it } from "vitest";
import { app } from "./api";
import { SEASON } from "./config";
import { buildManifest, cacheControlFor, rawPath } from "./manifest";
import { classifyRawKey } from "./storage/keys";

const S = "2026-27";

describe("raw key allowlist", () => {
  it("accepts every key of the layout", () => {
    const ok: [string, string][] = [
      [`${S}/bootstrap/latest.json`, "bootstrap"],
      [`${S}/live/14.json`, "live"],
      [`${S}/entry/1000001/entry.json`, "entry"],
      [`${S}/entry/1000001/history.json`, "entry"],
      [`${S}/entry/1000001/transfers.json`, "entry"],
      [`${S}/entry/1000001/picks/3.json`, "picks"],
      [`${S}/element-summary/412.json`, "element-summary"],
    ];
    for (const [key, kind] of ok) expect(classifyRawKey(key, S)).toEqual({ key, kind });
  });

  it("rejects traversal and other tricks", () => {
    const bad = [
      "",
      "/",
      `${S}/../2025-26/bootstrap/latest.json`,
      `${S}/live/../../etc/passwd`,
      `../${S}/bootstrap/latest.json`,
      `${S}/live/%2e%2e/1.json`,
      `${S}/live/1.json/`,
      `${S}/live/1.json/extra`,
      `${S}//live/1.json`,
      `/${S}/live/1.json`,
      `${S}/entry/1000001/picks/../history.json`,
      `${S}/entry/1000001/../1/history.json`,
      `${S}/entry/1000001/other.json`,
      `${S}/entry/1000001/history.json?x=1`,
      `${S}/live/1.json\\0`,
      `${S}/live/01.json`,
      `${S}/live/0.json`,
      `${S}/live/1.JSON`,
      `${S}/live/1.jsonx`,
      `${S}/live/1000.json`,
      `${S}/live/latest.json`,
      `${S}/snapshots/1000001.json`,
      `${S}/bootstrap/other.json`,
      `${S}/element-summary/1/2.json`,
      `${S}/entry/0/entry.json`,
      `2025-26/bootstrap/latest.json`,
      `2026x27/bootstrap/latest.json`,
      `${S}/live/1.json\n`,
      `${S}\\live\\1.json`,
    ];
    for (const key of bad) expect(classifyRawKey(key, S), JSON.stringify(key)).toBeNull();
  });

  it("does not treat the season as a pattern", () => {
    expect(classifyRawKey("2026-27/live/1.json", "2026.27")).toBeNull();
    expect(classifyRawKey("2026.27/live/1.json", "2026.27")).not.toBeNull();
  });
});

describe("cache headers", () => {
  it("makes finished-GW objects immutable and the rest short-lived", () => {
    expect(cacheControlFor("live")).toBe("public, max-age=31536000, immutable");
    expect(cacheControlFor("picks")).toBe("public, max-age=31536000, immutable");
    for (const k of ["bootstrap", "entry", "element-summary"] as const) expect(cacheControlFor(k)).toBe("public, max-age=300");
  });
});

describe("buildManifest", () => {
  const input = {
    season: S,
    id: 1000001,
    lastGw: 3,
    pickKeys: [`${S}/entry/1000001/picks/2.json`, `${S}/entry/1000001/picks/1.json`, `${S}/entry/1000001/picks/3.json`, `${S}/entry/1000001/picks/4.json`],
    liveKeys: [1, 2, 3, 4].map((g) => `${S}/live/${g}.json`),
    playerIds: [10, 20],
  };

  it("lists paths under /api/raw/ for everything up to lastGw", () => {
    const r = buildManifest(input);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.manifest).toEqual({
      status: "ready",
      season: S,
      lastGw: 3,
      objects: {
        bootstrap: `/api/raw/${S}/bootstrap/latest.json`,
        entry: `/api/raw/${S}/entry/1000001/entry.json`,
        history: `/api/raw/${S}/entry/1000001/history.json`,
        transfers: `/api/raw/${S}/entry/1000001/transfers.json`,
        picks: { 1: `/api/raw/${S}/entry/1000001/picks/1.json`, 2: `/api/raw/${S}/entry/1000001/picks/2.json`, 3: `/api/raw/${S}/entry/1000001/picks/3.json` },
        live: { 1: `/api/raw/${S}/live/1.json`, 2: `/api/raw/${S}/live/2.json`, 3: `/api/raw/${S}/live/3.json` },
        elementSummaries: { 10: `/api/raw/${S}/element-summary/10.json`, 20: `/api/raw/${S}/element-summary/20.json` },
      },
    });
  });

  it("only offers paths the raw route allows", () => {
    const r = buildManifest(input);
    if (!r.ok) throw new Error("expected ok");
    const o = r.manifest.objects;
    const all = [o.bootstrap, o.entry, o.history, o.transfers, ...Object.values(o.picks), ...Object.values(o.live), ...Object.values(o.elementSummaries)];
    for (const p of all) expect(classifyRawKey(p.slice("/api/raw/".length), S), p).not.toBeNull();
  });

  it("reports what is missing instead of a partial bundle", () => {
    expect(buildManifest({ ...input, liveKeys: [`${S}/live/1.json`, `${S}/live/3.json`] })).toEqual({ ok: false, missing: ["live 2"] });
    expect(buildManifest({ ...input, pickKeys: [] })).toEqual({ ok: false, missing: ["picks"] });
  });

  it("rawPath prefixes the key", () => {
    expect(rawPath("a/b.json")).toBe("/api/raw/a/b.json");
  });
});

// ---- the HTTP surface, with fake bindings ----

interface FakeObj {
  body: string;
  etag: string;
}

function fakeEnv(objects: Record<string, FakeObj>, manager: Record<string, unknown> | null = null) {
  const RAW = {
    async get(key: string, opts?: { onlyIf?: Headers }) {
      const o = objects[key];
      if (!o) return null;
      const meta = { httpEtag: `"${o.etag}"` };
      if (opts?.onlyIf?.get("if-none-match") === meta.httpEtag) return meta; // precondition failed: no body
      return { ...meta, body: new Response(o.body).body };
    },
    async list({ prefix }: { prefix: string }) {
      return { objects: Object.keys(objects).filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false };
    },
  };
  const DB = { prepare: () => ({ bind: () => ({ first: async () => manager, run: async () => ({ meta: { changes: 0 } }) }) }) };
  const allow = { limit: async () => ({ success: true }) };
  return { RAW, DB, POST_LIMITER: allow, GET_LIMITER: allow } as unknown as Env;
}

describe("GET /api/raw/*", () => {
  const key = `${SEASON}/live/3.json`;
  const env = fakeEnv({ [key]: { body: '{"elements":[]}', etag: "abc" }, [`${SEASON}/entry/1/history.json`]: { body: "{}", etag: "h1" } });

  it("streams the object with JSON content type, ETag and immutable caching", async () => {
    const res = await app.request(`/api/raw/${key}`, {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("etag")).toBe('"abc"');
    expect(await res.text()).toBe('{"elements":[]}');
  });

  it("uses a short max-age for mutable objects", async () => {
    const res = await app.request(`/api/raw/${SEASON}/entry/1/history.json`, {}, env);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
  });

  it("answers If-None-Match with 304 and no body", async () => {
    const res = await app.request(`/api/raw/${key}`, { headers: { "if-none-match": '"abc"' } }, env);
    expect(res.status).toBe(304);
    expect(await res.text()).toBe("");
    expect(res.headers.get("etag")).toBe('"abc"');
  });

  it("404s unknown objects and anything off the allowlist", async () => {
    for (const p of [`${SEASON}/live/9.json`, `${SEASON}/live/../../x.json`, `${SEASON}/snapshots/1.json`, "2025-26/live/3.json", `${SEASON}/live/%2e%2e/3.json`]) {
      const res = await app.request(`/api/raw/${p}`, {}, env);
      expect(res.status, p).toBe(404);
    }
  });
});

describe("GET /api/managers/:id/manifest", () => {
  const objects = {
    [`${SEASON}/entry/5/picks/1.json`]: { body: "{}", etag: "p" },
    [`${SEASON}/live/1.json`]: { body: "{}", etag: "l" },
  };
  const row = (status: string) => ({
    id: 5, season: SEASON, status, error: null, last_gw_synced: 1, last_refreshed_at: 1, last_seen_at: Date.now(), progress_have: 1, progress_need: 2, player_ids: "[7]",
  });

  it("returns the manifest for a ready Manager", async () => {
    const res = await app.request("/api/managers/5/manifest", {}, fakeEnv(objects, row("ready")));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; objects: { elementSummaries: Record<string, string> } };
    expect(body.status).toBe("ready");
    expect(body.objects.elementSummaries[7]).toBe(`/api/raw/${SEASON}/element-summary/7.json`);
  });
  it("409s with the status while syncing, 404s unknown teams, 400s bad ids", async () => {
    expect((await app.request("/api/managers/5/manifest", {}, fakeEnv(objects, row("syncing")))).status).toBe(409);
    expect((await app.request("/api/managers/5/manifest", {}, fakeEnv(objects, null))).status).toBe(404);
    expect((await app.request("/api/managers/abc/manifest", {}, fakeEnv(objects, null))).status).toBe(400);
  });
  it("409s when a played GW has no live data", async () => {
    const res = await app.request("/api/managers/5/manifest", {}, fakeEnv({ [`${SEASON}/entry/5/picks/1.json`]: { body: "{}", etag: "p" } }, row("ready")));
    expect(res.status).toBe(409);
  });
  it("keeps the old snapshot route as 410", async () => {
    const res = await app.request("/api/managers/5/snapshot", {}, fakeEnv({}, null));
    expect(res.status).toBe(410);
    expect(JSON.stringify(await res.json())).toContain("/bundle");
  });
});
