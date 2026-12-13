// What the share card says about a season: the biggest regret, the best call, and a tiny tree glyph.
// Pure functions over TreeData and the first-level Follow-the-slot branches (the same ForkNodes the canvas shows,
// so an identical-route group such as "kept B.Fernandes = none of the GW4 transfers" is one honest entry).

import type { Decision } from "../../engine/types";
import type { TreeData } from "../model";
import { CHIP_LABEL, fmtDelta } from "./format";
import type { ForkNode } from "./forks";
import { rootNodes } from "./forks";
import { applyLens } from "./lens";
import { buildBranches, playerName } from "./routes";

export interface Highlight {
  /** "If I'd kept Kayode" */
  label: string;
  /** "+4" or "gained 71 pts" */
  value: string;
  /** label and value on one line: "If I'd kept Kayode · +4" */
  line: string;
  /** Season delta of the route (route minus actual). */
  delta: number;
}

export interface GlyphBranch {
  /** 0..1 along the trunk where the branch leaves. */
  at: number;
  delta: number;
  highlight: "regret" | "best" | null;
}

/** What a hindsight lens would have made of the whole real season: its total, and the gain over the real total. */
export interface LensTotal {
  id: "captain" | "xi";
  /** "Best captain", "Best 11" */
  label: string;
  total: number;
  gain: number;
}

export interface ShareModel {
  total: number;
  /** Always the whole season on your real squad, whatever lens or span the screen is showing. */
  lenses: LensTotal[];
  latestGw: number;
  regret: Highlight | null;
  best: Highlight | null;
  glyph: GlyphBranch[];
  /** No branches at all (nothing to ask "what if" about). */
  empty: boolean;
}

const make = (label: string, value: string, delta: number): Highlight => ({ label, value, line: `${label} \u00B7 ${value}`, delta });

/** The decisions a node stands for: itself plus every identical route folded into it. */
const decisionsOf = (n: ForkNode): Decision[] => [n.decision, ...n.aliases.map((a) => a.decision)];
/** Identical routes that include a whole GW's transfers read as "my GW4 transfers", not as one player. */
const wholeSet = (n: ForkNode): Decision | undefined => decisionsOf(n).find((d) => d.kind === "transfer-set");

/** "If I'd kept Kayode · +4": the alternative would have scored more. */
export function regretHighlight(n: ForkNode, data: TreeData): Highlight {
  const delta = n.deltaSeason;
  const value = fmtDelta(delta);
  const set = wholeSet(n);
  if (set) return make(`If I'd made none of my GW${set.gameweek} transfers`, value, delta);
  const d = n.decision;
  if (d.kind === "chip" && d.chip === "wildcard") return make("If I'd used my free transfers instead of the Wildcard", value, delta);
  if (d.kind === "chip") return make(`If I hadn't played ${CHIP_LABEL[d.chip]}`, value, delta);
  if (d.kind === "transfer") return make(`If I'd kept ${playerName(data, d.transfer.playerOut)}`, value, delta);
  return make(`If I'd skipped GW${d.gameweek}`, value, delta);
}

/** "Selling B.Fernandes for Palmer · gained 71 pts": the decision paid off (the alternative scored less). */
export function bestCallHighlight(n: ForkNode, data: TreeData): Highlight {
  const delta = n.deltaSeason;
  const gained = Math.abs(delta);
  const set = wholeSet(n);
  if (set) return make(`My GW${set.gameweek} transfers`, `gained ${gained} pts vs not making them`, delta);
  const d = n.decision;
  if (d.kind === "chip") return make(`Playing ${CHIP_LABEL[d.chip]}`, `gained ${gained} pts`, delta);
  if (d.kind === "transfer") {
    return make(`Selling ${playerName(data, d.transfer.playerOut)} for ${playerName(data, d.transfer.playerIn)}`, `gained ${gained} pts`, delta);
  }
  return make(`My GW${d.gameweek} moves`, `gained ${gained} pts`, delta);
}

/** The branch with the largest positive delta (first wins a tie), or null if none beat what you did. */
export const pickRegret = (nodes: ForkNode[]): ForkNode | null =>
  nodes.reduce<ForkNode | null>((best, n) => (n.deltaSeason > 0 && (!best || n.deltaSeason > best.deltaSeason) ? n : best), null);

/** The branch with the most negative delta (first wins a tie), or null if every change helped. */
export const pickBest = (nodes: ForkNode[]): ForkNode | null =>
  nodes.reduce<ForkNode | null>((best, n) => (n.deltaSeason < 0 && (!best || n.deltaSeason < best.deltaSeason) ? n : best), null);

/** The Best captain and Best 11 totals of the real trunk (the same numbers as the hindsight rows in Branches). */
export function lensTotals(data: TreeData): LensTotal[] {
  return (
    [
      { id: "captain", label: "Best captain", lens: { bestCaptain: true, best11: false } },
      { id: "xi", label: "Best 11", lens: { bestCaptain: false, best11: true } },
    ] as const
  ).map((l) => {
    const total = applyLens(data.actual, l.lens).total;
    return { id: l.id, label: l.label, total, gain: total - data.actual.total };
  });
}

export function shareModel(data: TreeData, nodes: ForkNode[] = rootNodes(data, buildBranches(data))): ShareModel {
  const regretNode = pickRegret(nodes);
  const bestNode = pickBest(nodes);
  const span = Math.max(1, data.latestGw - 1);
  // The two highlighted branches always appear, plus the next biggest movers, so the glyph stays clean.
  const chosen = new Set<ForkNode>([regretNode, bestNode].filter((n): n is ForkNode => n !== null));
  for (const n of [...nodes].sort((a, b) => Math.abs(b.deltaSeason) - Math.abs(a.deltaSeason))) {
    if (chosen.size >= 7) break;
    chosen.add(n);
  }
  const glyph: GlyphBranch[] = [...chosen].map((n) => ({
    at: Math.min(1, Math.max(0, (n.startGw - 1) / span)),
    delta: n.deltaSeason,
    highlight: n === regretNode ? ("regret" as const) : n === bestNode ? ("best" as const) : null,
  }));
  return {
    total: data.actual.total,
    lenses: lensTotals(data),
    latestGw: data.latestGw,
    regret: regretNode ? regretHighlight(regretNode, data) : null,
    best: bestNode ? bestCallHighlight(bestNode, data) : null,
    glyph,
    empty: nodes.length === 0,
  };
}

/** The headline name on the card: the team, "My season" when hidden, "Demo team" for the demo. */
export function cardTeamName(data: TreeData, hideName: boolean): string {
  if (hideName) return "My season";
  return data.isDemo ? "Demo team" : data.manager.teamName;
}

/** The URL to share: the current one reduced to ?team= (or ?demo=) and &gw=. */
export function shareUrl(href: string): string {
  const url = new URL(href);
  const keep = new URLSearchParams();
  for (const k of ["team", "demo", "gw"]) {
    const v = url.searchParams.get(k);
    if (v) keep.set(k, v);
  }
  url.search = keep.toString();
  url.hash = "";
  return url.toString();
}
