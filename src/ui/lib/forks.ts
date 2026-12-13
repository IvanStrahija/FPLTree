// Nested forks (adr/0003 §1): any Divergent Route can be forked again by reverting another Decision on it.
// A fork off a branch with key { reverted: R } is the route { reverted: sorted([...R, d.id]) }, simulated
// lazily with the engine's pure simulate() and memoised by routeKeyId(). Everything here is pure.

import { routeKeyId, simulate } from "../../engine";
import type { Decision, DecisionId, GameweekId, Route, RouteKey, Snapshot, Transfer } from "../../engine/types";
import type { TreeData } from "../model";
import { CHIP_LABEL } from "./format";
import { describeDecision, mergeGwBetween, playerName, routeId } from "./routes";
import type { Branch } from "./routes";
import { knockOns } from "./knockons";
import { isCustomPick, isWildcardDecision, planText, wildcardPlanOf, wildcardQuestion } from "./wildcard";
import type { PlanText } from "./wildcard";
import type { KnockOns } from "./knockons";
import { branchQuestion } from "./story";
import { applyLens } from "./lens";
import type { LensChoice } from "./lens";
import { gwWindow, windowDelta, windowTotal } from "./window";
import type { Span } from "./window";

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
  /** What the deltas and `spanTotal` count: the whole stretch from the decision on, or just its own gameweek. */
  span: Span;
  /** Points vs the Actual Route: over the season so far ("season"), or in the GW of the decision only ("gw"). */
  deltaSeason: number;
  /** Points vs the parent branch, same span (same as deltaSeason for a first-level branch). */
  deltaParent: number;
  /** This route's own points over the span (its season total, or its GW points). */
  spanTotal: number;
  /** The Actual Route's points over the same span. */
  spanBase: number;
  /** First GW from which this route is its parent again, or null if it never rejoins. */
  mergeGw: GameweekId | null;
  /** Later real transfers this route could not repeat (not enough money, 4th player from a club, ...). */
  blocked: KnockOns;
  /** Same Decision Point, same total and same squad every GW: shown as this one card, "A = B". */
  aliases: ForkNode[];
  /** For a nested fork: what its parent kept, e.g. "kept Calvert-Lewin". */
  from: string | null;
  /** A reverted Wildcard: the free transfers that replaced it ("Kept (players you held longest): …"). */
  plan: PlanText | null;
}

/** First-level canvas branches: Follow-the-slot routes that revert exactly one Decision. */
// (the Wildcard "plus one −4 hit" variant is Analyst-only: it never gets a card on the canvas)
export const isCanvasBranch = (b: Branch): boolean =>
  b.policy === "follow-slot" && b.route.key.freezeFrom === undefined && b.decisions.length === 1 && !b.route.key.wildcardExtra;

/** The plan that replaced a reverted Wildcard, when `d` is that Wildcard. */
function planFor(route: Route, d: Decision, data: TreeData): PlanText | null {
  if (!isWildcardDecision(d)) return null;
  const plan = wildcardPlanOf(route, d.gameweek);
  return plan ? planText(plan, data, isCustomPick(route)) : null;
}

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

/** What a fork changes, in plain words: "kept Tzolis", "made none of the GW4 transfers", "skipped Free Hit". */
export function forkPhrase(d: Decision, parent: Route, data: TreeData): string {
  if (d.kind === "chip") return `skipped ${CHIP_LABEL[d.chip]}`;
  if (d.kind === "transfer-set") return `made none of the GW${d.gameweek} transfers`;
  const sold = appliedTransfers(parent, d)[0]?.playerOut ?? d.transfer.playerOut;
  return `kept ${playerName(data, sold)}`;
}

/** Plain-words label of a fork, using the parent route's own version of the transfer (a stand-in, if any). */
export function forkLabel(d: Decision, parent: Route, data: TreeData, nested: boolean, route?: Route): string {
  if (isWildcardDecision(d)) return wildcardQuestion(route ? wildcardPlanOf(route, d.gameweek) : null, { nested, custom: !!route?.key.wildcardPick });
  if (d.kind === "chip") return nested ? `If you'd also skipped ${CHIP_LABEL[d.chip]}` : `If you hadn't played ${CHIP_LABEL[d.chip]}`;
  return `If you'd ${nested ? "also " : ""}${forkPhrase(d, parent, data)}`;
}

/** Two routes are identical when they end on the same total with the same Squad and points in every GW. */
export function sameRoute(a: Route, b: Route): boolean {
  if (a.total !== b.total || a.gameweeks.length !== b.gameweeks.length) return false;
  return a.gameweeks.every((g, i) => {
    const h = b.gameweeks[i];
    if (g.netPoints !== h.netPoints || g.squad.length !== h.squad.length) return false;
    const s = new Set(g.squad);
    return h.squad.every((p) => s.has(p));
  });
}

/**
 * Merge siblings (same parent, same Decision Point) that are the same route into one node, so the canvas shows
 * "If you'd kept B.Fernandes = made none of the GW4 transfers" once instead of two identical cards.
 */
export function groupIdentical(nodes: ForkNode[], parent: Route, data: TreeData): ForkNode[] {
  const out: ForkNode[] = [];
  for (const n of nodes) {
    const twin = out.find((o) => o.startGw === n.startGw && sameRoute(o.route, n.route));
    if (!twin) {
      out.push(n);
      continue;
    }
    twin.aliases.push(n);
    const parts = [twin.decision, ...twin.aliases.map((a) => a.decision)].map((d) => forkPhrase(d, parent, data));
    twin.label = `If you'd ${twin.depth > 0 ? "also " : ""}${parts.join(" = ")}`;
  }
  return out;
}

/** Points of `route` and of `base` over the span of a decision made in `gw`, and the gap between them. */
function spanned(route: Route, base: Route, gw: GameweekId, span: Span) {
  if (span === "gw") {
    const w = gwWindow(gw);
    return { total: windowTotal(route, w), base: windowTotal(base, w), delta: windowDelta(route, base, w) };
  }
  return { total: route.total, base: base.total, delta: route.total - base.total };
}

export function rootNodes(data: TreeData, branches: Branch[], span: Span = "season"): ForkNode[] {
  const nodes = branches.filter(isCanvasBranch).map((b): ForkNode => {
    const s = spanned(b.route, data.actual, b.startGw, span);
    const delta = s.delta;
    return {
      span,
      spanTotal: s.total,
      spanBase: s.base,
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
      blocked: knockOns(b.route, data.actual, b.startGw, data),
      aliases: [],
      from: null,
      plan: planFor(b.route, b.decisions[0], data),
    };
  });
  return groupIdentical(nodes, data.actual, data);
}

/** The forks available on an expanded node, each simulated (memoised) with the Decision also reverted. */
export function childForks(data: TreeData, parent: ForkNode, span: Span = parent.span, lens?: LensChoice): ForkNode[] {
  const nodes = forkableDecisions(parent.route, data.decisions, parent.startGw, parent.mergeGw).map((d): ForkNode => {
    const real = routeFor(data.snapshot, forkKey(parent.route.key, d.id));
    // (under a lens the fork is re-scored like every other route)
    const route = lens ? applyLens(real, lens) : real;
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
    const vsActual = spanned(route, data.actual, d.gameweek, span);
    const vsParent = spanned(route, parent.route, d.gameweek, span);
    return {
      id: branch.id,
      route,
      branch,
      parentId: parent.id,
      depth: parent.depth + 1,
      startGw: d.gameweek,
      decision: d,
      label: forkLabel(d, parent.route, data, true, route),
      span,
      spanTotal: vsActual.total,
      spanBase: vsActual.base,
      deltaSeason: vsActual.delta,
      deltaParent: vsParent.delta,
      mergeGw,
      blocked: knockOns(route, parent.route, d.gameweek, data),
      aliases: [],
      plan: planFor(route, d, data),
      from: parent.label.replace(/^If you'd (also )?/, "").replace(/^If you hadn't played /, "no "),
    };
  });
  return groupIdentical(nodes, parent.route, data);
}
