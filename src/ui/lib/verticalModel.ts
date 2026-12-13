// The phone layout: a single trunk down the middle of the page, read top to bottom with normal page scrolling.
//
// Every route is a "screen": your season, or any branch opened from it. A screen is a column of pitch cards and
// connector bubbles on one centred line. Where the owner made a decision, small arrows leave the line: down-left
// (orange) for a route that would have scored LESS, down-right (blue) for one that would have scored MORE. A branch
// shows nothing but its arrow until the arrow is tapped; then that route opens as its own screen (a trail of them
// when you keep branching), instead of being drawn inline.
//
// This file is pure: it turns TreeData + the forks into the blocks a screen renders.

import type { GameweekId } from "../../engine/types";
import type { TreeData } from "../model";
import { columnIndexForGw } from "./canvasLayout";
import type { ForkNode } from "./forks";
import { segmentsOf } from "./segments";
import type { Segment } from "./segments";
import { storyItems } from "./story";
import type { StoryItem } from "./story";

export type ArrowSide = "left" | "right";

/** Left for a route that would have scored less (minus points), right for one that would have scored more (or the same). */
export const arrowSide = (delta: number): ArrowSide => (delta < 0 ? "left" : "right");

export interface VCard {
  type: "card";
  key: string;
  seg: Segment;
  /** "actual" for your season, otherwise the route's id. */
  routeId: string;
}

export interface VBubble {
  type: "bubble";
  key: string;
  gw: GameweekId;
  items: StoryItem[];
}

/** The arrows leaving the trunk at one Decision Point. */
export interface VFan {
  type: "fan";
  key: string;
  gw: GameweekId;
  parentId: string | null;
  /** Routes that would have scored less, biggest loss first. */
  left: ForkNode[];
  /** Routes that would have scored more (or the same), biggest gain first. */
  right: ForkNode[];
  /** 2+ arrows here: they overlap, so it gets the small info icon. */
  note: boolean;
}

export type VBlock = VCard | VBubble | VFan;

export type VEnd = { kind: "result" } | { kind: "rejoin"; gw: GameweekId } | { kind: "end"; gw: GameweekId };

export interface VScreen {
  /** "season" or the route's id. */
  id: string;
  node: ForkNode | null;
  segments: Segment[];
  blocks: VBlock[];
  end: VEnd;
  /** First and last GW the screen covers. */
  firstGw: GameweekId;
  lastGw: GameweekId;
}

/** Split forks into the two sides of the trunk. */
export function splitBySide(nodes: ForkNode[]): { left: ForkNode[]; right: ForkNode[] } {
  const left = nodes.filter((n) => arrowSide(n.deltaParent) === "left").sort((a, b) => a.deltaParent - b.deltaParent);
  const right = nodes.filter((n) => arrowSide(n.deltaParent) === "right").sort((a, b) => b.deltaParent - a.deltaParent);
  return { left, right };
}

function fanOf(nodes: ForkNode[], parentId: string | null, gw: GameweekId): VFan {
  return { type: "fan", key: `fan:${parentId ?? "T"}:${gw}`, gw, parentId, ...splitBySide(nodes), note: nodes.length >= 2 };
}

/** One screen: your season (node = null) or a route opened from it. */
export function buildScreen(
  data: TreeData,
  node: ForkNode | null,
  roots: ForkNode[],
  childrenOf: (n: ForkNode) => ForkNode[],
): VScreen {
  const id = node ? node.id : "season";
  const routeId = node ? node.id : "actual";
  const last = node ? (node.mergeGw ? node.mergeGw - 1 : data.latestGw) : data.latestGw;
  const segments = node ? segmentsOf(node.route, node.startGw, last) : segmentsOf(data.actual);
  const forks = node ? childrenOf(node) : roots;
  const indexFor = (n: ForkNode) =>
    node ? Math.max(0, segments.findIndex((s) => n.startGw >= s.from && n.startGw <= s.to)) : columnIndexForGw(segments, n.startGw);

  const blocks: VBlock[] = [];
  segments.forEach((seg, i) => {
    const here = forks.filter((f) => indexFor(f) === i);
    const fan = here.length > 0 ? fanOf(here, node?.id ?? null, seg.from) : null;
    const card: VCard = { type: "card", key: `${id}@${seg.from}`, seg, routeId };
    if (i === 0) {
      blocks.push(card);
      if (fan) blocks.push(fan);
    } else {
      const items = storyItems(seg.gws[0], segments[i - 1].gws.at(-1), data);
      if (items.length > 0) blocks.push({ type: "bubble", key: `${id}:b${seg.from}`, gw: seg.from, items });
      if (fan) blocks.push(fan);
      blocks.push(card);
    }
  });
  const end: VEnd = !node ? { kind: "result" } : node.mergeGw ? { kind: "rejoin", gw: node.mergeGw } : { kind: "end", gw: data.latestGw };
  return { id, node, segments, blocks, end, firstGw: segments[0].from, lastGw: segments.at(-1)!.to };
}

/** DOM id of a card on a screen, for scrolling to it. */
export const cardId = (screenId: string, seg: Segment): string => `vt-${screenId}-${seg.from}`;
export const endId = (screenId: string): string => `vt-${screenId}-end`;

/** Where a gameweek is on a screen: the card that covers it, or above/below what the route shows. */
export type GwTarget = { kind: "card"; card: VCard } | { kind: "top" } | { kind: "end" };

export function targetForGw(screen: VScreen, gw: GameweekId): GwTarget {
  if (gw < screen.firstGw) return { kind: "top" };
  if (gw > screen.lastGw) return { kind: "end" };
  const card = screen.blocks.find((b): b is VCard => b.type === "card" && gw >= b.seg.from && gw <= b.seg.to);
  return card ? { kind: "card", card } : { kind: "top" };
}

export const screenCards = (screen: VScreen): VCard[] => screen.blocks.filter((b): b is VCard => b.type === "card");

/** "kept Calvert-Lewin": a route's name without the question words, for breadcrumbs. */
export const routeShortName = (n: ForkNode): string =>
  n.label.replace(/^If you'd (also )?/, "").replace(/^If you hadn't played /, "no ").replace(/^If you'd also skipped /, "no ");

/** The text on an arrow: the question, with a merged "A = B" group shortened to its first part. */
export function arrowLabel(n: ForkNode): string {
  const first = n.label.split(" = ")[0];
  return n.aliases.length > 0 ? `${first} (+${n.aliases.length})` : first;
}

/** Walk a list of route ids down from your season (the first id is a branch off the trunk) back to forks; null if one is gone. */
export function resolveTrail(ids: string[], roots: ForkNode[], childrenOf: (n: ForkNode) => ForkNode[]): ForkNode[] | null {
  const out: ForkNode[] = [];
  let pool = roots;
  for (const id of ids) {
    const n = pool.find((x) => x.id === id);
    if (!n) return null;
    out.push(n);
    pool = childrenOf(n);
  }
  return out;
}
