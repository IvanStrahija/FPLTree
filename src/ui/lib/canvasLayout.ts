// Geometry of the story canvas. Everything is in "world" pixels; the trunk runs along y = 0.
//
//   [GW1 card] --GW2 bubble--> [GW2 card] --> ...  --> [Result card]   [branch endings list]
//
// Columns are the Actual Route's Segments. Each Follow-the-slot branch hangs above (it would have
// scored more) or below (it would have scored less) the column where it forks, as a compact ghost
// card; expanded, it becomes its own row of pitch cards in the same columns, and can fork again
// (nested forks hang further out from the trunk than the row they come from). Lanes are packed so
// branches from different Decision Points share a row.

import type { GameweekId } from "../../engine/types";
import type { TreeData } from "../model";
import type { ForkNode } from "./forks";
import { segmentsOf } from "./segments";
import type { Segment } from "./segments";
import { BUBBLE_W, bubbleHeight, storyItems } from "./story";
import type { StoryItem } from "./story";
import type { Branch } from "./routes";
import { ACTUAL_ID } from "./routes";

export const CARD_W = 336;
export const CARD_H = 520;
export const GAP = 300;
export const GHOST_W = 272;
export const GHOST_H = 112;
export const LANE_GAP = 44;
export const LABEL_H = 52;
const RADIUS = 18;

export interface Bubble {
  key: string;
  cx: number;
  cy: number;
  w: number;
  h: number;
  gw: GameweekId;
  items: StoryItem[];
}

export interface CardPos {
  key: string;
  seg: Segment;
  x: number;
  y: number;
  routeId: string;
  /** Branch the card belongs to (undefined on the trunk). */
  branchId?: string;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BranchLayout {
  node: ForkNode;
  branch: Branch;
  depth: number;
  expanded: boolean;
  side: "up" | "down";
  lineY: number;
  x0: number;
  /** Delta used for colour: vs the parent branch (vs the Actual Route for a first-level branch). */
  delta: number;
  /** Delta vs the Actual Route's season total. */
  deltaSeason: number;
  total: number;
  forkPath: string;
  ghost: Rect;
  cards: CardPos[];
  bubbles: Bubble[];
  linePaths: string[];
  mergePath: string | null;
  mergePill: { x: number; y: number; gw: GameweekId } | null;
  endTag: { x: number; y: number } | null;
  label: Rect;
  /** Everything the branch occupies, for panning to it. */
  bounds: Rect;
}

export interface CanvasLayout {
  trunkCards: CardPos[];
  trunkBubbles: Bubble[];
  trunkPath: string;
  arrows: { x: number; y: number }[];
  branches: BranchLayout[];
  result: Rect;
  list: Rect;
  bounds: Rect;
  /** Where the trunk starts (left of the root card). */
  startX: number;
}

const colX = (i: number) => i * (CARD_W + GAP);

interface Item {
  node: ForkNode;
  parent: Item | null;
  exp: boolean;
  side: "up" | "down";
  x0: number;
  x1: number;
  segs: Segment[];
  mergeCol: number | null;
  lane: number;
}

export function buildCanvas(
  data: TreeData,
  roots: ForkNode[],
  expanded: ReadonlySet<string>,
  childrenOf: (node: ForkNode) => ForkNode[],
): CanvasLayout {
  const segs = segmentsOf(data.actual);
  const cols = segs.map((seg, i) => ({ seg, x: colX(i) }));
  const colIndexOf = (gw: GameweekId): number => {
    let idx = 0;
    cols.forEach((c, i) => {
      if (c.seg.from <= gw) idx = i;
    });
    return idx;
  };

  const trunkCards: CardPos[] = cols.map((c) => ({ key: `t${c.seg.from}`, seg: c.seg, x: c.x, y: -CARD_H / 2, routeId: ACTUAL_ID }));
  const trunkBubbles: Bubble[] = cols.slice(1).map((c, i) => {
    const prev = cols[i].seg.gws.at(-1);
    const items = storyItems(c.seg.gws[0], prev, data);
    return { key: `tb${c.seg.from}`, cx: c.x - GAP / 2, cy: 0, w: BUBBLE_W, h: bubbleHeight(items), gw: c.seg.from, items };
  });

  const n = cols.length;
  const resultX = colX(n);
  const startX = -70;
  const arrows = cols.slice(1).map((c) => ({ x: c.x - 4, y: 0 }));
  arrows.push({ x: resultX - 4, y: 0 });
  const trunkPath = `M${startX} 0 H${resultX}`;

  // ---- the visible tree of branches: roots, plus the forks of every expanded node ----
  const items: Item[] = [];
  const visit = (node: ForkNode, parent: Item | null) => {
    const exp = expanded.has(node.id);
    const x0 = cols[colIndexOf(node.startGw)].x;
    const last = node.mergeGw ? node.mergeGw - 1 : data.latestGw;
    const bs = exp ? segmentsOf(node.route, node.startGw, last) : [];
    const mergeCol = node.mergeGw ? colIndexOf(node.mergeGw) : null;
    let x1 = x0 + GHOST_W;
    if (exp) {
      const lastRight = colX(colIndexOf(bs.at(-1)!.from)) + CARD_W;
      x1 = mergeCol !== null ? colX(mergeCol) - GAP / 2 : lastRight + 24 + 210;
    }
    const side: Item["side"] = parent ? parent.side : node.deltaSeason > 0 ? "up" : "down";
    const item: Item = { node, parent, exp, side, x0, x1, segs: bs, mergeCol, lane: 0 };
    items.push(item);
    if (exp) childrenOf(node).forEach((c) => visit(c, item));
  };
  roots.forEach((r) => visit(r, null));

  // ---- lanes: a fork sits in a lane further from the trunk than the row it comes from ----
  const lanes: Record<"up" | "down", { spans: [number, number][]; exp: boolean }[]> = { up: [], down: [] };
  [...items]
    .sort((a, b) => a.node.depth - b.node.depth || a.x0 - b.x0 || Number(b.exp) - Number(a.exp) || Math.abs(a.node.deltaParent) - Math.abs(b.node.deltaParent))
    .forEach((it) => {
      const ls = lanes[it.side];
      let j = it.parent ? it.parent.lane + 1 : 0;
      for (;; j++) {
        while (ls.length <= j) ls.push({ spans: [], exp: false });
        if (!ls[j].spans.some(([a, b]) => it.x0 - 24 < b && it.x1 + 24 > a)) break;
      }
      ls[j].spans.push([it.x0, it.x1]);
      ls[j].exp ||= it.exp;
      it.lane = j;
    });

  const laneLineY = (side: "up" | "down", j: number): number => {
    let edge = (CARD_H / 2 + LANE_GAP) * (side === "up" ? -1 : 1);
    for (let k = 0; k <= j; k++) {
      const l = lanes[side][k];
      const h = l.exp ? LABEL_H + CARD_H : GHOST_H;
      const top = side === "up" ? edge - h : edge;
      const line = top + (l.exp ? LABEL_H + CARD_H / 2 : GHOST_H / 2);
      if (k === j) return line;
      edge = side === "up" ? top - LANE_GAP : top + h + LANE_GAP;
    }
    return 0;
  };

  // ---- geometry, parents before children ----
  const laid = new Map<string, BranchLayout>();
  const out: BranchLayout[] = [];
  [...items]
    .sort((a, b) => a.node.depth - b.node.depth)
    .forEach((it) => {
      const node = it.node;
      const lineY = laneLineY(it.side, it.lane);
      const sign = it.side === "up" ? -1 : 1;
      const parentL = it.parent ? laid.get(it.parent.node.id)! : null;
      const parentY = parentL ? parentL.lineY : 0;
      const parentBubbles = parentL ? parentL.bubbles : trunkBubbles;
      const startCol = colIndexOf(node.startGw);
      const stub = !parentL && startCol === 0;
      const fx = stub ? it.x0 - 44 : it.x0 - GAP / 2;
      const bubbleAt = (cx: number) => parentBubbles.find((b) => Math.abs(b.cx - cx) < 1);
      const fy0 = stub ? 0 : parentY + sign * ((bubbleAt(fx)?.h ?? 0) / 2);
      const forkPath = `M${fx} ${fy0} V${lineY - sign * RADIUS} Q${fx} ${lineY} ${fx + RADIUS} ${lineY} H${it.x0}`;
      const ghost: Rect = { x: it.x0, y: lineY - GHOST_H / 2, w: GHOST_W, h: GHOST_H };

      const cards: CardPos[] = [];
      const bubbles: Bubble[] = [];
      const linePaths: string[] = [];
      let mergePath: string | null = null;
      let mergePill: BranchLayout["mergePill"] = null;
      let endTag: BranchLayout["endTag"] = null;
      let bounds: Rect = { x: it.x0, y: ghost.y, w: GHOST_W, h: GHOST_H };

      if (it.exp) {
        it.segs.forEach((s, j) => {
          const x = colX(colIndexOf(s.from));
          cards.push({ key: `${node.id}@${s.from}`, seg: s, x, y: lineY - CARD_H / 2, routeId: node.id, branchId: node.id });
          if (j > 0) {
            const prevSeg = it.segs[j - 1];
            const px = colX(colIndexOf(prevSeg.from));
            const its = storyItems(s.gws[0], prevSeg.gws.at(-1), data);
            bubbles.push({ key: `${node.id}:b${s.from}`, cx: x - GAP / 2, cy: lineY, w: BUBBLE_W, h: bubbleHeight(its), gw: s.from, items: its });
            linePaths.push(`M${px + CARD_W} ${lineY} H${x}`);
          }
        });
        const lastRight = cards.at(-1)!.x + CARD_W;
        let right = lastRight;
        if (it.mergeCol !== null && node.mergeGw) {
          // Rejoins its parent: the trunk for a first-level branch, the branch it forked from otherwise.
          const mx = colX(it.mergeCol) - GAP / 2;
          const edge = parentY + sign * ((bubbleAt(mx)?.h ?? 0) / 2);
          mergePath = `M${lastRight} ${lineY} H${mx - RADIUS} Q${mx} ${lineY} ${mx} ${lineY - sign * RADIUS} V${edge}`;
          mergePill = { x: (lastRight + mx - RADIUS) / 2, y: lineY, gw: node.mergeGw };
          right = mx;
        } else {
          endTag = { x: lastRight + 24, y: lineY };
          linePaths.push(`M${lastRight} ${lineY} H${lastRight + 24}`);
          right = lastRight + 24 + 210;
        }
        bounds = { x: it.x0 - 60, y: lineY - CARD_H / 2 - LABEL_H, w: right - it.x0 + 60, h: CARD_H + LABEL_H };
      }
      const label: Rect = { x: it.x0, y: lineY - CARD_H / 2 - 42, w: 0, h: 34 };
      const bl: BranchLayout = {
        node,
        branch: node.branch,
        depth: node.depth,
        expanded: it.exp,
        side: it.side,
        lineY,
        x0: it.x0,
        delta: node.deltaParent,
        deltaSeason: node.deltaSeason,
        total: node.route.total,
        forkPath,
        ghost,
        cards,
        bubbles,
        linePaths,
        mergePath,
        mergePill,
        endTag,
        label,
        bounds,
      };
      laid.set(node.id, bl);
      out.push(bl);
    });

  const result: Rect = { x: resultX, y: -130, w: CARD_W, h: 260 };
  const listH = Math.max(120, roots.length * 40 + 78);
  const list: Rect = { x: resultX + CARD_W + 56, y: -listH / 2, w: 310, h: listH };

  let minY = -CARD_H / 2;
  let maxY = CARD_H / 2;
  for (const l of out) {
    minY = Math.min(minY, l.bounds.y, l.ghost.y);
    maxY = Math.max(maxY, l.bounds.y + l.bounds.h, l.ghost.y + l.ghost.h);
  }
  minY = Math.min(minY, list.y);
  maxY = Math.max(maxY, list.y + list.h);
  const bounds: Rect = { x: startX - 40, y: minY - 40, w: list.x + list.w + 40 - (startX - 40), h: maxY - minY + 80 };

  return { trunkCards, trunkBubbles, trunkPath, arrows, branches: out, result, list, bounds, startX };
}
