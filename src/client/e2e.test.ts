// Local end-to-end check against a running dev server. Skipped unless E2E_BASE is set:
//
//   E2E_BASE=http://localhost:5180 E2E_MANAGER=<team-id> npx vitest run src/client/e2e
//
// The Manager must already be "ready" (POST /api/managers/:id, run the cron, wait; see the README).
// It downloads the raw bundle through the Worker, builds the Snapshot in-process like the browser
// will, and checks that the simulated Actual Route reproduces FPL's official history.

import { describe, expect, it } from "vitest";
import { reconcile } from "../engine";
import { buildSnapshot } from "../snapshot";
import { fetchManifest, loadRawBundle, type FetchLike } from "./loadBundle";

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const base = env.E2E_BASE;
const managerId = Number(env.E2E_MANAGER ?? 0);
const expectedTotal = env.E2E_TOTAL ? Number(env.E2E_TOTAL) : undefined;

describe.skipIf(!base)("local e2e (needs a dev server)", () => {
  it("manifest -> raw bundle -> Snapshot -> reconcile == []", { timeout: 120_000 }, async () => {
    const f: FetchLike = (u, init) => fetch(new URL(u, base), init);
    const manifest = await fetchManifest(managerId, f);
    expect(manifest.status).toBe("ready");
    const bundle = await loadRawBundle(manifest, f);

    const snapshot = buildSnapshot(bundle);
    expect(reconcile(snapshot)).toEqual([]);

    const last = snapshot.managerGameweeks[snapshot.managerGameweeks.length - 1];
    expect(last?.gameweek).toBe(manifest.lastGw);
    if (expectedTotal !== undefined) expect(last?.official.totalPoints).toBe(expectedTotal);
    console.log(`e2e: ${snapshot.managerGameweeks.length} GWs, total ${last?.official.totalPoints} at GW${last?.gameweek}`);
  });
});
