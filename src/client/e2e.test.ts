// Local end-to-end check against a running dev server. Skipped unless E2E_BASE is set:
//
//   E2E_BASE=http://localhost:5180 E2E_MANAGER=<team-id> npx vitest run src/client/e2e
//
// The Manager must already be "ready" (POST /api/managers/:id, run the cron, wait; see the README).
// It downloads the bundle through the Worker (ONE request, like the browser), builds the Snapshot
// in-process, and checks that the simulated Actual Route reproduces FPL's official history. A second
// test does the same through the manifest + /api/raw path, which still works.

import { describe, expect, it } from "vitest";
import { reconcile } from "../engine";
import { buildSnapshot } from "../snapshot";
import { fetchBundle, fetchManifest, loadRawBundle, type FetchLike } from "./loadBundle";

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const base = env.E2E_BASE;
const managerId = Number(env.E2E_MANAGER ?? 0);
const expectedTotal = env.E2E_TOTAL ? Number(env.E2E_TOTAL) : undefined;

describe.skipIf(!base)("local e2e (needs a dev server)", () => {
  const f: FetchLike = (u, init) => fetch(new URL(u, base), init);

  it("bundle (one request) -> Snapshot -> reconcile == []", { timeout: 120_000 }, async () => {
    const bundle = await fetchBundle(managerId, f);
    expect(Object.keys(bundle)).toEqual(["bootstrap", "entry", "history", "transfers", "picks", "live", "elementSummaries"]);

    const snapshot = buildSnapshot(bundle);
    expect(reconcile(snapshot)).toEqual([]);

    const last = snapshot.managerGameweeks[snapshot.managerGameweeks.length - 1];
    if (expectedTotal !== undefined) expect(last?.official.totalPoints).toBe(expectedTotal);
    console.log(`e2e bundle: ${snapshot.managerGameweeks.length} GWs, total ${last?.official.totalPoints} at GW${last?.gameweek}`);
  });

  it("manifest -> raw bundle -> Snapshot -> reconcile == []", { timeout: 120_000 }, async () => {
    const manifest = await fetchManifest(managerId, f);
    expect(manifest.status).toBe("ready");
    const bundle = await loadRawBundle(manifest, f);

    const snapshot = buildSnapshot(bundle);
    expect(reconcile(snapshot)).toEqual([]);

    const last = snapshot.managerGameweeks[snapshot.managerGameweeks.length - 1];
    expect(last?.gameweek).toBe(manifest.lastGw);
    if (expectedTotal !== undefined) expect(last?.official.totalPoints).toBe(expectedTotal);
    console.log(`e2e manifest: ${snapshot.managerGameweeks.length} GWs, total ${last?.official.totalPoints} at GW${last?.gameweek}`);
  });
});
