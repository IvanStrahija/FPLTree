/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTree, listDecisions } from "../../engine";
import { buildSnapshot } from "../../snapshot";
import type { RawFplBundle } from "../../snapshot";
import { toTreeData } from "../model";
import type { TreeData } from "../model";
import { BR_H, BR_W, GAP, LABEL_W, TRUNK_W, buildCanvas, columnIndexForGw, focusRectFor } from "./canvasLayout";
import type { BranchLayout, CanvasLayout, Rect } from "./canvasLayout";
import { childForks, rootNodes } from "./forks";
import type { ForkNode } from "./forks";
import { buildBranches } from "./routes";
import { fitMinimap, viewportInMinimap } from "./minimap";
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
  it("one card per gameweek: GW6 is the GW6 card, and no card spans several GWs", () => {
    expect(segs).toHaveLength(data.latestGw);
    expect(segs.every((s) => s.from === s.to && s.gws.length === 1)).toBe(true);
    expect(segs[columnIndexForGw(segs, 6)].from).toBe(6);
    for (let gw = 1; gw <= data.latestGw; gw++) expect(segs[columnIndexForGw(segs, gw)].from, `GW${gw}`).toBe(gw);
    const l = buildCanvas(data, roots, new Set(), childrenOf);
    expect(l.trunkCards.map((c) => c.seg.from)).toEqual(segs.map((s) => s.from));
    // every card carries its own captain and vice-captain, and the running total after that GW
    for (const c of l.trunkCards) {
      const g = c.seg.gws[0];
      expect(g.captain, `GW${c.seg.from} captain`).not.toBeNull();
      expect(g.viceCaptain, `GW${c.seg.from} vice`).not.toBeNull();
    }
    expect(segs[7].gws[0].cumulativePoints).toBe(segs.slice(0, 8).reduce((n, s) => n + s.gws[0].netPoints, 0));
  });

  it("connectors only where something happened: decisions, and the GW after a Free Hit", () => {
    const l = buildCanvas(data, roots, new Set(), childrenOf);
    const withBubble = new Set(l.trunkBubbles.map((b) => b.gw));
    for (const b of l.trunkBubbles) {
      expect(b.items.length).toBeGreaterThan(0);
      expect(b.items.some((i) => i.kind === "note" && i.text === "No changes")).toBe(false);
      expect(b.items.some((i) => i.kind === "note" && i.text === "Back to your usual squad")).toBe(false);
    }
    // GW2 follows the GW1 Bench Boost with nothing else going on: no connector
    expect(data.actual.gameweeks[0].chip).toBe("bboost");
    expect(withBubble.has(2)).toBe(false);
    // every GW with a decision has one
    for (const g of data.actual.gameweeks.slice(1)) {
      const decided = g.chip !== null || g.transfersApplied.length > 0 || g.hitPoints > 0;
      if (decided) expect(withBubble.has(g.gameweek), `GW${g.gameweek}`).toBe(true);
    }
    // the GW after a Free Hit says so
    const fh = data.actual.gameweeks.find((g) => g.chip === "freehit");
    const after = fh ? data.actual.gameweeks.find((g) => g.gameweek === fh.gameweek + 1) : undefined;
    if (after && after.transfersApplied.length === 0 && !after.chip) {
      const note = l.trunkBubbles.find((b) => b.gw === after.gameweek)!.items[0];
      expect(note).toEqual({ kind: "note", text: "Free Hit over: back to your usual squad" });
    }
  });

  it("the focus frame holds the card, the previous card's edge and every ghost forking there", () => {
    const l = buildCanvas(data, roots, new Set(), childrenOf);
    const idx = columnIndexForGw(segs, 4);
    expect(idx).toBe(3);
    const rect = focusRectFor(l, idx);
    const col = l.columns[idx];
    expect(rect.x).toBeLessThan(col.x - GAP); // reaches back past the connector bubble, into the previous card
    expect(rect.x + rect.w).toBeGreaterThan(col.x);
    // the GW card is in the middle of the frame
    expect(rect.x + rect.w / 2).toBeCloseTo(col.x + TRUNK_W / 2, 0);
    for (const b of l.branches.filter((x) => x.x0 === col.x)) {
      expect(rect.y).toBeLessThanOrEqual(b.ghost.y);
      expect(rect.y + rect.h).toBeGreaterThanOrEqual(b.ghost.y + b.ghost.h);
    }
  });
});

describe("minimap with a card per gameweek", () => {
  it("every GW card sits inside the canvas bounds, so inside the minimap", () => {
    const l = buildCanvas(data, roots, new Set(), childrenOf);
    expect(l.columns).toHaveLength(data.latestGw);
    const fit = fitMinimap(l.bounds, { w: 220, h: 120 });
    for (const c of l.trunkCards) {
      const x = c.x * fit.k + fit.ox;
      expect(x, `GW${c.seg.from}`).toBeGreaterThanOrEqual(0);
      expect(x + TRUNK_W * fit.k).toBeLessThanOrEqual(220);
    }
    // the first screenful is a small slice of the whole season
    const r = viewportInMinimap({ x: 0, y: 0, k: 1 }, { w: 1440, h: 900 }, fit);
    expect(r.w).toBeLessThan(220 / 3);
  });
});
