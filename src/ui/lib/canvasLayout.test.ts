/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTree, listDecisions } from "../../engine";
import { buildSnapshot } from "../../snapshot";
import type { RawFplBundle } from "../../snapshot";
import { toTreeData } from "../model";
import type { TreeData } from "../model";
import { BR_H, BR_W, GAP, LABEL_W, buildCanvas, columnIndexForGw, focusRectFor } from "./canvasLayout";
import type { BranchLayout, CanvasLayout, Rect } from "./canvasLayout";
import { childForks, rootNodes } from "./forks";
import type { ForkNode } from "./forks";
import { buildBranches } from "./routes";
import { segmentsOf } from "./segments";

const bundle = JSON.parse(readFileSync(new URL("../../../public/demo/manager-a.bundle.json", import.meta.url), "utf8")) as RawFplBundle;
const snapshot = buildSnapshot(bundle);
const data: TreeData = toTreeData(snapshot, buildTree(snapshot), listDecisions(snapshot), true);
const roots = rootNodes(data, buildBranches(data));
const childrenOf = (n: ForkNode) => childForks(data, n);

const find = (nodes: ForkNode[], text: string): ForkNode => {
  const n = nodes.find((x) => x.label.includes(text));
  if (!n) throw new Error(`no node "${text}" in: ${nodes.map((x) => x.label).join(" | ")}`);
  return n;
};

/** Everything a fork line must not run through: cards, ghosts, labels, bubbles, other forks, row connectors. */
function obstacles(l: CanvasLayout, skip: BranchLayout | null) {
  const rects: { r: Rect; what: string }[] = [];
  l.trunkCards.forEach((c) => rects.push({ what: `trunk card GW${c.seg.from}`, r: { x: c.x, y: c.y, w: BR_W * 1.3, h: BR_H * 1.3 } }));
  l.trunkBubbles.forEach((b) => rects.push({ what: `trunk bubble GW${b.gw}`, r: { x: b.cx - b.w / 2, y: b.cy - b.h / 2, w: b.w, h: b.h } }));
  const lines: { y: number; x1: number; x2: number; what: string }[] = [];
  const verts: { x: number; y0: number; y1: number; what: string }[] = [];
  for (const b of l.branches) {
    if (b !== skip) verts.push({ x: b.fork.x, y0: Math.min(b.fork.y0, b.fork.y1), y1: Math.max(b.fork.y0, b.fork.y1), what: `fork of ${b.node.label}` });
    if (b === skip) continue;
    if (!b.expanded) rects.push({ what: `ghost ${b.node.label}`, r: b.ghost });
    b.cards.forEach((c) => rects.push({ what: `card ${b.node.label} GW${c.seg.from}`, r: { x: c.x, y: c.y, w: BR_W, h: BR_H } }));
    b.bubbles.forEach((x) => rects.push({ what: `bubble ${b.node.label} GW${x.gw}`, r: { x: x.cx - x.w / 2, y: x.cy - x.h / 2, w: x.w, h: x.h } }));
    if (b.expanded) rects.push({ what: `label ${b.node.label}`, r: { x: b.label.x, y: b.label.y, w: LABEL_W, h: b.label.h } });
    for (const d of b.linePaths) {
      const m = /^M([\d.-]+) ([\d.-]+) H([\d.-]+)$/.exec(d);
      if (m) lines.push({ y: Number(m[2]), x1: Number(m[1]), x2: Number(m[3]), what: `row line of ${b.node.label}` });
    }
  }
  return { rects, lines, verts };
}

/** No fork line (its vertical and its elbow into the lane) touches anything that isn't its own row. */
function assertNoCrossings(l: CanvasLayout) {
  for (const b of l.branches) {
    const { rects, lines, verts } = obstacles(l, b);
    const x = b.fork.x;
    const ya = Math.min(b.fork.y0, b.fork.y1) + 3;
    const yb = Math.max(b.fork.y0, b.fork.y1) - 3;
    for (const o of rects) {
      const crossesV = o.r.x < x && x < o.r.x + o.r.w && o.r.y < yb && o.r.y + o.r.h > ya;
      const crossesElbow = o.r.y < b.lineY && b.lineY < o.r.y + o.r.h && o.r.x < b.x0 - 2 && o.r.x + o.r.w > x;
      expect(crossesV || crossesElbow, `${b.node.label}: fork line runs through ${o.what}`).toBe(false);
    }
    for (const w of verts) {
      const overlap = w.y0 < yb && w.y1 > ya;
      expect(Math.abs(w.x - x) < 12 && overlap, `${b.node.label}: fork line runs along ${w.what}`).toBe(false);
      // another fork's vertical must not cut this fork's elbow either
      const cutsElbow = w.x > x && w.x < b.x0 && w.y0 < b.lineY && w.y1 > b.lineY;
      expect(cutsElbow, `${b.node.label}: elbow is cut by ${w.what}`).toBe(false);
    }
    for (const ln of lines) {
      const cuts = ln.x1 <= x && ln.x2 >= x && ln.y > ya && ln.y < yb;
      expect(cuts, `${b.node.label}: fork line crosses ${ln.what}`).toBe(false);
    }
  }
}

function expand(...ids: string[]) {
  return new Set(ids);
}

describe("canvas layout", () => {
  it("a collapsed canvas has no crossings and every fork leaves from its own vertical", () => {
    const l = buildCanvas(data, roots, new Set(), childrenOf);
    assertNoCrossings(l);
    const xs = l.branches.map((b) => `${b.fork.x}|${b.parentId}|${b.side}`);
    expect(new Set(xs).size).toBe(xs.length);
  });

  it("several branches expanded at once, three levels deep: nothing crosses and children sit beyond their parent", () => {
    const cl = find(roots, "kept Calvert-Lewin");
    const kayode = find(childrenOf(cl), "kept Kayode");
    const lvl3 = childrenOf(kayode);
    expect(lvl3.length).toBeGreaterThan(0);
    const third = lvl3[0];
    const open = expand(
      cl.id,
      kayode.id,
      third.id,
      find(roots, "kept Tzolis").id,
      find(roots, "made none of the GW10 transfers").id,
      find(roots, "kept Kayode").id,
      find(roots, "Free Hit").id,
    );
    const l = buildCanvas(data, roots, open, childrenOf);
    const byId = new Map(l.branches.map((b) => [b.node.id, b]));
    expect(byId.get(third.id)?.depth).toBe(2);
    for (const b of l.branches) {
      if (!b.parentId) continue;
      const p = byId.get(b.parentId)!;
      expect(b.side).toBe(p.side);
      expect(Math.abs(b.lineY), `${b.node.label} is beyond ${p.node.label}`).toBeGreaterThan(Math.abs(p.lineY));
    }
    assertNoCrossings(l);
  });

  it("every nested fork of every expanded root can be placed without crossings", () => {
    const open = new Set<string>();
    for (const r of roots) {
      open.add(r.id);
      for (const c of childrenOf(r)) open.add(c.id);
    }
    assertNoCrossings(buildCanvas(data, roots, open, childrenOf));
  });

  it("a decision point with several branches gets one overlap note", () => {
    const l = buildCanvas(data, roots, new Set(), childrenOf);
    const gw4 = l.columns.find((c) => c.seg.from === 4)!;
    expect(l.notes.filter((n) => n.x === gw4.x)).toHaveLength(1);
    expect(l.notes.find((n) => n.x === gw4.x)!.count).toBeGreaterThanOrEqual(2);
  });
});

describe("GW to card", () => {
  const segs = segmentsOf(data.actual);
  it("GW6 maps to the GW4-GW8 card; every GW maps to the card that covers it", () => {
    const idx = columnIndexForGw(segs, 6);
    expect([segs[idx].from, segs[idx].to]).toEqual([4, 8]);
    for (let gw = 1; gw <= data.latestGw; gw++) {
      const s = segs[columnIndexForGw(segs, gw)];
      expect(gw >= s.from && gw <= s.to, `GW${gw}`).toBe(true);
    }
    expect(segs[columnIndexForGw(segs, 3)].from).toBe(3);
    expect(columnIndexForGw(segs, 4)).toBe(columnIndexForGw(segs, 8));
  });

  it("the focus frame holds the card, the previous card's edge and every ghost forking there", () => {
    const l = buildCanvas(data, roots, new Set(), childrenOf);
    const idx = columnIndexForGw(segs, 4);
    const rect = focusRectFor(l, idx);
    const col = l.columns[idx];
    expect(rect.x).toBeLessThan(col.x - GAP); // reaches back past the connector bubble, into the previous card
    expect(rect.x + rect.w).toBeGreaterThan(col.x);
    for (const b of l.branches.filter((x) => x.x0 === col.x)) {
      expect(rect.y).toBeLessThanOrEqual(b.ghost.y);
      expect(rect.y + rect.h).toBeGreaterThanOrEqual(b.ghost.y + b.ghost.h);
    }
  });
});
