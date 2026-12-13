// Plain-words descriptions for the story canvas: what happened at a connector, and what a branch asks.

import type { ChipName, RouteGameweek } from "../../engine/types";
import type { TreeData } from "../model";
import { CHIP_LABEL } from "./format";
import { skipWhy } from "./knockons";
import { playerName } from "./routes";
import type { Branch } from "./routes";
import { isCustomPick, isWildcardDecision, isWildcardHit, wildcardPlanOf, wildcardQuestion } from "./wildcard";

export type StoryItem =
  | { kind: "move"; out: string; in: string }
  | { kind: "chip"; chip: ChipName; title: string; detail: string }
  | { kind: "skip"; out: string; in: string; why: string }
  | { kind: "hit"; points: number }
  | { kind: "note"; text: string };

const MAX_MOVES = 4;

/** What happened between two GWs, or [] when nothing did (then the trunk just continues, with no connector). */
export function storyItems(rg: RouteGameweek, prev: RouteGameweek | undefined, data: TreeData): StoryItem[] {
  const n = (id: number) => playerName(data, id);
  const items: StoryItem[] = [];
  if (rg.chip) {
    const bench = rg.lineup.filter((p) => p.chosenSlot > 11).reduce((s, p) => s + p.points, 0);
    const detail: Record<ChipName, string> = {
      "3xc": rg.captain !== null ? `on ${n(rg.captain)}` : "",
      bboost: `bench scored ${bench}`,
      freehit: "one-week squad",
      wildcard: `${rg.transfersApplied.length} transfers`,
    };
    items.push({ kind: "chip", chip: rg.chip, title: CHIP_LABEL[rg.chip], detail: detail[rg.chip] });
  }
  rg.transfersApplied.slice(0, MAX_MOVES).forEach((t) => items.push({ kind: "move", out: n(t.playerOut), in: n(t.playerIn) }));
  if (rg.transfersApplied.length > MAX_MOVES) items.push({ kind: "note", text: `+${rg.transfersApplied.length - MAX_MOVES} more transfers` });
  for (const s of rg.transfersSkipped) {
    items.push({ kind: "skip", out: n(s.transfer.playerOut), in: n(s.transfer.playerIn), why: skipWhy(s.reason, s.transfer, data) });
  }
  if (rg.hitPoints > 0) items.push({ kind: "hit", points: rg.hitPoints });
  // Only real decisions get a connector. The one other moment worth a note: the GW after a Free Hit.
  const afterFreeHit = prev?.chip === "freehit" && !rg.chip && rg.transfersApplied.length === 0;
  if (afterFreeHit) items.unshift({ kind: "note", text: "Free Hit over: back to your usual squad" });
  return items;
}

const ITEM_H: Record<StoryItem["kind"], number> = { move: 26, chip: 26, skip: 44, hit: 24, note: 24 };
export const BUBBLE_W = 236;
export const bubbleHeight = (items: StoryItem[]): number => 46 + items.reduce((h, i) => h + ITEM_H[i.kind], 0);

/** What a branch asks, in plain words. */
export function branchQuestion(b: Branch, data: TreeData): string {
  const d = b.decisions[0];
  if (!d) return b.title;
  if (isWildcardDecision(d) && b.policy === "follow-slot") return wildcardQuestion(wildcardPlanOf(b.route, d.gameweek), { hit: isWildcardHit(b.route), custom: isCustomPick(b.route) });
  if (d.kind === "chip") return `If you hadn't played ${CHIP_LABEL[d.chip]}`;
  if (d.kind === "transfer") return `If you'd kept ${playerName(data, d.transfer.playerOut)}`;
  return `If you'd made none of the GW${d.gameweek} transfers`;
}
