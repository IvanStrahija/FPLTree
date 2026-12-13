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
import { arrowLabel, arrowSide, buildScreen, cardId, endId, resolveTrail, routeShortName, screenCards, splitBySide, targetForGw } from "./verticalModel";
import type { VFan } from "./verticalModel";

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
const fans = (blocks: ReturnType<typeof buildScreen>["blocks"]): VFan[] => blocks.filter((b): b is VFan => b.type === "fan");

describe("arrow sides", () => {
  it("minus points go left, plus points go right, and no difference goes right", () => {
    expect(arrowSide(-21)).toBe("left");
    expect(arrowSide(3)).toBe("right");
    expect(arrowSide(0)).toBe("right");
  });

  it("splits a fan into sides, biggest movers first", () => {
    const nodes = roots;
    const { left, right } = splitBySide(nodes);
    expect(left.every((n) => n.deltaParent < 0)).toBe(true);
    expect(right.every((n) => n.deltaParent >= 0)).toBe(true);
    expect(left.length + right.length).toBe(nodes.length);
    expect(left.map((n) => n.deltaParent)).toEqual([...left.map((n) => n.deltaParent)].sort((a, b) => a - b));
    expect(right.map((n) => n.deltaParent)).toEqual([...right.map((n) => n.deltaParent)].sort((a, b) => b - a));
  });
});

describe("your season screen", () => {
  const s = buildScreen(data, null, roots, childrenOf);

  it("reads GW1 card first, then a card per GW (with a connector and arrows only where something happened), and ends on the result", () => {
    expect(s.id).toBe("season");
    expect(s.blocks[0]).toMatchObject({ type: "card", routeId: "actual" });
    const bubbles = s.blocks.filter((b) => b.type === "bubble");
    expect(bubbles.length).toBeGreaterThan(0);
    expect(bubbles.length).toBeLessThan(screenCards(s).length - 1);
    expect(s.blocks.some((b) => b.type === "bubble" && b.gw === 2)).toBe(false);
    for (const b of bubbles) if (b.type === "bubble") expect(b.items.length).toBeGreaterThan(0);
    expect(screenCards(s)).toHaveLength(s.segments.length);
    expect(s.end).toEqual({ kind: "result" });
    expect([s.firstGw, s.lastGw]).toEqual([1, data.latestGw]);
  });

  it("every branch off the trunk is one arrow, at the Decision Point it leaves from", () => {
    const listed = fans(s.blocks).flatMap((f) => [...f.left, ...f.right].map((n) => n.id));
    expect(listed.sort()).toEqual(roots.map((r) => r.id).sort());
    for (const f of fans(s.blocks)) {
      expect(f.parentId).toBeNull();
      expect(f.left.every((n) => n.deltaParent < 0)).toBe(true);
      expect(f.right.every((n) => n.deltaParent >= 0)).toBe(true);
      expect(f.note).toBe(f.left.length + f.right.length >= 2);
    }
  });

  it("a Decision Point with several branches fans out on both sides (GW4: minus on the left)", () => {
    const gw4 = fans(s.blocks).find((f) => f.gw === 4)!;
    expect(gw4.left.length).toBeGreaterThanOrEqual(3);
    expect(gw4.note).toBe(true);
  });

  it("no branch content is part of the screen: only arrows (nothing is expanded)", () => {
    expect(s.blocks.every((b) => b.type === "card" || b.type === "bubble" || b.type === "fan")).toBe(true);
    // the cards are all your own: no route's card is rendered until its arrow is tapped
    expect(screenCards(s).every((c) => c.routeId === "actual")).toBe(true);
  });
});

describe("GW to card", () => {
  const s = buildScreen(data, null, roots, childrenOf);
  it("GW6 is the GW6 card, and every GW finds its own card", () => {
    const t = targetForGw(s, 6);
    if (t.kind !== "card") throw new Error("expected a card");
    expect([t.card.seg.from, t.card.seg.to]).toEqual([6, 6]);
    expect(cardId(s.id, t.card.seg)).toBe("vt-season-6");
    expect(screenCards(s)).toHaveLength(data.latestGw);
    for (let gw = 1; gw <= data.latestGw; gw++) {
      const r = targetForGw(s, gw);
      expect(r.kind, `GW${gw}`).toBe("card");
      if (r.kind === "card") expect(gw >= r.card.seg.from && gw <= r.card.seg.to).toBe(true);
    }
    expect(endId("season")).toBe("vt-season-end");
  });
});

describe("an opened route", () => {
  const cl = find(roots, "kept Calvert-Lewin");
  const screen = buildScreen(data, cl, roots, childrenOf);

  it("is its own column: its cards start where it forks, and it ends on its own end or by rejoining", () => {
    expect(screen.id).toBe(cl.id);
    expect(screen.firstGw).toBe(cl.startGw);
    expect(screenCards(screen).every((c) => c.routeId === cl.id)).toBe(true);
    expect(screen.end.kind === "rejoin" || screen.end.kind === "end").toBe(true);
  });

  it("shows its own later decisions as arrows, sided by what they do to THIS route", () => {
    const f = fans(screen.blocks);
    expect(f.length).toBeGreaterThan(0);
    const kayode = f.flatMap((x) => [...x.left, ...x.right]).find((n) => n.label.includes("kept Kayode"))!;
    expect(kayode).toBeDefined();
    expect(kayode.parentId).toBe(cl.id);
    for (const x of f) {
      expect(x.parentId).toBe(cl.id);
      expect(x.left.every((n) => n.deltaParent < 0)).toBe(true);
    }
    expect(f.flatMap((x) => x.left.concat(x.right)).map((n) => n.id).sort()).toEqual(childrenOf(cl).map((n) => n.id).sort());
  });

  it("GWs before the route forks are above it; GWs after it ends are below", () => {
    expect(targetForGw(screen, 2)).toEqual({ kind: "top" });
    const t = targetForGw(screen, cl.startGw + 1);
    expect(t.kind).toBe("card");
    if (screen.lastGw < data.latestGw) expect(targetForGw(screen, data.latestGw)).toEqual({ kind: "end" });
  });

  it("a fork of a fork opens as another column, and the trail resolves back from ids", () => {
    const kayode = childrenOf(cl).find((n) => n.label.includes("kept Kayode"))!;
    const deeper = buildScreen(data, kayode, roots, childrenOf);
    expect(deeper.id).toBe(kayode.id);
    expect(deeper.firstGw).toBe(kayode.startGw);
    const trail = resolveTrail([cl.id, kayode.id], roots, childrenOf)!;
    expect(trail.map((n) => n.id)).toEqual([cl.id, kayode.id]);
    expect(resolveTrail([cl.id, "nope"], roots, childrenOf)).toBeNull();
    expect(resolveTrail([], roots, childrenOf)).toEqual([]);
  });
});

describe("arrow and breadcrumb text", () => {
  it("shortens a question for a breadcrumb", () => {
    expect(routeShortName(find(roots, "kept Calvert-Lewin"))).toBe("kept Calvert-Lewin");
    expect(routeShortName({ ...roots[0], label: "If you'd also kept Kayode" })).toBe("kept Kayode");
    expect(routeShortName(find(roots, "hadn't played Bench Boost"))).toBe("no Bench Boost");
  });

  it("a merged group keeps only its first part, marked with how many it stands for", () => {
    const merged = roots.find((n) => n.aliases.length > 0)!;
    expect(merged.label).toContain(" = ");
    expect(arrowLabel(merged)).toBe(`${merged.label.split(" = ")[0]} (+${merged.aliases.length})`);
    expect(arrowLabel(find(roots, "kept Tzolis"))).toBe("If you'd kept Tzolis");
  });
});
