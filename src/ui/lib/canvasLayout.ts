// Geometry of the story canvas. Everything is in "world" pixels; the trunk runs along y = 0.
//
//   [GW1 card] --GW2 bubble--> [GW2 card] --> ...  --> [Result card]   [branch endings list]
//
// The trunk (the Actual Route) is large; its columns are the Actual Route's Segments. Every Follow-the-slot
// branch hangs above (it would have scored more) or below (it would have scored less) the column where it
// forks, as a compact ghost card; expanded, it becomes its own row of smaller pitch cards in the same columns,
// and can fork again.
//
// Rules the layout guarantees (checked by canvasLayout.test.ts):
//  - each fork has its own vertical line, starting at a junction dot on its parent's connector bubble;
//  - a fork line never passes through another row, ghost card or fork line;
//  - a fork sits further from the trunk than the row it forks from, so a child is never between its parent
//    and the trunk.
// Lanes are filled depth-first, latest fork first, so a later fork is always nearer than an earlier one.

import type { GameweekId } from "../../engine/types";
import type { TreeData } from "../model";
import type { ForkNode } from "./forks";
import { hasKnockOns } from "./knockons";
import { segmentsOf } from "./segments";
import type { Segment } from "./segments";
import { BUBBLE_W, bubbleHeight, storyItems } from "./story";
import type { StoryItem } from "./story";
import type { Branch } from "./routes";
import { ACTUAL_ID } from "./routes";

/** A pitch card is drawn at this size and scaled: big for the trunk, smaller for branches. */
export const BASE_W = 336;
export const BASE_H = 520;
export const TRUNK_SCALE = 1.2;
export const BRANCH_SCALE = 0.9;
export const TRUNK_W = Math.round(BASE_W * TRUNK_SCALE);
export const TRUNK_H = Math.round(BASE_H * TRUNK_SCALE);
export const BR_W = Math.round(BASE_W * BRANCH_SCALE);
export const BR_H = Math.round(BASE_H * BRANCH_SCALE);
/** Distance between the trunk's cards (room for the connector bubble and the fork lines). */
export const GAP = 340;
export const GHOST_W = 300;
export const LANE_GAP = 64;
const RADIUS = 20;
const V_STEP = 34;
const NOTE_H = 24;
/** Room reserved for an expanded row's label strip. */
export const LABEL_W = 860;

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
  scale: number;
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
  parentId: string | null;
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
  /** The vertical part of the fork line, and the junction dot where it leaves its parent. */
  fork: { x: number; y0: number; y1: number };
  /** Delta of the parent branch (null when the parent is the trunk), to colour the junction. */
  parentDelta: number | null;
  ghost: Rect;
  ghostH: number;
  labelH: number;
  cards: CardPos[];
  bubbles: Bubble[];
  linePaths: string[];
  mergePath: string | null;
  mergePill: { x: number; y: number; gw: GameweekId } | null;
  /** Row that never gets back to its parent, or does so without a line: where it ends. */
  endTag: { x: number; y: number; rejoinGw: GameweekId | null } | null;
  label: Rect;
  /** Everything the branch occupies, for panning to it. */
  bounds: Rect;
}

export interface OverlapNote {
  key: string;
  x: number;
  y: number;
  count: number;
}

export interface CanvasLayout {
  columns: { x: number; seg: Segment }[];
  trunkCards: CardPos[];
  trunkBubbles: Bubble[];
  trunkPath: string;
  arrows: { x: number; y: number }[];
  branches: BranchLayout[];
  notes: OverlapNote[];
  result: Rect;
  list: Rect;
  bounds: Rect;
  /** Where the trunk starts (left of the root card). */
  startX: number;
}

const colX = (i: number) => i * (TRUNK_W + GAP);

export function ghostHeight(n: ForkNode): number {
  let h = 124;
  if (n.from) h += 18;
  if (n.blocked.atFork.length > 0) h += 22 + Math.min(n.blocked.atFork.length, 3) * 17;
  if (n.blocked.later.length > 0) h += 18;
  if (n.plan) h += 40 + (1 + (n.plan.notMade > 0 ? 1 : 0) + (n.plan.skipped.length > 0 ? 1 : 0)) * 30;
  return h;
}
export const labelHeight = (n: ForkNode): number => (hasKnockOns(n.blocked) ? 92 : 64) + (n.plan ? 64 : 0);

interface Item {
  node: ForkNode;
  parent: Item | null;
  exp: boolean;
  side: "up" | "down";
  col: number;
  x0: number;
  x1: number;
  v: number;
  segs: Segment[];
  mergeCol: number | null;
  lane: number;
  gh: number;
  lh: number;
}

interface Lane {
  spans: [number, number][];
  maxGh: number;
  maxLh: number;
  exp: boolean;
}
interface Vert {
  x: number;
  lo: number;
  hi: number;
}

export function buildCanvas(
  data: TreeData,
  roots: ForkNode[],
  expanded: ReadonlySet<string>,
  childrenOf: (node: ForkNode) => ForkNode[],
): CanvasLayout {
  const segs = segmentsOf(data.actual);
  const columns = segs.map((seg, i) => ({ seg, x: colX(i) }));
  const colIndexOf = (gw: GameweekId): number => {
    let idx = 0;
    columns.forEach((c, i) => {
      if (c.seg.from <= gw) idx = i;
    });
    return idx;
  };

  const trunkCards: CardPos[] = columns.map((c) => ({
    key: `t${c.seg.from}`,
    seg: c.seg,
    x: c.x,
    y: -TRUNK_H / 2,
    scale: TRUNK_SCALE,
    routeId: ACTUAL_ID,
  }));
  // a connector bubble only where something happened (a decision, or the GW after a Free Hit)
  const trunkBubbles: Bubble[] = [];
  columns.slice(1).forEach((c, i) => {
    const items = storyItems(c.seg.gws[0], columns[i].seg.gws.at(-1), data);
    if (items.length > 0) trunkBubbles.push({ key: `tb${c.seg.from}`, cx: c.x - GAP / 2, cy: 0, w: BUBBLE_W, h: bubbleHeight(items), gw: c.seg.from, items });
  });

  const n = columns.length;
  const resultX = colX(n);

  // ---- the visible tree of branches: roots, plus the forks of every expanded node ----
  const byFork = (a: ForkNode, b: ForkNode) => {
    const ax = columns[colIndexOf(a.startGw)].x;
    const bx = columns[colIndexOf(b.startGw)].x;
    return bx - ax || Math.abs(a.deltaParent) - Math.abs(b.deltaParent);
  };
  const items: Item[] = [];
  const itemOf = new Map<string, Item>();
  const visit = (node: ForkNode, parent: Item | null) => {
    const exp = expanded.has(node.id);
    const col = colIndexOf(node.startGw);
    const x0 = columns[col].x;
    const last = node.mergeGw ? node.mergeGw - 1 : data.latestGw;
    const bs = exp ? segmentsOf(node.route, node.startGw, last) : [];
    const mergeCol = node.mergeGw ? colIndexOf(node.mergeGw) : null;
    let x1 = x0 + GHOST_W;
    // (a row also has to leave room for its label strip, which is wide)
    if (exp) x1 = Math.max(colX(colIndexOf(bs.at(-1)!.from)) + BR_W + 24 + 220, x0 + LABEL_W);
    const side: Item["side"] = parent ? parent.side : node.deltaSeason > 0 ? "up" : "down";
    const item: Item = { node, parent, exp, side, col, x0, x1, v: 0, segs: bs, mergeCol, lane: 0, gh: ghostHeight(node), lh: labelHeight(node) };
    items.push(item);
    itemOf.set(node.id, item);
    if (exp) [...childrenOf(node)].sort(byFork).forEach((c) => visit(c, item));
  };
  [...roots].sort(byFork).forEach((r) => visit(r, null));

  // ---- lanes: depth first, latest fork first; each fork gets a lane no row or fork line crosses ----
  const lanes: Record<"up" | "down", Lane[]> = { up: [], down: [] };
  const verts: Record<"up" | "down", Vert[]> = { up: [], down: [] };
  const counters = new Map<string, number>();
  let minV = -70 + 14;
  for (const it of items) {
    const key = `${it.parent?.node.id ?? "T"}|${it.col}`;
    const k = counters.get(key) ?? 0;
    counters.set(key, k + 1);
    const stub = !it.parent && it.col === 0;
    const base = stub ? it.x0 - 56 : it.x0 - GAP / 2 + 88;
    it.v = base - V_STEP * k;
    if (stub) minV = Math.min(minV, it.v);

    const ls = lanes[it.side];
    const vs = verts[it.side];
    const lo = it.parent ? it.parent.lane : -1;
    const a = it.v - 18;
    const b = it.x1 + 24;
    const existing = ls.length;
    let j = lo + 1;
    for (;; j++) {
      while (ls.length <= j) ls.push({ spans: [], maxGh: 0, maxLh: 0, exp: false });
      let ok = !ls[j].spans.some(([s, e]) => a < e && b > s);
      for (let m = lo + 1; ok && m < j; m++) if (ls[m].spans.some(([s, e]) => it.v >= s - 12 && it.v <= e + 12)) ok = false;
      if (ok) ok = !vs.some((w) => Math.abs(w.x - it.v) < 16 && w.lo < j && w.hi > lo);
      if (ok) ok = !vs.some((w) => w.lo < j && w.hi > j && w.x >= a && w.x <= b);
      if (ok || j > existing) break; // (if nothing is clean, take the outermost lane rather than loop)
    }
    ls[j].spans.push([a, b]);
    ls[j].exp ||= it.exp;
    ls[j].maxGh = Math.max(ls[j].maxGh, it.gh);
    ls[j].maxLh = Math.max(ls[j].maxLh, it.lh);
    vs.push({ x: it.v, lo, hi: j });
    it.lane = j;
  }

  // The label strip of an expanded row sits on the side facing the trunk, so a fork leaving the row outward
  // (away from the trunk) never has to pass through it.
  const laneBox = (side: "up" | "down", j: number): { top: number; h: number; lineY: number } => {
    let edge = (TRUNK_H / 2 + LANE_GAP) * (side === "up" ? -1 : 1);
    for (let k = 0; ; k++) {
      const l = lanes[side][k];
      const above = l.exp ? (side === "down" ? l.maxLh : 0) + BR_H / 2 : 0;
      const offset = Math.max(above, l.maxGh / 2);
      const below = Math.max(l.exp ? BR_H / 2 + (side === "up" ? l.maxLh : 0) : 0, l.maxGh / 2);
      const h = offset + below;
      const top = side === "up" ? edge - h : edge;
      if (k === j) return { top, h, lineY: top + offset };
      edge = side === "up" ? top - LANE_GAP : top + h + LANE_GAP;
    }
  };

  // ---- geometry, parents before children (items are already in that order) ----
  const laid = new Map<string, BranchLayout>();
  const out: BranchLayout[] = [];
  const mergeCounters = new Map<string, number>();
  for (const it of items) {
    const node = it.node;
    const box = laneBox(it.side, it.lane);
    const lineY = box.lineY;
    const sign = it.side === "up" ? -1 : 1;
    const parentL = it.parent ? laid.get(it.parent.node.id)! : null;
    const parentY = parentL ? parentL.lineY : 0;
    const parentBubbles = parentL ? parentL.bubbles : trunkBubbles;
    const stub = !parentL && it.col === 0;
    const bubbleAt = (cx: number) => parentBubbles.find((bb) => Math.abs(bb.cx - cx) < 1);
    const y0 = stub ? 0 : parentY + sign * ((bubbleAt(it.x0 - GAP / 2)?.h ?? 0) / 2);
    const forkPath = `M${it.v} ${y0} V${lineY - sign * RADIUS} Q${it.v} ${lineY} ${it.v + RADIUS} ${lineY} H${it.x0}`;
    const ghost: Rect = { x: it.x0, y: lineY - it.gh / 2, w: GHOST_W, h: it.gh };

    const cards: CardPos[] = [];
    const bubbles: Bubble[] = [];
    const linePaths: string[] = [];
    let mergePath: string | null = null;
    let mergePill: BranchLayout["mergePill"] = null;
    let endTag: BranchLayout["endTag"] = null;
    let bounds: Rect = { ...ghost };

    if (it.exp) {
      it.segs.forEach((s, j) => {
        const x = colX(colIndexOf(s.from));
        cards.push({ key: `${node.id}@${s.from}`, seg: s, x, y: lineY - BR_H / 2, scale: BRANCH_SCALE, routeId: node.id, branchId: node.id });
        if (j > 0) {
          const prevSeg = it.segs[j - 1];
          const px = colX(colIndexOf(prevSeg.from));
          const its = storyItems(s.gws[0], prevSeg.gws.at(-1), data);
          if (its.length > 0) bubbles.push({ key: `${node.id}:b${s.from}`, cx: x - GAP / 2, cy: lineY, w: BUBBLE_W, h: bubbleHeight(its), gw: s.from, items: its });
          linePaths.push(`M${px + BR_W} ${lineY} H${x}`);
        }
      });
      const lastRight = cards.at(-1)!.x + BR_W;
      // A row that gets back to its parent draws the line only when it sits right next to it (nothing to cross).
      let joined = false;
      if (it.mergeCol !== null && node.mergeGw && it.lane === (it.parent ? it.parent.lane : -1) + 1) {
        const mk = `${node.parentId ?? "T"}|${it.mergeCol}`;
        const m = mergeCounters.get(mk) ?? 0;
        mergeCounters.set(mk, m + 1);
        const mx = colX(it.mergeCol) - GAP / 2 - 96 - 30 * m;
        const pb = bubbleAt(colX(it.mergeCol) - GAP / 2);
        if (pb && mx - RADIUS > lastRight + 8) {
          const edge = parentY + sign * (pb.h / 2);
          mergePath = `M${lastRight} ${lineY} H${mx - RADIUS} Q${mx} ${lineY} ${mx} ${lineY - sign * RADIUS} V${edge}`;
          mergePill = { x: (lastRight + mx - RADIUS) / 2, y: lineY, gw: node.mergeGw };
          joined = true;
        }
      }
      if (!joined) {
        endTag = { x: lastRight + 24, y: lineY, rejoinGw: node.mergeGw };
        linePaths.push(`M${lastRight} ${lineY} H${lastRight + 24}`);
      }
      const right = it.x1;
      bounds = { x: it.x0 - 60, y: it.side === "up" ? lineY - BR_H / 2 : lineY - BR_H / 2 - it.lh, w: right - it.x0 + 60, h: BR_H + it.lh };
    }
    const label: Rect = { x: it.x0, y: it.side === "up" ? lineY + BR_H / 2 + 8 : lineY - BR_H / 2 - it.lh + 8, w: 0, h: it.lh - 16 };
    const bl: BranchLayout = {
      node,
      branch: node.branch,
      depth: node.depth,
      parentId: node.parentId,
      expanded: it.exp,
      side: it.side,
      lineY,
      x0: it.x0,
      delta: node.deltaParent,
      deltaSeason: node.deltaSeason,
      total: node.route.total,
      forkPath,
      fork: { x: it.v, y0, y1: lineY },
      parentDelta: it.parent ? it.parent.node.deltaParent : null,
      ghost,
      ghostH: it.gh,
      labelH: it.lh,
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
  }

  // ---- "these overlap" note where a Decision Point has 2+ branches ----
  const notes: OverlapNote[] = [];
  const groups = new Map<string, Item[]>();
  for (const it of items) {
    const key = `${it.parent?.node.id ?? "T"}|${it.col}`;
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  for (const [key, g] of groups) {
    if (g.length < 2) continue;
    const up = g.filter((i) => i.side === "up");
    const down = g.filter((i) => i.side === "down");
    const side = up.length > down.length ? up : down;
    const inner = side.reduce((a, b) => (b.lane < a.lane ? b : a));
    const box = laneBox(inner.side, inner.lane);
    const y = inner.side === "up" ? box.top + box.h + 10 : box.top - 10 - NOTE_H;
    notes.push({ key, x: inner.x0, y, count: g.length });
  }

  const startX = Math.min(-70, minV - 20);
  const arrows = columns.slice(1).map((c) => ({ x: c.x - 4, y: 0 }));
  arrows.push({ x: resultX - 4, y: 0 });
  const trunkPath = `M${startX} 0 H${resultX}`;

  const result: Rect = { x: resultX, y: -140, w: TRUNK_W, h: 280 };
  const listH = Math.max(120, roots.length * 40 + 78);
  const list: Rect = { x: resultX + TRUNK_W + 56, y: -listH / 2, w: 330, h: listH };

  let minY = -TRUNK_H / 2;
  let maxY = TRUNK_H / 2;
  for (const l of out) {
    minY = Math.min(minY, l.bounds.y, l.ghost.y);
    maxY = Math.max(maxY, l.bounds.y + l.bounds.h, l.ghost.y + l.ghost.h);
  }
  minY = Math.min(minY, list.y);
  maxY = Math.max(maxY, list.y + list.h);
  const bounds: Rect = { x: startX - 40, y: minY - 60, w: list.x + list.w + 40 - (startX - 40), h: maxY - minY + 120 };

  return { columns, trunkCards, trunkBubbles, trunkPath, arrows, branches: out, notes, result, list, bounds, startX };
}

/** The card (column) of a gameweek: one card per GW, so GW6 is the GW6 card. */
export function columnIndexForGw(segs: Segment[], gw: GameweekId): number {
  const i = segs.findIndex((s) => gw >= s.from && gw <= s.to);
  return i >= 0 ? i : gw < (segs[0]?.from ?? 1) ? 0 : Math.max(0, segs.length - 1);
}

/**
 * What to frame when jumping to a GW: the GW's trunk card, centred, with its connector bubble and every branch ghost
 * card forking there.
 */
export function focusRectFor(layout: CanvasLayout, index: number): Rect {
  const col = layout.columns[index];
  // the same room on both sides of the card (the connector bubble and the fork lines on its left), so the card is centred
  const room = GAP + 20;
  const left = index > 0 ? col.x - room : layout.startX - 20;
  let right = index > 0 ? col.x + TRUNK_W + room : col.x + TRUNK_W + 70;
  // the last gameweek also shows where the season ended, in full
  if (index === layout.columns.length - 1) right = Math.max(right, layout.result.x + layout.result.w + 48);
  let top = -TRUNK_H / 2;
  let bottom = TRUNK_H / 2;
  for (const b of layout.branches) {
    if (b.x0 !== col.x) continue;
    const r = b.expanded ? b.bounds : b.ghost;
    top = Math.min(top, r.y);
    bottom = Math.max(bottom, r.y + r.h);
  }
  for (const n of layout.notes) if (n.x === col.x) {
    top = Math.min(top, n.y);
    bottom = Math.max(bottom, n.y + NOTE_H);
  }
  return { x: left, y: top - 24, w: right - left, h: bottom - top + 48 };
}
