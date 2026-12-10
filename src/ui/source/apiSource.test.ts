import { describe, expect, it, vi } from "vitest";
import type { Manifest } from "../../client/loadBundle";
import { createApiTreeSource } from "./apiSource";
import type { BuildResult } from "./apiSource";
import { TreeSourceError } from "./TreeSource";
import type { LoadPhase } from "./TreeSource";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const st = (status: string, have = 0, need = 0, error: string | null = null) => ({
  id: 7,
  status,
  error,
  progress: { have, need },
});

const MANIFEST = { objects: {} } as unknown as Manifest;

const SNAPSHOT = {
  season: "2026/27",
  manager: { id: 7, name: "Test Manager", teamName: "Test FC" },
  gameweeks: [{ id: 1, finished: true }],
  players: {},
  clubs: {},
  rules: { hitCost: 4 },
};
const BUILT = {
  snapshot: SNAPSHOT,
  tree: { actual: { gameweeks: [{ gameweek: 1 }] }, branches: [] },
  decisions: [],
} as unknown as BuildResult;

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
function setup(handler: Handler, build = vi.fn(async () => BUILT)) {
  const calls: string[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    return handler(url, init);
  });
  const source = createApiTreeSource({ build, fetch, pollMs: 1, maxPollMs: 2 });
  const phases: LoadPhase[] = [];
  const run = (signal = new AbortController().signal) =>
    source.load(7, { signal, onPhase: (p) => phases.push(p) });
  return { run, calls, phases, build, fetch };
}

describe("apiSource", () => {
  it("polls with progress, then fetches the manifest and builds", async () => {
    let polls = 0;
    const { run, calls, phases, build } = setup((url, init) => {
      if (url.endsWith("/manifest")) return json(200, MANIFEST);
      if (init?.method === "POST") return json(202, st("pending"));
      polls++;
      return polls < 3 ? json(200, st("syncing", polls * 5, 14)) : json(200, st("ready", 14, 14));
    });
    const data = await run();
    expect(data.isDemo).toBe(false);
    expect(build).toHaveBeenCalledWith(MANIFEST, expect.anything());
    expect(calls).toEqual([
      "POST /api/managers/7",
      "GET /api/managers/7",
      "GET /api/managers/7",
      "GET /api/managers/7",
      "GET /api/managers/7/manifest",
    ]);
    expect(phases).toEqual([
      { phase: "checking" },
      { phase: "collecting", done: 0, total: 0 },
      { phase: "collecting", done: 5, total: 14 },
      { phase: "collecting", done: 10, total: 14 },
      { phase: "simulating" },
    ]);
  });

  it("skips polling when already ready", async () => {
    const { run, calls } = setup((url) => (url.endsWith("/manifest") ? json(200, MANIFEST) : json(200, st("ready", 14, 14))));
    await run();
    expect(calls).toEqual(["POST /api/managers/7", "GET /api/managers/7/manifest"]);
  });

  it("maps a 404 to not-found", async () => {
    const { run } = setup(() => json(404, { error: "Unknown team." }));
    await expect(run()).rejects.toMatchObject({ code: "not-found" });
  });

  it("maps a status error from FPL to not-found", async () => {
    const { run } = setup(() => json(202, st("error", 0, 0, "FPL doesn't know this team ID. Check the number.")));
    await expect(run()).rejects.toMatchObject({ code: "not-found" });
  });

  it("maps another status error to server", async () => {
    const { run } = setup(() => json(202, st("error", 0, 0, "boom")));
    await expect(run()).rejects.toMatchObject({ code: "server" });
  });

  it("maps a 400 to invalid-id", async () => {
    const { run } = setup(() => json(400, { error: "bad" }));
    await expect(run()).rejects.toMatchObject({ code: "invalid-id" });
  });

  it("maps a 429 to a friendly server error", async () => {
    const { run } = setup(() => json(429, { error: "x" }));
    const err = await run().catch((e) => e);
    expect(err).toBeInstanceOf(TreeSourceError);
    expect(err.code).toBe("server");
    expect(err.message).toBe("Too many requests, try again in a minute.");
  });

  it("maps a 5xx to server and a fetch failure to network", async () => {
    await expect(setup(() => json(503, {})).run()).rejects.toMatchObject({ code: "server" });
    const net = setup(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(net.run()).rejects.toMatchObject({ code: "network" });
  });

  it("maps a manifest 404 to not-found", async () => {
    const { run } = setup((url) => (url.endsWith("/manifest") ? json(404, { error: "x" }) : json(200, st("ready"))));
    await expect(run()).rejects.toMatchObject({ code: "not-found" });
  });

  it("maps a build failure to server", async () => {
    const build = vi.fn(async () => {
      throw new Error("worker died");
    });
    const { run } = setup((url) => (url.endsWith("/manifest") ? json(200, MANIFEST) : json(200, st("ready"))), build);
    await expect(run()).rejects.toMatchObject({ code: "server" });
  });

  it("passes AbortError through when aborted while polling", async () => {
    const ac = new AbortController();
    const { run, calls } = setup((_u, init) => {
      if (init?.method === "POST") {
        queueMicrotask(() => ac.abort());
        return json(202, st("syncing", 1, 14));
      }
      return json(200, st("syncing", 1, 14));
    });
    await expect(run(ac.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toEqual(["POST /api/managers/7"]);
  });

  it("rejects with AbortError when a fetch is aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const { run } = setup((_u, init) => {
      if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      return json(200, st("ready"));
    });
    await expect(run(ac.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
