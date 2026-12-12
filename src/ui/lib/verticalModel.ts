// The phone layout: the same story, read top to bottom with normal page scrolling.
//
//   trunk:   [GW1 card] ... [bubble] [branches at that Decision Point] [card] ... [total]
//   branch:  header, then its own cards and bubbles (a thread-style sub-timeline) and, at the bubble where a
//            fork leaves it, its nested forks. A route is opened inline up to two levels deep; anything deeper
//            opens as its own full-screen route view, whose root counts as level 0 again.
//
// This file is pure: it turns TreeData + the visible forks into a list of blocks the components render.

import type { GameweekId } from "../../engine/types";
import type { TreeData } from "../model";
import { columnIndexForGw } from "./canvasLayout";
import type { ForkNode } from "./forks";
import { segmentsOf } from "./segments";
import type { Segment } from "./segments";
import { storyItems } from "./story";
import type { StoryItem } from "./story";

/** Levels opened inline (1 = a branch off the trunk, 2 = a fork of it). Level 3 opens as a route view. */
export const MAX_INLINE_LEVEL = 2;
/** More than this many branches at one Decision Point become a swipeable row instead of a stack. */
export const SWIPE_FROM = 4;

export interface VCard {
  type: "card";
  key: string;
  seg: Segment;
  /** "actual" for the trunk, otherwise the branch's route id. */
  routeId: string;
  /** Branch the card belongs to (undefined on the trunk). */
  branchId?: string;
  /** Indent level of the thread it sits in (0 = the trunk). */
  level: number;
}

export interface VBubble {
  type: "bubble";
  key: string;
  gw: GameweekId;
  items: StoryItem[];
  level: number;
}

export interface VBranch {
  node: ForkNode;
  /** 1 for a branch off the trunk (or off a route view's root), 2 for a fork of it, ... */
  level: number;
  expanded: boolean;
  /** Opens in place. False from level 3 on: those open as a route view. */
  inline: boolean;
  body: VBody | null;
}

export interface VGroup {
  type: "group";
  key: string;
  /** The Decision Point (GW) the branches leave from. */
  gw: GameweekId;
  parentId: string | null;
  level: number;
  items: VBranch[];
  /** "These overlap..." note: shown when 2+ branches leave from the same point. */
  note: boolean;
  /** Many branches: a swipeable row instead of a stack. */
  swipe: boolean;
}

export type VBlock = VCard | VBubble | VGroup;

export interface VBody {
  blocks: VBlock[];
  /** How the route ends: back on its parent at a GW, or on its own total. */
  end: { kind: "rejoin"; gw: GameweekId } | { kind: "end"; gw: GameweekId };
}

export interface VerticalModel {
  segments: Segment[];
  /** The trunk, top to bottom (the result card is drawn after the last block). */
  blocks: VBlock[];
}

export const groupFlags = (count: number): { note: boolean; swipe: boolean } => ({ note: count >= 2, swipe: count > SWIPE_FROM });

/** Px a thread's cards are pushed in from the trunk column: nothing on the trunk, then 18 per level (+8 for the thread's own margin). */
export const indentFor = (level: number): number => (level <= 0 ? 0 : level * 18 + 8);

function bodyFor(
  data: TreeData,
  node: ForkNode,
  level: number,
  expanded: ReadonlySet<string>,
  childrenOf: (n: ForkNode) => ForkNode[],
): VBody {
  const last = node.mergeGw ? node.mergeGw - 1 : data.latestGw;
  const segs = segmentsOf(node.route, node.startGw, last);
  const kids = childrenOf(node);
  const blocks: VBlock[] = [];
  segs.forEach((seg, j) => {
    if (j > 0) {
      blocks.push({ type: "bubble", key: `${node.id}:b${seg.from}`, gw: seg.from, level, items: storyItems(seg.gws[0], segs[j - 1].gws.at(-1), data) });
      const here = kids.filter((k) => (segs.findIndex((s) => k.startGw >= s.from && k.startGw <= s.to) === j));
      if (here.length > 0) blocks.push(groupOf(data, here, node.id, seg.from, level + 1, expanded, childrenOf));
    }
    blocks.push({ type: "card", key: `${node.id}@${seg.from}`, seg, routeId: node.id, branchId: node.id, level });
  });
  return { blocks, end: node.mergeGw ? { kind: "rejoin", gw: node.mergeGw } : { kind: "end", gw: data.latestGw } };
}

function groupOf(
  data: TreeData,
  nodes: ForkNode[],
  parentId: string | null,
  gw: GameweekId,
  level: number,
  expanded: ReadonlySet<string>,
  childrenOf: (n: ForkNode) => ForkNode[],
): VGroup {
  const items: VBranch[] = [...nodes]
    .sort((a, b) => b.deltaParent - a.deltaParent)
    .map((node) => {
      const inline = level <= MAX_INLINE_LEVEL;
      const open = inline && expanded.has(node.id);
      return { node, level, expanded: open, inline, body: open ? bodyFor(data, node, level, expanded, childrenOf) : null };
    });
  return { type: "group", key: `g:${parentId ?? "T"}:${gw}`, gw, parentId, level, items, ...groupFlags(items.length) };
}

/** The whole page: the trunk with every visible branch. */
export function buildVertical(
  data: TreeData,
  roots: ForkNode[],
  expanded: ReadonlySet<string>,
  childrenOf: (n: ForkNode) => ForkNode[],
): VerticalModel {
  const segments = segmentsOf(data.actual);
  const blocks: VBlock[] = [];
  segments.forEach((seg, i) => {
    const here = roots.filter((r) => columnIndexForGw(segments, r.startGw) === i);
    const group = here.length > 0 ? groupOf(data, here, null, seg.from, 1, expanded, childrenOf) : null;
    if (i > 0) {
      blocks.push({ type: "bubble", key: `tb${seg.from}`, gw: seg.from, level: 0, items: storyItems(seg.gws[0], segments[i - 1].gws.at(-1), data) });
      if (group) blocks.push(group);
      blocks.push({ type: "card", key: `t${seg.from}`, seg, routeId: "actual", level: 0 });
    } else {
      blocks.push({ type: "card", key: `t${seg.from}`, seg, routeId: "actual", level: 0 });
      if (group) blocks.push(group);
    }
  });
  return { segments, blocks };
}

/** A route view (level 3 and deeper): the route itself as level 0, its forks inline from level 1. */
export function buildRouteView(
  data: TreeData,
  node: ForkNode,
  expanded: ReadonlySet<string>,
  childrenOf: (n: ForkNode) => ForkNode[],
): VBody {
  return bodyFor(data, node, 0, expanded, childrenOf);
}

/** Every branch currently on the page, at any depth (so the GW detail sheet can open their cards). */
export function collectBranches(blocks: VBlock[]): VBranch[] {
  const out: VBranch[] = [];
  const walk = (bs: VBlock[]) => {
    for (const b of bs) {
      if (b.type !== "group") continue;
      for (const item of b.items) {
        out.push(item);
        if (item.body) walk(item.body.blocks);
      }
    }
  };
  walk(blocks);
  return out;
}

/** The trunk card that covers a gameweek (a card spanning GW4-GW8 is the card for GW4 to GW8). */
export function trunkCardForGw(model: VerticalModel, gw: GameweekId): VCard {
  const seg = model.segments[columnIndexForGw(model.segments, gw)];
  return model.blocks.find((b): b is VCard => b.type === "card" && b.level === 0 && b.seg === seg)!;
}

/** DOM id of a trunk card, for scrolling to it. */
export const trunkCardId = (seg: Segment): string => `vt-card-${seg.from}`;
