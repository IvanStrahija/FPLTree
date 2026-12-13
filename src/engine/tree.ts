import { listDecisions } from "./decisions";
import { routeKeyId, simulate } from "./simulate";
import type { ComparisonWindow, ReconciliationMismatch, ReplayPolicy, Route, RouteKey, Snapshot } from "./types";

const POLICIES: ReplayPolicy[] = ["follow-slot", "freeze"];

/**
 * Eager first level of the tree (adr/0003 §1): the Actual Route, one Divergent Route per Decision
 * per ReplayPolicy, and Freeze Routes from the baseline (GW1 = "never made a transfer") and from every
 * later GW in which the Manager made transfers. A freeze from a GW with no earlier transfer would just
 * repeat the baseline, so it is not emitted. Routes are memoised by (Decision Set, Replay Policy).
 */
export function buildTree(snapshot: Snapshot): { actual: Route; branches: Route[] } {
  const memo = new Map<string, Route>();
  const run = (key: RouteKey): Route => {
    const id = routeKeyId(key);
    let route = memo.get(id);
    if (!route) {
      route = simulate(snapshot, key);
      memo.set(id, route);
    }
    return route;
  };

  const actual = run({ reverted: [], policy: "follow-slot" });
  const branches: Route[] = [];

  for (const d of listDecisions(snapshot)) {
    // Bench Boost / Triple Captain / Free Hit don't change the permanent squad, so a Replay Policy is
    // meaningless for them; a "freeze" variant would silently add "and stop transferring" to the
    // question. Only transfers and Wildcards branch under both policies.
    const policyMatters = d.kind !== "chip" || d.chip === "wildcard";
    for (const policy of policyMatters ? POLICIES : (["follow-slot"] as const)) {
      branches.push(run({ reverted: [d.id], policy }));
    }
    if (d.kind === "chip" && d.chip === "wildcard") {
      // "No Wildcard, plus one −4 hit": one more net WC transfer than the free transfers allow. When that
      // changes nothing (no extra pair left, or it was illegal) it would duplicate the default route.
      const plain = run({ reverted: [d.id], policy: "follow-slot" });
      const hit = run({ reverted: [d.id], policy: "follow-slot", wildcardExtra: 1 });
      const n = (r: Route) => r.gameweeks.find((g) => g.gameweek === d.gameweek)?.transfersApplied.length ?? 0;
      if (n(hit) > n(plain)) branches.push(hit);
    }
  }

  // Baseline first, then a freeze from each later GW that has permanent transfers *and* follows an
  // earlier transfer GW (otherwise it equals the baseline).
  let seenTransfers = false;
  snapshot.managerGameweeks.forEach((mg, i) => {
    const hasPermanentTransfers = mg.chip !== "freehit" && mg.transfers.length > 0;
    if (i === 0 || (hasPermanentTransfers && seenTransfers)) {
      branches.push(run({ reverted: [], policy: "freeze", freezeFrom: mg.gameweek }));
    }
    if (hasPermanentTransfers) seenTransfers = true;
  });

  return { actual, branches };
}

/** Sum of netPoints over the Comparison Window (inclusive). */
export function windowTotal(route: Route, window: ComparisonWindow): number {
  let sum = 0;
  for (const gw of route.gameweeks) if (gw.gameweek >= window.from && gw.gameweek <= window.to) sum += gw.netPoints;
  return sum;
}

/** Actual Route vs FPL's official history. Empty array = exact match (adr/0003 §7). */
export function reconcile(snapshot: Snapshot): ReconciliationMismatch[] {
  const route = simulate(snapshot, { reverted: [], policy: "follow-slot" });
  const out: ReconciliationMismatch[] = [];
  snapshot.managerGameweeks.forEach((mg, i) => {
    const r = route.gameweeks[i];
    const check = (field: ReconciliationMismatch["field"], expected: number, actual: number) => {
      if (expected !== actual) out.push({ gameweek: mg.gameweek, field, expected, actual });
    };
    check("points", mg.official.points, r.grossPoints);
    check("transfersCost", mg.official.transfersCost, r.hitPoints);
    check("totalPoints", mg.official.totalPoints, r.cumulativePoints);
  });
  return out;
}
