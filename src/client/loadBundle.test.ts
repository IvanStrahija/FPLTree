import { describe, expect, it } from "vitest";
import { BundleError, fetchBundle, fetchManifest, loadRawBundle, ManifestError, parseRetryAfter, type FetchLike, type Manifest } from "./loadBundle";

const manifest: Manifest = {
  status: "ready",
  season: "2026-27",
  lastGw: 2,
  objects: {
    bootstrap: "/api/raw/b",
    entry: "/api/raw/e",
    history: "/api/raw/h",
    transfers: "/api/raw/t",
    picks: { 1: "/api/raw/p1", 2: "/api/raw/p2" },
    live: { 1: "/api/raw/l1", 2: "/api/raw/l2" },
    elementSummaries: { 10: "/api/raw/s10", 11: "/api/raw/s11", 12: "/api/raw/s12", 13: "/api/raw/s13" },
  },
};

const ok = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });

describe("loadRawBundle", () => {
  it("fetches every object and assembles the bundle", async () => {
    const f: FetchLike = async (u) => ok({ u });
    const b = await loadRawBundle(manifest, f);
    expect(b.bootstrap).toEqual({ u: "/api/raw/b" });
    expect(b.entry).toEqual({ u: "/api/raw/e" });
    expect(b.history).toEqual({ u: "/api/raw/h" });
    expect(b.transfers).toEqual({ u: "/api/raw/t" });
    expect(b.picks).toEqual({ 1: { u: "/api/raw/p1" }, 2: { u: "/api/raw/p2" } });
    expect(b.live).toEqual({ 1: { u: "/api/raw/l1" }, 2: { u: "/api/raw/l2" } });
    expect(Object.keys(b.elementSummaries).map(Number)).toEqual([10, 11, 12, 13]);
    expect(b.elementSummaries[12]).toEqual({ u: "/api/raw/s12" });
  });

  it("never has more than the requested number in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    const f: FetchLike = async (u) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return ok(u);
    };
    await loadRawBundle(manifest, f, 3);
    expect(peak).toBe(3);
    peak = 0;
    await loadRawBundle(manifest, f);
    expect(peak).toBe(6);
  });

  it("retries a 5xx or network error, then succeeds", async () => {
    const calls: Record<string, number> = {};
    const f: FetchLike = async (u) => {
      calls[u] = (calls[u] ?? 0) + 1;
      if (u === "/api/raw/l1" && calls[u] === 1) return new Response("x", { status: 503 });
      if (u === "/api/raw/s10" && calls[u] === 1) throw new TypeError("network");
      return ok(u);
    };
    const b = await loadRawBundle(manifest, f);
    expect(b.live[1]).toBe("/api/raw/l1");
    expect(calls["/api/raw/l1"]).toBe(2);
    expect(calls["/api/raw/s10"]).toBe(2);
  });

  it("rejects on a 404 without retrying and names the path", async () => {
    let n = 0;
    const f: FetchLike = async (u) => {
      if (u === "/api/raw/p2") {
        n++;
        return new Response("no", { status: 404 });
      }
      return ok(u);
    };
    await expect(loadRawBundle(manifest, f)).rejects.toThrow("/api/raw/p2");
    expect(n).toBe(1);
  });
});

describe("fetchManifest", () => {
  it("returns the manifest", async () => {
    const urls: string[] = [];
    const f: FetchLike = async (u) => {
      urls.push(u);
      return ok(manifest);
    };
    expect(await fetchManifest(1000001, f)).toEqual(manifest);
    expect(urls).toEqual(["/api/managers/1000001/manifest"]);
  });
  it("throws ManifestError carrying the status body on 409/404", async () => {
    const f409: FetchLike = async () => new Response(JSON.stringify({ status: "syncing", progress: { have: 3, need: 50 } }), { status: 409 });
    const e = await fetchManifest(1, f409).catch((x) => x);
    expect(e).toBeInstanceOf(ManifestError);
    expect(e.status).toBe(409);
    expect(e.body.progress.have).toBe(3);
    const f404: FetchLike = async () => new Response(JSON.stringify({ error: "Unknown team." }), { status: 404 });
    await expect(fetchManifest(1, f404)).rejects.toThrow("Unknown team.");
  });
});

describe("fetchBundle", () => {
  const bundle = {
    bootstrap: { events: [] },
    entry: { id: 7 },
    history: { current: [] },
    transfers: [],
    picks: { 1: { picks: [] } },
    live: { 1: { elements: [] } },
    elementSummaries: { 10: { history: [] } },
  };

  it("makes ONE request to /bundle and returns the RawFplBundle", async () => {
    const urls: string[] = [];
    const f: FetchLike = async (u) => {
      urls.push(u);
      return ok(bundle);
    };
    expect(await fetchBundle(1000001, f)).toEqual(bundle);
    expect(urls).toEqual(["/api/managers/1000001/bundle"]);
  });

  it("throws BundleError with status, body and Retry-After on 409/503", async () => {
    const f409: FetchLike = async () => new Response(JSON.stringify({ status: "syncing", progress: { have: 3, need: 50 } }), { status: 409 });
    const e = await fetchBundle(1, f409).catch((x) => x);
    expect(e).toBeInstanceOf(BundleError);
    expect(e.status).toBe(409);
    expect(e.body.progress.have).toBe(3);

    const f503: FetchLike = async () =>
      new Response(JSON.stringify({ error: "FPLTree is at capacity for today, try again tomorrow" }), { status: 503, headers: { "retry-after": "120" } });
    const e503 = await fetchBundle(1, f503).catch((x) => x);
    expect(e503).toMatchObject({ status: 503, retryAfterMs: 120_000, html: false });
    expect(e503.message).toBe("FPLTree is at capacity for today, try again tomorrow");
  });

  it("flags an HTML error page (Cloudflare 1027) instead of failing on JSON", async () => {
    const f: FetchLike = async () => new Response("<!DOCTYPE html><title>Error 1027</title>", { status: 429, headers: { "content-type": "text/html" } });
    const e = await fetchBundle(1, f).catch((x) => x);
    expect(e).toBeInstanceOf(BundleError);
    expect(e).toMatchObject({ status: 429, html: true, body: null });
  });
});

describe("parseRetryAfter", () => {
  it("reads seconds and HTTP dates, ignores junk", () => {
    expect(parseRetryAfter("30")).toBe(30_000);
    expect(parseRetryAfter(" 0 ")).toBe(0);
    expect(parseRetryAfter("Wed, 21 Oct 2026 07:28:30 GMT", Date.parse("Wed, 21 Oct 2026 07:28:00 GMT"))).toBe(30_000);
    expect(parseRetryAfter("Wed, 21 Oct 2026 07:28:00 GMT", Date.parse("Wed, 21 Oct 2026 07:29:00 GMT"))).toBe(0);
    expect(parseRetryAfter("soon")).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
  });
});
