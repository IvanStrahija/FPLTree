// Nested forks (adr/0003 §1): any Divergent Route can be forked again by reverting another Decision on it.
// A fork off a branch with key { reverted: R } is the route { reverted: sorted([...R, d.id]) }, simulated
// lazily with the engine's pure simulate() and memoised by routeKeyId(). Everything here is pure.

import { routeKeyId, simulate } from "../../engine";
import type { Decision, DecisionId, GameweekId, Route, RouteKey, Snapshot, Transfer } from "../../engine/types";
import type { TreeData } from "../model";
import { CHIP_LABEL } from "./format";
import { describeDecision, mergeGwBetween, playerName, routeId } from "./routes";
import type { Branch } from "./routes";
import { branchQuestion } from "./story";

/** One route drawn on the canvas: a first-level branch off the trunk, or a fork off another branch. */
export interface ForkNode {
  /** routeId(route): unique across the whole tree. */
  id: string;
  route: Route;
  /** Branch-shaped record, so the GW detail panel and the route registry can treat it like any other. */
  branch: Branch;
  /** null = hangs off the trunk (the Actual Route). */
  parentId: string | null;
  depth: number;
  /** GW where this route splits from its parent (the Decision's GW). */
  startGw: GameweekId;
  /** The Decision reverted at this step. */
  decision: Decision;
  /** "If you'd kept X" / "If you'd also kept X". */
  label: string;
  /** Total points vs the Actual Route over the whole season so far. */
  deltaSeason: number;
  /** Total points vs the parent branch (same as deltaSeason for a first-level branch). */
  deltaParent: number;
  /** First GW from which this route is its parent again, or null if it never rejoins. */
  mergeGw: GameweekId | null;
}

/** First-level canvas branches: Follow-the-slot routes that revert exactly one Decision. */
export const isCanvasBranch = (b: Branch): boolean =>
  b.policy === "follow-slot" && b.route.key.freezeFrom === undefined && b.decisions.length === 1;

/** The key of the fork of `parent` that also reverts decision `id`. */
export function forkKey(parent: RouteKey, id: DecisionId): RouteKey {
  return { policy: "follow-slot", reverted: [...parent.reverted, id].sort() };
}

/**
 * The transfers of a Decision as they were actually APPLIED on `route`. Under Follow-the-slot the sold player may be
 * a stand-in, so we match the original transfer by the player bought and its timestamp, never by the player sold.
 */
export function appliedTransfers(route: Route, d: Decision): Transfer[] {
  if (d.kind === "chip") return [];
  const rg = route.gameweeks.find((g) => g.gameweek === d.gameweek);
  if (!rg) return [];
  const originals = d.kind === "transfer" ? [d.transfer] : d.transfers;
  return rg.transfersApplied.filter((a) => originals.some((o) => o.playerIn === a.playerIn && o.time === a.time));
}

/** A fork exists only where the Decision really happened on this route (applied, or the chip really played). */
export function isForkable(route: Route, d: Decision): boolean {
  const rg = route.gameweeks.find((g) => g.gameweek === d.gameweek);
  if (!rg) return false;
  if (d.kind === "chip") return rg.chip === d.chip;
  return appliedTransfers(route, d).length > 0;
}

/**
 * Decisions that can be forked off `parent`: not already reverted on it, strictly later than where it split
 * (and before it rejoins its own parent), and actually applied on it.
 */
export function forkableDecisions(parent: Route, decisions: Decision[], afterGw: GameweekId, beforeGw: GameweekId | null): Decision[] {
  const reverted = new Set(parent.key.reverted);
  return decisions.filter(
    (d) => !reverted.has(d.id) && d.gameweek > afterGw && (beforeGw === null || d.gameweek < beforeGw) && isForkable(parent, d),
  );
}

const routeCache = new WeakMap<Snapshot, Map<string, Route>>();

/** simulate() memoised by (Decision Set, Replay Policy). */
export function routeFor(snapshot: Snapshot, key: RouteKey): Route {
  let byKey = routeCache.get(snapshot);
  if (!byKey) routeCache.set(snapshot, (byKey = new Map()));
  const id = routeKeyId(key);
  let route = byKey.get(id);
  if (!route) byKey.set(id, (route = simulate(snapshot, key)));
  return route;
}

/** Plain-words label of a fork, using the parent route's own version of the transfer (a stand-in, if any). */
export function forkLabel(d: Decision, parent: Route, data: TreeData, nested: boolean): string {
  if (d.kind === "chip") return nested ? `If you'd also skipped ${CHIP_LABEL[d.chip]}` : `If you hadn't played ${CHIP_LABEL[d.chip]}`;
  if (d.kind === "transfer-set") return `If you'd ${nested ? "also " : ""}made none of the GW${d.gameweek} transfers`;
  const sold = appliedTransfers(parent, d)[0]?.playerOut ?? d.transfer.playerOut;
  return `If you'd ${nested ? "also " : ""}kept ${playerName(data, sold)}`;
}

export function rootNodes(data: TreeData, branches: Branch[]): ForkNode[] {
  return branches.filter(isCanvasBranch).map((b) => {
    const delta = b.route.total - data.actual.total;
    return {
      id: b.id,
      route: b.route,
      branch: b,
      parentId: null,
      depth: 0,
      startGw: b.startGw,
      decision: b.decisions[0],
      label: branchQuestion(b, data),
      deltaSeason: delta,
      deltaParent: delta,
      mergeGw: b.mergeGw,
    };
  });
}

/** The forks available on an expanded node, each simulated (memoised) with the Decision also reverted. */
export function childForks(data: TreeData, parent: ForkNode): ForkNode[] {
  return forkableDecisions(parent.route, data.decisions, parent.startGw, parent.mergeGw).map((d) => {
    const route = routeFor(data.snapshot, forkKey(parent.route.key, d.id));
    const decisions = route.key.reverted.flatMap((id) => data.decisions.filter((x) => x.id === id));
    const mergeGw = mergeGwBetween(route, parent.route);
    const branch: Branch = {
      id: routeId(route),
      route,
      policy: "follow-slot",
      kind: d.kind,
      decisions,
      startGw: d.gameweek,
      mergeGw,
      title: decisions.map((x) => describeDecision(x, data)).join(" + "),
      short: decisions.map((x) => describeDecision(x, data, true)).join(" + "),
    };
    return {
      id: branch.id,
      route,
      branch,
      parentId: parent.id,
      depth: parent.depth + 1,
      startGw: d.gameweek,
      decision: d,
      label: forkLabel(d, parent.route, data, true),
      deltaSeason: route.total - data.actual.total,
      deltaParent: route.total - parent.route.total,
      mergeGw,
    };
  });
}
