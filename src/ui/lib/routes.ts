import type { Decision, GameweekId, PlayerId, ReplayPolicy, Route } from "../../engine/types";
import type { TreeData } from "../model";
import { CHIP_LABEL, POLICY_LABEL } from "./format";
import { isCustomPick, isWildcardDecision, isWildcardHit, wildcardPlanOf } from "./wildcard";

export const ACTUAL_ID = "actual";

export const isActualKey = (key: Route["key"]): boolean => key.reverted.length === 0 && key.freezeFrom === undefined;

export function routeId(route: Route): string {
  const k = route.key;
  if (isActualKey(k)) return ACTUAL_ID;
  // (the "No Wildcard, plus one −4 hit" variant shares its reverted Decision with the default Route: tell them apart)
  return `${k.policy}:${k.freezeFrom ?? ""}:${k.reverted.join("+")}${k.wildcardExtra ? `|x${k.wildcardExtra}` : ""}`;
}

/** A Route that reverts exactly one Decision (no Freeze cut-off), and is not the Wildcard "plus one −4 hit" variant. */
export const isSingleDecision = (r: Route): boolean => r.key.reverted.length === 1 && r.key.freezeFrom === undefined && !r.key.wildcardExtra;

export type BranchKind = Decision["kind"];

export interface Branch {
  id: string;
  route: Route;
  policy: ReplayPolicy;
  /** Multi-decision routes (e.g. Freeze from a GW) count as transfer sets. */
  kind: BranchKind;
  decisions: Decision[];
  /** GW of the Decision Point. */
  startGw: GameweekId;
  /** First GW from which the route is the Actual Route again (squad and points), or null if it never rejoins. */
  mergeGw: GameweekId | null;
  /** Long human name, e.g. "Alice \u2192 Bob" (out \u2192 in). */
  title: string;
  /** Compact name for the tree. */
  short: string;
}

export const playerName = (data: TreeData, id: PlayerId): string => data.players[id]?.webName ?? `#${id}`;

export function describeDecision(d: Decision, data: TreeData, short = false): string {
  const n = (id: PlayerId) => playerName(data, id);
  if (d.kind === "chip") return CHIP_LABEL[d.chip];
  if (d.kind === "transfer") return `${n(d.transfer.playerOut)} \u2192 ${n(d.transfer.playerIn)}`;
  return short ? `${d.transfers.length} transfers` : `All ${d.transfers.length} transfers`;
}

const sameSquad = (a: number[], b: number[]): boolean => {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((p) => s.has(p));
};

/**
 * First GW from which `route` is `base` again (same Squad and same points from there to the end), or null if it
 * never rejoins. `base` is the Actual Route for a branch, or the parent branch for a nested fork.
 */
export function mergeGwBetween(route: Route, base: Route): GameweekId | null {
  const diff: boolean[] = [];
  route.gameweeks.forEach((g, i) => {
    const a = base.gameweeks[i];
    const netDiffers = g.netPoints !== a.netPoints;
    const bothFreeHit = g.chip === "freehit" && a.chip === "freehit";
    // A Free Hit GW hides the permanent squad, so it can't tell us the route has rejoined.
    diff.push(bothFreeHit && i > 0 ? netDiffers || diff[i - 1] : !sameSquad(g.squad, a.squad) || netDiffers);
  });
  const last = diff.lastIndexOf(true);
  if (last < 0 || last === diff.length - 1) return null;
  return route.gameweeks[last].gameweek + 1;
}

export function buildBranches(data: TreeData): Branch[] {
  const byId = new Map(data.decisions.map((d) => [d.id, d]));
  return data.branches.map((route) => {
    const decisions = route.key.reverted.flatMap((id) => byId.get(id) ?? []);
    const startGw = route.divergesAt ?? Math.min(...decisions.map((d) => d.gameweek), route.key.freezeFrom ?? Infinity);
    const single = decisions.length === 1 && route.key.freezeFrom === undefined ? decisions[0] : null;
    let title: string;
    let short: string;
    let kind: BranchKind = "transfer-set";
    if (single) {
      kind = single.kind;
      title = describeDecision(single, data);
      short = describeDecision(single, data, true);
      if (single.kind === "transfer-set") {
        title = `GW${single.gameweek}: ${title}`;
        short = `GW${single.gameweek} ${short}`;
      }
      // A reverted Wildcard on Follow-the-slot is "used your free transfers instead" (adr/0003 §4b)
      const plan = isWildcardDecision(single) && route.key.policy === "follow-slot" ? wildcardPlanOf(route, single.gameweek) : null;
      if (plan) {
        const hit = isWildcardHit(route);
        const k = plan.freeTransfers;
        title = hit ? `No Wildcard: ${k + 1} transfers (one \u22124 hit)` : `No Wildcard: ${k} free transfer${k === 1 ? "" : "s"}`;
        short = hit ? "No Wildcard + \u22124 hit" : "No Wildcard";
        if (isCustomPick(route)) {
          title = "No Wildcard: your pick";
          short = "No Wildcard \u00B7 your pick";
        }
      }
    } else {
      const from = route.key.freezeFrom;
      title = from === 1 ? "Never transferred (baseline)" : `Frozen from GW${from ?? startGw}`;
      short = from === 1 ? "Never transferred" : `Frozen from GW${from ?? startGw}`;
    }
    return {
      id: routeId(route),
      route,
      policy: route.key.policy,
      kind,
      decisions,
      startGw,
      mergeGw: mergeGwBetween(route, data.actual),
      title,
      short: route.key.policy === "freeze" && single ? `${short} \u00B7 freeze` : short,
    };
  });
}

export function branchSubtitle(b: Branch): string {
  return `GW${b.startGw} \u00B7 ${POLICY_LABEL[b.policy]}`;
}
