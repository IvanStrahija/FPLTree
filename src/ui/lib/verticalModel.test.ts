/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTree, listDecisions } from "../../engine";
import { buildSnapshot } from "../../snapshot";
import type { RawFplBundle } from "../../snapshot";
import { toTreeData } from "../model";
import type { TreeData } from "../model";
import { childForks, rootNodes } from "./forks";
import type { ForkNode } from "./forks";
import { buildBranches } from "./routes";
import { MAX_INLINE_LEVEL, SWIPE_FROM, buildRouteView, buildVertical, collectBranches, groupFlags, indentFor, trunkCardForGw, trunkCardId } from "./verticalModel";
import type { VBlock, VBranch, VGroup } from "./verticalModel";

const bundle = JSON.parse(readFileSync(new URL("../../../public/demo/manager-a.bundle.json", import.meta.url), "utf8")) as RawFplBundle;
const snapshot = buildSnapshot(bundle);
const data: TreeData = toTreeData(snapshot, buildTree(snapshot), listDecisions(snapshot), true);
const roots = rootNodes(data, buildBranches(data));
const childrenOf = (n: ForkNode) => childForks(data, n);
const find = (nodes: ForkNode[], text: string): ForkNode => {
  const n = nodes.find((x) => x.label.includes(text));
  if (!n) throw new Error(`no "${text}"`);
  return n;
};
const groups = (blocks: VBlock[]): VGroup[] => blocks.filter((b): b is VGroup => b.type === "group");

describe("vertical trunk", () => {
  const m = buildVertical(data, roots, new Set(), childrenOf);

  it("reads GW1 card first, then (bubble, branches, card) at every Decision Point", () => {
    expect(m.blocks[0]).toMatchObject({ type: "card", level: 0 });
    expect((m.blocks[0] as { seg: { from: number } }).seg.from).toBe(1);
    const cards = m.blocks.filter((b) => b.type === "card");
    expect(cards).toHaveLength(m.segments.length);
    // every later card is preceded by its connector bubble, and any branches sit between the two
    m.blocks.forEach((b, i) => {
      if (b.type !== "card" || i === 0) return;
      const before = m.blocks[i - 1];
      const bubble = before.type === "group" ? m.blocks[i - 2] : before;
      expect(bubble.type).toBe("bubble");
    });
  });

  it("every first-level branch is listed once, at the Decision Point it forks from", () => {
    const listed = groups(m.blocks).flatMap((g) => g.items.map((i) => i.node.id));
    expect(listed.sort()).toEqual(roots.map((r) => r.id).sort());
    for (const g of groups(m.blocks)) for (const i of g.items) expect(i.node.startGw).toBeGreaterThanOrEqual(g.gw);
    for (const g of groups(m.blocks)) {
      expect(g.level).toBe(1);
      expect(g.items.every((i) => i.level === 1 && !i.expanded && i.body === null)).toBe(true);
    }
  });

  it("a Decision Point with 2+ branches carries the overlap note", () => {
    const gw4 = groups(m.blocks).find((g) => g.gw === 4)!;
    expect(gw4.items.length).toBeGreaterThanOrEqual(2);
    expect(gw4.note).toBe(true);
    expect(groupFlags(1)).toEqual({ note: false, swipe: false });
  });

  it("only many branches become a swipeable row", () => {
    expect(groupFlags(SWIPE_FROM)).toMatchObject({ swipe: false });
    expect(groupFlags(SWIPE_FROM + 1)).toMatchObject({ swipe: true });
  });
});

describe("GW to card", () => {
  const m = buildVertical(data, roots, new Set(), childrenOf);
  it("GW6 is on the GW4-GW8 card, and every GW finds the card that covers it", () => {
    const c = trunkCardForGw(m, 6);
    expect([c.seg.from, c.seg.to]).toEqual([4, 8]);
    expect(trunkCardId(c.seg)).toBe("vt-card-4");
    for (let gw = 1; gw <= data.latestGw; gw++) {
      const card = trunkCardForGw(m, gw);
      expect(gw >= card.seg.from && gw <= card.seg.to, `GW${gw}`).toBe(true);
    }
  });
});

describe("branch indentation", () => {
  const cl = find(roots, "kept Calvert-Lewin");
  const kayode = find(childrenOf(cl), "kept Kayode");

  it("an expanded branch opens inline as a thread at level 1, its forks at level 2", () => {
    const m = buildVertical(data, roots, new Set([cl.id]), childrenOf);
    const item = collectBranches(m.blocks).find((b) => b.node.id === cl.id)!;
    expect(item).toMatchObject({ level: 1, expanded: true, inline: true });
    expect(item.body!.blocks.some((b) => b.type === "card")).toBe(true);
    const sub = groups(item.body!.blocks);
    expect(sub.length).toBeGreaterThan(0);
    for (const g of sub) {
      expect(g.level).toBe(2);
      expect(g.parentId).toBe(cl.id);
      expect(g.items.every((i) => i.level === 2 && i.inline)).toBe(true);
    }
    // the fork sits at the connector where it leaves the branch, before the card that follows it
    const kids = sub.flatMap((g) => g.items.map((i) => i.node.id));
    expect(kids).toContain(kayode.id);
    expect(item.body!.end).toMatchObject({ kind: expect.stringMatching(/rejoin|end/) });
  });

  it("a fork of a fork (level 2) opens inline, but its own forks (level 3) never do", () => {
    const m = buildVertical(data, roots, new Set([cl.id, kayode.id]), childrenOf);
    const all = collectBranches(m.blocks);
    const l2 = all.find((b) => b.node.id === kayode.id)!;
    expect(l2).toMatchObject({ level: 2, expanded: true, inline: true });
    const l3 = collectBranches(l2.body!.blocks).filter((b) => b.level === 3);
    expect(l3.length).toBeGreaterThan(0);
    expect(MAX_INLINE_LEVEL).toBe(2);
    expect(l3.every((b) => !b.inline && !b.expanded && b.body === null)).toBe(true);
    // ... even if it is in the expanded set: that is what the route view is for
    const deep = l3[0].node;
    const m2 = buildVertical(data, roots, new Set([cl.id, kayode.id, deep.id]), childrenOf);
    const again = collectBranches(m2.blocks).find((b) => b.node.id === deep.id)!;
    expect(again).toMatchObject({ level: 3, inline: false, expanded: false });
  });

  it("a route view starts over: the route is level 0 and its forks are level 1 and 2 again", () => {
    const m = buildVertical(data, roots, new Set([cl.id, kayode.id]), childrenOf);
    const l2 = collectBranches(m.blocks).find((b) => b.node.id === kayode.id)!;
    const deep = collectBranches(l2.body!.blocks).find((b) => b.level === 3)!.node;
    const view = buildRouteView(data, deep, new Set([deep.id]), childrenOf);
    expect(view.blocks.filter((b) => b.type === "card").every((b) => b.type === "card" && b.level === 0)).toBe(true);
    const gs = groups(view.blocks);
    for (const g of gs) expect(g.level).toBe(1);
    const first: VBranch | undefined = gs[0]?.items[0];
    if (first) expect(first.inline).toBe(true);
  });

  it("indent grows by the same step per level, and the trunk has none", () => {
    expect(indentFor(0)).toBe(0);
    expect(indentFor(-1)).toBe(0);
    expect(indentFor(2) - indentFor(1)).toBe(indentFor(3) - indentFor(2));
    expect(indentFor(1)).toBeGreaterThan(0);
  });
});
