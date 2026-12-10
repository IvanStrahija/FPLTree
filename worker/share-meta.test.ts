import { describe, expect, it } from "vitest";
import { app } from "./api";
import { buildShareMeta, cleanTeamName, MAX_NAME_CHARS, parseGw, readTeamSummary, serveIndex, SHARE_DESCRIPTION } from "./share-meta";
import { createTestEnv, insertManager } from "./testing";

// The HTMLRewriter step itself only exists in workerd; it is checked with `wrangler dev` (see the todo).

const SHELL = "<html>shell</html>";
const entryKey = (id: number) => `2026-27/entry/${id}/entry.json`;
const historyKey = (id: number) => `2026-27/entry/${id}/history.json`;

function withAssets(opts: Parameters<typeof createTestEnv>[0] = {}) {
  const t = createTestEnv(opts);
  const calls: string[] = [];
  (t.env as unknown as { ASSETS: Fetcher }).ASSETS = {
    async fetch(req: Request) {
      calls.push(req.url);
      return new Response(SHELL, { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  } as unknown as Fetcher;
  return { ...t, calls };
}

const readyObjects = (id: number, name = "Fake XI") => ({
  [entryKey(id)]: { body: JSON.stringify({ name, player_first_name: "REAL", player_last_name: "PERSON" }) },
  [historyKey(id)]: { body: JSON.stringify({ current: [{ event: 1, total_points: 60 }, { event: 2, total_points: 131 }] }) },
});

describe("parseGw", () => {
  it("accepts 1..38 only", () => {
    expect(parseGw("1")).toBe(1);
    expect(parseGw("38")).toBe(38);
    for (const bad of [null, "", "0", "39", "01", "-1", "1.5", "1e1", "+2", " 3", "3 ", "abc", "99", '2"><script>'])
      expect(parseGw(bad)).toBeNull();
  });
});

describe("cleanTeamName", () => {
  it("keeps short names and trims", () => {
    expect(cleanTeamName("  Fake   XI \n")).toBe("Fake XI");
  });
  it("truncates to 40 characters with an ellipsis, by code point", () => {
    const out = cleanTeamName("x".repeat(100));
    expect(Array.from(out).length).toBe(MAX_NAME_CHARS);
    expect(out.endsWith("…")).toBe(true);
    expect(Array.from(cleanTeamName("⚽".repeat(41))).length).toBe(MAX_NAME_CHARS);
    expect(cleanTeamName("y".repeat(40))).toBe("y".repeat(40));
  });
  it("replaces control and bidi characters", () => {
    expect(cleanTeamName("a\u0000b\u202ec\u2028d")).toBe("a b c d");
  });
});

describe("buildShareMeta", () => {
  it("builds the title, description and canonical url", () => {
    const m = buildShareMeta({ id: 42, name: "Fake XI", total: 131, event: 2, gw: null });
    expect(m.title).toBe("Fake XI's FPL season as a tree · 131 pts after GW2");
    expect(m.description).toBe(SHARE_DESCRIPTION);
    expect(m.url).toBe("https://fpltree.fplhindsight.workers.dev/?team=42");
  });
  it("adds &gw=N for a valid gw", () => {
    expect(buildShareMeta({ id: 42, name: "A", total: 1, event: 1, gw: 7 }).url).toBe(
      "https://fpltree.fplhindsight.workers.dev/?team=42&gw=7",
    );
  });
  it("truncates long names inside the title", () => {
    const m = buildShareMeta({ id: 1, name: "n".repeat(60), total: 5, event: 1, gw: null });
    expect(m.title.startsWith("n".repeat(39) + "…'s FPL season")).toBe(true);
  });
  it("leaves escaping to the rewriter: the url never contains raw query input", () => {
    expect(buildShareMeta({ id: 9, name: "<b>&\"", total: 1, event: 1, gw: parseGw('1"><x>') }).url).toBe(
      "https://fpltree.fplhindsight.workers.dev/?team=9",
    );
  });
});

describe("readTeamSummary", () => {
  it("reads name, latest total and event, and not the person's name", async () => {
    const t = withAssets({ objects: readyObjects(5) });
    expect(await readTeamSummary(t.env, 5)).toEqual({ name: "Fake XI", total: 131, event: 2 });
    expect(JSON.stringify(await readTeamSummary(t.env, 5))).not.toContain("REAL");
  });
  it("is null for missing, empty or malformed data", async () => {
    expect(await readTeamSummary(withAssets().env, 5)).toBeNull();
    const empty = { ...readyObjects(5), [historyKey(5)]: { body: '{"current":[]}' } };
    expect(await readTeamSummary(withAssets({ objects: empty }).env, 5)).toBeNull();
    const noName = { ...readyObjects(5), [entryKey(5)]: { body: '{"name":"  "}' } };
    expect(await readTeamSummary(withAssets({ objects: noName }).env, 5)).toBeNull();
    const badTotal = { ...readyObjects(5), [historyKey(5)]: { body: '{"current":[{"event":2,"total_points":"x"}]}' } };
    expect(await readTeamSummary(withAssets({ objects: badTotal }).env, 5)).toBeNull();
  });
});

describe("serveIndex pass-through", () => {
  const get = (t: ReturnType<typeof withAssets>, qs: string) => serveIndex(new Request(`https://x.test/${qs}`), t.env);

  it("returns the asset response untouched without a valid team", async () => {
    const t = withAssets({ objects: readyObjects(5) });
    insertManager(t.sql, { id: 5, status: "ready", lastGw: 2 });
    for (const qs of ["", "?team=", "?team=abc", "?team=0", "?team=05", "?team=99999999999", "?team=5.5", "?gw=3"]) {
      const res = await get(t, qs);
      expect(await res.text()).toBe(SHELL);
    }
    expect(t.calls.length).toBe(8);
    expect(t.gets).toEqual([]); // no R2 reads
  });

  it("passes through for an unknown team", async () => {
    const t = withAssets({ objects: readyObjects(5) });
    expect(await (await get(t, "?team=5")).text()).toBe(SHELL);
    expect(t.gets).toEqual([]);
  });

  it("passes through for a team that is not ready", async () => {
    for (const status of ["pending", "syncing", "error"]) {
      const t = withAssets({ objects: readyObjects(5) });
      insertManager(t.sql, { id: 5, status });
      expect(await (await get(t, "?team=5")).text()).toBe(SHELL);
      expect(t.gets).toEqual([]);
    }
  });

  it("passes through when a ready team's objects are missing", async () => {
    const t = withAssets();
    insertManager(t.sql, { id: 5, status: "ready", lastGw: 2 });
    expect(await (await get(t, "?team=5")).text()).toBe(SHELL);
    expect(t.calls.length).toBe(1);
  });

  it("is wired to GET / in the app", async () => {
    const t = withAssets();
    const res = await app.request("/?team=nope", {}, t.env);
    expect(await res.text()).toBe(SHELL);
  });
});
