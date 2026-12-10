import { describe, expect, it, vi } from "vitest";
import { createApiTreeSource } from "./apiSource";
import type { ApiSourceDeps, BuildResult } from "./apiSource";
import { BuildError } from "./buildInWorker";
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
function setup(handler: Handler, build = vi.fn(async (_id: number, _signal: AbortSignal) => BUILT), deps: Partial<ApiSourceDeps> = {}) {
  const calls: string[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    return handler(url, init);
  });
  const source = createApiTreeSource({ build, fetch, pollMs: 1, maxPollMs: 2, ...deps });
  const phases: LoadPhase[] = [];
  const run = (signal = new AbortController().signal) =>
    source.load(7, { signal, onPhase: (p) => phases.push(p) });
  return { run, calls, phases, build, fetch };
}

describe("apiSource", () => {
  it("polls with progress, then builds from the bundle (no manifest, no raw requests)", async () => {
    let polls = 0;
    const { run, calls, phases, build } = setup((_url, init) => {
      if (init?.method === "POST") return json(202, st("pending"));
      polls++;
      return polls < 3 ? json(200, st("syncing", polls * 5, 14)) : json(200, st("ready", 14, 14));
    });
    const data = await run();
    expect(data.isDemo).toBe(false);
    expect(build).toHaveBeenCalledWith(7, expect.anything());
    expect(calls).toEqual(["POST /api/managers/7", "GET /api/managers/7", "GET /api/managers/7", "GET /api/managers/7"]);
    expect(phases).toEqual([
      { phase: "checking" },
      { phase: "collecting", done: 0, total: 0 },
      { phase: "collecting", done: 5, total: 14 },
      { phase: "collecting", done: 10, total: 14 },
      { phase: "simulating" },
    ]);
  });

  it("skips polling when already ready", async () => {
    const { run, calls, build } = setup(() => json(200, st("ready", 14, 14)));
    await run();
    expect(calls).toEqual(["POST /api/managers/7"]);
    expect(build).toHaveBeenCalledTimes(1);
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

  it("maps a 429 to busy with the server's friendly message", async () => {
    const { run } = setup(() => json(429, { error: "Too many requests. Try again in a minute." }));
    const err = await run().catch((e) => e);
    expect(err).toBeInstanceOf(TreeSourceError);
    expect(err.code).toBe("busy");
    expect(err.message).toBe("Too many requests. Try again in a minute.");
  });

  it("maps the 503 capacity answer to busy, keeping Retry-After", async () => {
    const { run } = setup(
      () =>
        new Response(JSON.stringify({ error: "FPLTree is at capacity for today, try again tomorrow" }), {
          status: 503,
          headers: { "content-type": "application/json", "retry-after": "3600" },
        }),
    );
    const err = await run().catch((e) => e);
    expect(err).toMatchObject({ code: "busy", message: "FPLTree is at capacity for today, try again tomorrow", retryAfterMs: 3_600_000 });
  });

  it("maps a Cloudflare 1027 / HTML error page to busy", async () => {
    const html = () =>
      new Response("<!DOCTYPE html><html><body>Error 1027: Worker exceeded resource limits</body></html>", {
        status: 429,
        headers: { "content-type": "text/html; charset=UTF-8" },
      });
    const err = await setup(html).run().catch((e) => e);
    expect(err).toMatchObject({ code: "busy", message: "FPLTree is busy right now. Try again in a few minutes." });
    // an HTML page is "busy" whatever its status
    const err200 = await setup(() => new Response("<html></html>", { status: 502, headers: { "content-type": "text/html" } })).run().catch((e) => e);
    expect(err200.code).toBe("busy");
  });

  it("maps a 500 to server and a fetch failure to network", async () => {
    await expect(setup(() => json(500, {})).run()).rejects.toMatchObject({ code: "server" });
    const net = setup(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(net.run()).rejects.toMatchObject({ code: "network" });
  });

  it("maps bundle download failures from the worker by HTTP status", async () => {
    const ready = () => json(200, st("ready"));
    const fail = (f: ConstructorParameters<typeof BuildError>[0]) =>
      setup(ready, vi.fn(async () => Promise.reject(new BuildError(f)))).run().catch((e) => e);
    expect(await fail({ error: "x", status: 404 })).toMatchObject({ code: "not-found" });
    expect(await fail({ error: "x", status: 409 })).toMatchObject({ code: "still-collecting" });
    expect(await fail({ error: "x", status: 429 })).toMatchObject({ code: "busy" });
    expect(await fail({ error: "x", status: 503, retryAfterMs: 5000 })).toMatchObject({ code: "busy", retryAfterMs: 5000 });
    expect(await fail({ error: "x", status: 200, html: true })).toMatchObject({ code: "busy" });
  });

  it("maps a build failure to server", async () => {
    const build = vi.fn(async () => {
      throw new Error("worker died");
    });
    const { run } = setup(() => json(200, st("ready")), build);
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

describe("apiSource polling limits (M5)", () => {
  const syncing = () => json(200, st("syncing", 1, 14));

  it("gives up after maxWaitMs with the still-collecting error", async () => {
    const { run, calls, build } = setup(syncing, undefined, { pollMs: 10, maxPollMs: 10, maxWaitMs: 100, slowAfterMs: 1000 });
    const err = await run().catch((e) => e);
    expect(err).toBeInstanceOf(TreeSourceError);
    expect(err.code).toBe("still-collecting");
    expect(build).not.toHaveBeenCalled();
    // 10 polls of 10 ms fit in 100 ms: POST + 10 GETs, then it stops asking.
    expect(calls.length).toBe(11);
    expect(calls.filter((c) => c.startsWith("GET")).length).toBe(10);
  });

  it("slows to slowPollMs after slowAfterMs", async () => {
    const waits: number[] = [];
    const real = globalThis.setTimeout;
    const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
      waits.push(ms ?? 0);
      return real(fn, 0);
    }) as unknown as typeof setTimeout);
    try {
      const { run } = setup(syncing, undefined, { pollMs: 10, maxPollMs: 10, slowAfterMs: 30, slowPollMs: 40, maxWaitMs: 150 });
      await run().catch(() => undefined);
    } finally {
      spy.mockRestore();
    }
    // 10 ms steps until 30 ms are behind us, then 40 ms steps until the 150 ms cap (30+40+40+40).
    expect(waits).toEqual([10, 10, 10, 40, 40, 40]);
  });

  it("does not poll while the tab is hidden and does not count that time", async () => {
    let visible = false;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const whenVisible = vi.fn(async () => {
      if (!visible) await gate;
    });
    let polls = 0;
    const { run, calls } = setup(
      (_u, init) => {
        if (init?.method === "POST") return json(202, st("pending"));
        polls++;
        return polls < 2 ? syncing() : json(200, st("ready"));
      },
      undefined,
      { whenVisible },
    );
    const p = run();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toEqual(["POST /api/managers/7"]); // hidden: no poll yet
    visible = true;
    release();
    await p;
    expect(calls.filter((c) => c.startsWith("GET")).length).toBe(2);
  });

  it("waits for Retry-After on a busy poll and carries on", async () => {
    let polls = 0;
    const real = globalThis.setTimeout;
    const waits: number[] = [];
    const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
      waits.push(ms ?? 0);
      return real(fn, 0);
    }) as unknown as typeof setTimeout);
    try {
      const { run } = setup((_u, init) => {
        if (init?.method === "POST") return json(202, st("pending"));
        polls++;
        if (polls === 1) return new Response("{}", { status: 429, headers: { "content-type": "application/json", "retry-after": "2" } });
        return json(200, st("ready"));
      });
      await run();
    } finally {
      spy.mockRestore();
    }
    expect(polls).toBe(2);
    expect(waits).toEqual([1, 2000]);
  });

  it("does not wait out a long Retry-After while polling: it surfaces busy", async () => {
    const { run } = setup((_u, init) =>
      init?.method === "POST"
        ? json(202, st("pending"))
        : new Response("{}", { status: 503, headers: { "content-type": "application/json", "retry-after": "86400" } }),
    );
    await expect(run()).rejects.toMatchObject({ code: "busy", retryAfterMs: 86_400_000 });
  });
});
