import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "./api";
import { bundleEtag, bundleSegments, etagMatches, streamBundle, type BundleSegment } from "./bundle";
import { SEASON } from "./config";
import { buildManifest } from "./manifest";
import { createTestEnv, insertManager, type FakeObject } from "./testing";

afterEach(() => vi.restoreAllMocks());

const S = SEASON;
const K = {
  bootstrap: `${S}/bootstrap/latest.json`,
  entry: (id: number) => `${S}/entry/${id}/entry.json`,
  history: (id: number) => `${S}/entry/${id}/history.json`,
  transfers: (id: number) => `${S}/entry/${id}/transfers.json`,
  picks: (id: number, gw: number) => `${S}/entry/${id}/picks/${gw}.json`,
  live: (gw: number) => `${S}/live/${gw}.json`,
  element: (pid: number) => `${S}/element-summary/${pid}.json`,
};

const KEYS = ["bootstrap", "entry", "history", "transfers", "picks", "live", "elementSummaries"];

/** Raw objects with awkward bytes: whitespace, newlines, unicode, escaped quotes. Must come out unchanged. */
function rawObjects(id: number, gws: number[], players: number[]): Record<string, FakeObject> {
  const o: Record<string, FakeObject> = {
    [K.bootstrap]: { body: '{ "events": [ {"id":1} ],\n "teams":[{"name":"Atlético \\"Madrid\\" ✓"}] }\n' },
    [K.entry(id)]: { body: '{"id":' + id + ',"name":"Team é"}' },
    [K.history(id)]: { body: '{"current":[]}' },
    [K.transfers(id)]: { body: "[]" },
  };
  for (const g of gws) {
    o[K.picks(id, g)] = { body: `{"picks":[],"gw":${g}}` };
    o[K.live(g)] = { body: `{"elements":[{"id":${g}}]}\n` };
  }
  for (const p of players) o[K.element(p)] = { body: `{"history":[],"p":${p}}` };
  return o;
}

async function drain(body: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(body).text();
}

describe("bundleSegments + streamBundle", () => {
  const manifestFor = (id: number, gws: number[], players: number[]) => {
    const r = buildManifest({
      season: S,
      id,
      lastGw: Math.max(...gws),
      pickKeys: gws.map((g) => K.picks(id, g)),
      liveKeys: gws.map((g) => K.live(g)),
      playerIds: players,
    });
    if (!r.ok) throw new Error("manifest not ok");
    return r.manifest;
  };
  const open = (objects: Record<string, FakeObject>) => async (key: string) =>
    objects[key] ? (new Response(objects[key].body).body as ReadableStream<Uint8Array>) : null;

  it("assembles valid JSON with exactly the RawFplBundle keys, bytes unchanged", async () => {
    const objects = rawObjects(7, [1, 2, 3], [11, 12]);
    const { body, done } = streamBundle(bundleSegments(manifestFor(7, [1, 2, 3], [11, 12])), open(objects));
    const text = await drain(body);
    await done;
    const parsed = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(KEYS);
    expect(parsed.bootstrap).toEqual(JSON.parse(objects[K.bootstrap]!.body));
    expect(parsed.entry).toEqual({ id: 7, name: "Team é" });
    expect(parsed.history).toEqual({ current: [] });
    expect(parsed.transfers).toEqual([]);
    expect(Object.keys(parsed.picks as object)).toEqual(["1", "2", "3"]);
    expect(Object.keys(parsed.live as object)).toEqual(["1", "2", "3"]);
    expect(Object.keys(parsed.elementSummaries as object)).toEqual(["11", "12"]);
    expect((parsed.live as Record<string, unknown>)["2"]).toEqual({ elements: [{ id: 2 }] });
    expect((parsed.elementSummaries as Record<string, unknown>)["12"]).toEqual({ history: [], p: 12 });
    // byte-for-byte: every raw object appears verbatim in the output (nothing was re-serialised)
    for (const o of Object.values(objects)) expect(text).toContain(o.body);
  });

  it("is a plain concatenation: the output is the literals and the raw bodies in order", async () => {
    const objects = rawObjects(7, [1], [11]);
    const { body } = streamBundle(bundleSegments(manifestFor(7, [1], [11])), open(objects));
    expect(await drain(body)).toBe(
      `{"bootstrap":${objects[K.bootstrap]!.body},"entry":${objects[K.entry(7)]!.body},"history":${objects[K.history(7)]!.body},` +
        `"transfers":${objects[K.transfers(7)]!.body},"picks":{"1":${objects[K.picks(7, 1)]!.body}},` +
        `"live":{"1":${objects[K.live(1)]!.body}},"elementSummaries":{"11":${objects[K.element(11)]!.body}}}`,
    );
  });

  it("handles a realistic size (14 GWs, 40 players, MBs of bytes) and keeps order", async () => {
    const gws = Array.from({ length: 14 }, (_, i) => i + 1);
    const players = Array.from({ length: 40 }, (_, i) => 100 + i);
    const objects = rawObjects(7, gws, players);
    objects[K.bootstrap] = { body: JSON.stringify({ events: [], pad: "x".repeat(1_800_000) }) };
    for (const g of gws) objects[K.live(g)] = { body: JSON.stringify({ elements: [], pad: "y".repeat(465_000), g }) };
    const { body, done } = streamBundle(bundleSegments(manifestFor(7, gws, players)), open(objects));
    const text = await drain(body);
    await done;
    expect(text.length).toBeGreaterThan(8_000_000);
    const parsed = JSON.parse(text) as { live: Record<string, { g: number }>; picks: Record<string, unknown>; elementSummaries: Record<string, unknown> };
    expect(Object.keys(parsed.live).length).toBe(14);
    expect(parsed.live["9"]?.g).toBe(9);
    expect(Object.keys(parsed.elementSummaries).length).toBe(40);
  });

  it("opens objects only a few ahead of the one being piped", async () => {
    const objects = rawObjects(7, [1, 2, 3, 4, 5, 6], [11, 12, 13, 14]);
    const keysOpened: string[] = [];
    let consumed = 0;
    let maxAhead = 0;
    const segs = bundleSegments(manifestFor(7, [1, 2, 3, 4, 5, 6], [11, 12, 13, 14]));
    const { body } = streamBundle(
      segs,
      async (key) => {
        keysOpened.push(key);
        maxAhead = Math.max(maxAhead, keysOpened.length - consumed);
        const b = new Response(objects[key]!.body).body as ReadableStream<Uint8Array>;
        // count an object as consumed once its stream has been fully read
        return b.pipeThrough(new TransformStream({ flush: () => void consumed++ }));
      },
      2,
    );
    await drain(body);
    expect(keysOpened.length).toBe(4 + 6 + 6 + 4);
    expect(maxAhead).toBeLessThanOrEqual(3);
  });

  it("aborts the stream (a failed download, not silently wrong JSON) when an object is missing", async () => {
    const objects = rawObjects(7, [1, 2], [11]);
    delete objects[K.element(11)];
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { body, done } = streamBundle(bundleSegments(manifestFor(7, [1, 2], [11])), open(objects));
    await expect(drain(body)).rejects.toThrow();
    await done; // never rejects
    expect(errors).toHaveBeenCalled();
  });

  it("accepts zero-length string segments and an empty element map", async () => {
    const segs: BundleSegment[] = ["{", '"a":', { key: "k" }, "}"];
    const { body } = streamBundle(segs, async () => new Response("[1,2]").body as ReadableStream<Uint8Array>);
    expect(JSON.parse(await drain(body))).toEqual({ a: [1, 2] });
  });
});

describe("etag helpers", () => {
  it("builds a strong, quoted validator from season, id and last GW", () => {
    expect(bundleEtag("2026-27", 7, 14)).toBe('"b-2026-27-7-14"');
    expect(bundleEtag("2026-27", 7, 15)).not.toBe(bundleEtag("2026-27", 7, 14));
    expect(bundleEtag("2026-27", 8, 14)).not.toBe(bundleEtag("2026-27", 7, 14));
  });
  it("matches If-None-Match lists, weak forms and *", () => {
    const e = '"b-1"';
    expect(etagMatches('"b-1"', e)).toBe(true);
    expect(etagMatches('W/"b-1"', e)).toBe(true);
    expect(etagMatches('"x", "b-1"', e)).toBe(true);
    expect(etagMatches("*", e)).toBe(true);
    expect(etagMatches('"b-2"', e)).toBe(false);
    expect(etagMatches(null, e)).toBe(false);
    expect(etagMatches("", e)).toBe(false);
  });
});

describe("GET /api/managers/:id/bundle", () => {
  const ready = (t: ReturnType<typeof createTestEnv>, id = 7, lastGw = 2, playerIds = "[11,12]") =>
    insertManager(t.sql, { id, status: "ready", lastGw, playerIds });

  it("streams one JSON document in the RawFplBundle shape with ETag and private caching", async () => {
    const objects = rawObjects(7, [1, 2], [11, 12]);
    const t = createTestEnv({ objects });
    ready(t);
    const res = await app.request("/api/managers/7/bundle", {}, t.env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("private, max-age=60");
    expect(res.headers.get("etag")).toBe(bundleEtag(S, 7, 2));
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const parsed = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(KEYS);
    expect(Object.keys(parsed.picks as object)).toEqual(["1", "2"]);
    expect(Object.keys(parsed.elementSummaries as object)).toEqual(["11", "12"]);
  });

  it("reads each object once and never JSON.parses an R2 body", async () => {
    const objects = rawObjects(7, [1, 2], [11, 12]);
    const t = createTestEnv({ objects });
    ready(t);
    const parse = vi.spyOn(JSON, "parse");
    const res = await app.request("/api/managers/7/bundle", {}, t.env);
    await res.text();
    const bodies = Object.values(objects).map((o) => o.body);
    for (const [arg] of parse.mock.calls) expect(bodies).not.toContain(arg);
    // the only parse is the Manager's own small player_ids column
    expect(parse.mock.calls.map(([a]) => a)).toEqual(["[11,12]"]);
    expect([...t.gets].sort()).toEqual(Object.keys(objects).sort());
  });

  it("answers If-None-Match with 304 and no R2 reads", async () => {
    const t = createTestEnv({ objects: rawObjects(7, [1, 2], [11, 12]) });
    ready(t);
    for (const inm of [bundleEtag(S, 7, 2), `W/${bundleEtag(S, 7, 2)}`]) {
      const res = await app.request("/api/managers/7/bundle", { headers: { "if-none-match": inm } }, t.env);
      expect(res.status).toBe(304);
      expect(await res.text()).toBe("");
      expect(res.headers.get("etag")).toBe(bundleEtag(S, 7, 2));
    }
    expect(t.gets).toEqual([]);
    // a new last GW is a new ETag
    const stale = await app.request("/api/managers/7/bundle", { headers: { "if-none-match": bundleEtag(S, 7, 1) } }, t.env);
    expect(stale.status).toBe(200);
    await stale.text();
  });

  it("409s while the manager is not ready, like the manifest", async () => {
    const t = createTestEnv({ objects: rawObjects(7, [1, 2], [11, 12]) });
    insertManager(t.sql, { id: 7, status: "syncing" });
    const a = await app.request("/api/managers/7/bundle", {}, t.env);
    const b = await app.request("/api/managers/7/manifest", {}, t.env);
    expect(a.status).toBe(409);
    expect(b.status).toBe(409);
    expect(await a.json()).toEqual(await b.json());
    expect(t.gets).toEqual([]);
  });

  it("409s when the data is incomplete (missing live GW, missing entry) instead of streaming a broken bundle", async () => {
    const objects = rawObjects(7, [1, 2], [11, 12]);
    delete objects[K.live(2)];
    const t = createTestEnv({ objects });
    ready(t);
    const res = await app.request("/api/managers/7/bundle", {}, t.env);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toContain("live 2");

    const o2 = rawObjects(7, [1, 2], [11, 12]);
    delete o2[K.history(7)];
    const t2 = createTestEnv({ objects: o2 });
    ready(t2);
    const res2 = await app.request("/api/managers/7/bundle", {}, t2.env);
    expect(res2.status).toBe(409);
    expect(((await res2.json()) as { error: string }).error).toContain("history");
  });

  it("404s unknown teams and 400s bad ids", async () => {
    const t = createTestEnv();
    expect((await app.request("/api/managers/9/bundle", {}, t.env)).status).toBe(404);
    expect((await app.request("/api/managers/abc/bundle", {}, t.env)).status).toBe(400);
    expect((await app.request("/api/managers/20000001/bundle", {}, t.env)).status).toBe(400);
  });

  it("only bundles the Manager's own picks and the picked GWs' live data", async () => {
    const objects = rawObjects(7, [1, 2], [11, 12]);
    Object.assign(objects, rawObjects(8, [1, 2], [99])); // another Manager in the same bucket
    Object.assign(objects, { [K.live(3)]: { body: '{"elements":[]}' }, [K.picks(7, 3)]: { body: "{}" } }); // beyond lastGw 2
    const t = createTestEnv({ objects });
    ready(t);
    const text = await (await app.request("/api/managers/7/bundle", {}, t.env)).text();
    const parsed = JSON.parse(text) as { picks: object; live: object; elementSummaries: object; entry: { id: number } };
    expect(parsed.entry.id).toBe(7);
    expect(Object.keys(parsed.picks)).toEqual(["1", "2"]);
    expect(Object.keys(parsed.live)).toEqual(["1", "2"]);
    expect(Object.keys(parsed.elementSummaries)).toEqual(["11", "12"]);
  });
});
