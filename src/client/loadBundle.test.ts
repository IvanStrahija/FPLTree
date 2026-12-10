import { describe, expect, it } from "vitest";
import { fetchManifest, loadRawBundle, ManifestError, type FetchLike, type Manifest } from "./loadBundle";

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
