// "No Wildcard" routes (adr/0003 §4b): reverting a Wildcard means using your free transfers on the incoming players you
// kept longest instead. Plain-words helpers for the branch question and for the plan that replaced the Wildcard.

import type { Decision, Route, SkipReason, WildcardPlan } from "../../engine/types";
import type { TreeData } from "../model";
import { playerName } from "./routes";

/** The route is a "No Wildcard" Route with the extra −4 hit variant (Analyst only). */
export const isWildcardHit = (r: Route): boolean => (r.key.wildcardExtra ?? 0) > 0;

/** The plan on a route (at the Wildcard's GW), if that Wildcard was reverted on it. */
export function wildcardPlanOf(route: Route, gw?: number): WildcardPlan | null {
  const g = route.gameweeks.find((x) => (gw === undefined ? x.wildcardPlan !== undefined : x.gameweek === gw));
  return g?.wildcardPlan ?? null;
}

export const isWildcardDecision = (d: Decision | undefined): boolean => !!d && d.kind === "chip" && d.chip === "wildcard";

const freeTransfers = (k: number): string => (k === 0 ? "no transfers" : k === 1 ? "free transfer" : `${k} free transfers`);

/** "If you'd used your 2 free transfers instead of the Wildcard" (+ " and taken one −4 hit" on the hit variant). */
export function wildcardQuestion(plan: WildcardPlan | null, opts: { hit?: boolean; nested?: boolean; custom?: boolean } = {}): string {
  if (opts.custom) return `If you'd ${opts.nested ? "also " : ""}made only your chosen Wildcard transfers`;
  if (!plan) return opts.nested ? "If you'd also skipped Wildcard" : "If you hadn't played Wildcard";
  const also = opts.nested ? "also " : "";
  const base = plan.freeTransfers === 0 ? `If you'd ${also}made no transfers instead of the Wildcard` : `If you'd ${also}used your ${freeTransfers(plan.freeTransfers)} instead of the Wildcard`;
  return opts.hit || plan.hits > 0 ? `${base} and taken one \u22124 hit` : base;
}

export function skipReasonText(reason: SkipReason, data: TreeData): string {
  switch (reason) {
    case "budget":
      return "not enough money";
    case "club-limit":
      return `${data.snapshot.rules.clubLimit}-per-club limit`;
    case "already-owned":
      return "already in your squad";
    case "frozen":
      return "frozen";
    default:
      return "can\u2019t be made";
  }
}

export interface PlanText {
  /** Players brought in, in rank order (the ones you held longest). */
  kept: string[];
  /** Net Wildcard transfers not made. */
  notMade: number;
  skipped: { name: string; why: string }[];
  /** All of it on one line: "Kept (players you held longest): Gross, Mbeumo · Not made: 6 more · Skipped: Isak (not enough money)". */
  line: string;
  /** Your own pick (not the kept-longest default). */
  custom: boolean;
  hits: number;
}

export const isCustomPick = (r: Route): boolean => r.key.wildcardPick !== undefined;

export function planText(plan: WildcardPlan, data: TreeData, custom = false): PlanText {
  const kept = plan.kept.map((t) => playerName(data, t.playerIn));
  const skipped = plan.skipped.map((s) => ({ name: playerName(data, s.transfer.playerIn), why: skipReasonText(s.reason, data) }));
  if (custom) {
    const parts = [kept.length > 0 ? `Your pick: ${kept.join(", ")}` : "Your pick: none"];
    if (plan.hits > 0) parts.push(`${plan.hits} hit${plan.hits === 1 ? "" : "s"} (\u2212${plan.hits * 4})`);
    if (skipped.length > 0) parts.push(`Skipped: ${skipped.map((s) => `${s.name} (${s.why})`).join(", ")}`);
    return { kept, notMade: plan.dropped.length, skipped, line: parts.join(" \u00B7 "), custom: true, hits: plan.hits };
  }
  const parts = [kept.length > 0 ? `Kept (players you held longest): ${kept.join(", ")}` : "Kept: none"];
  if (plan.dropped.length > 0) parts.push(`Not made: ${plan.dropped.length} more`);
  if (skipped.length > 0) parts.push(`Skipped: ${skipped.map((s) => `${s.name} (${s.why})`).join(", ")}`);
  return { kept, notMade: plan.dropped.length, skipped, line: parts.join(" \u00B7 "), custom: false, hits: plan.hits };
}
