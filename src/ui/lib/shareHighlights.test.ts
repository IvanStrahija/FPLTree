/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTree, listDecisions } from "../../engine";
import { buildSnapshot } from "../../snapshot";
import type { RawFplBundle } from "../../snapshot";
import { toTreeData } from "../model";
import type { TreeData } from "../model";
import { rootNodes } from "./forks";
import type { ForkNode } from "./forks";
import { buildBranches, playerName } from "./routes";
import { bestCallHighlight, cardTeamName, pickBest, pickRegret, regretHighlight, shareModel, shareUrl } from "./shareHighlights";

const bundle = JSON.parse(readFileSync(new URL("../../../public/demo/manager-a.bundle.json", import.meta.url), "utf8")) as RawFplBundle;
const snapshot = buildSnapshot(bundle);
const data: TreeData = toTreeData(snapshot, buildTree(snapshot), listDecisions(snapshot), true);
const nodes = rootNodes(data, buildBranches(data));

const chipNode = (chip: string): ForkNode => nodes.find((n) => n.decision.kind === "chip" && n.decision.chip === chip)!;
const transfer = (outName: string): ForkNode =>
  nodes.find((n) => n.decision.kind === "transfer" && playerName(data, n.decision.transfer.playerOut) === outName)!;

// (Deltas move whenever the engine's rules do, so these tests derive their expectations from the data.)
const fmt = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : "0");
const merged = (): ForkNode => nodes.find((n) => n.decision.kind === "transfer" && n.aliases.some((a) => a.decision.id === "ts:4"))!;

describe("biggest regret", () => {
  it("is the branch that would have scored the most more, worded in the first person", () => {
    const n = pickRegret(nodes)!;
    expect(n.deltaSeason).toBe(Math.max(...nodes.map((x) => x.deltaSeason)));
    expect(n.deltaSeason).toBeGreaterThan(0);
    const h = regretHighlight(n, data);
    expect(n.decision.kind).toBe("transfer");
    expect(h.label).toBe(`If I'd kept ${n.decision.kind === "transfer" ? playerName(data, n.decision.transfer.playerOut) : ""}`);
    expect(h.value).toBe(fmt(n.deltaSeason));
    expect(h.line).toBe(`${h.label} \u00B7 ${h.value}`);
    expect(h.label.startsWith("If I'd kept ")).toBe(true);
  });

  it("words a chip as 'If I hadn't played ...'", () => {
    const h = regretHighlight({ ...chipNode("freehit"), deltaSeason: 7 }, data);
    expect(h.line).toBe("If I hadn't played Free Hit \u00B7 +7");
  });

  it("a merged 'kept X = none of the GW4 transfers' regret reads as the whole set", () => {
    const h = regretHighlight({ ...merged(), deltaSeason: 5 }, data);
    expect(h.line).toBe("If I'd made none of my GW4 transfers \u00B7 +5");
  });
});

describe("best call", () => {
  it("is the branch that would have scored the least, and says what it gained", () => {
    const n = pickBest(nodes)!;
    expect(n.deltaSeason).toBe(Math.min(...nodes.map((x) => x.deltaSeason)));
    expect(n.deltaSeason).toBeLessThan(0);
    const h = bestCallHighlight(n, data);
    expect(h.line).toContain(String(Math.abs(n.deltaSeason)));
  });

  it("the merged GW4 case reads as 'My GW4 transfers', not as one player", () => {
    const n = merged();
    expect(n).toBeDefined();
    expect(n.aliases.map((a) => a.decision.id)).toEqual(["ts:4"]); // "kept B.Fernandes = none of the GW4 transfers"
    const h = bestCallHighlight(n, data);
    const gained = Math.abs(n.deltaSeason);
    expect(h.label).toBe("My GW4 transfers");
    expect(h.value).toBe(`gained ${gained} pts vs not making them`);
    expect(h.line).toBe(`My GW4 transfers \u00B7 gained ${gained} pts vs not making them`);
    // ... and it is what the card shows when that group is the top branch
    const m = shareModel(data, [n, ...nodes.filter((x) => x.deltaSeason > 0)]);
    expect(m.best?.line).toBe(h.line);
  });

  it("words a single transfer as the move that paid off", () => {
    const n = transfer("Tzolis");
    expect(n.aliases).toEqual([]);
    const h = bestCallHighlight(n, data);
    expect(h.label).toMatch(/^Selling Tzolis for \S+/);
    expect(h.value).toBe(`gained ${Math.abs(n.deltaSeason)} pts`);
    expect(h.line).toBe(`${h.label} \u00B7 gained ${Math.abs(n.deltaSeason)} pts`);
  });

  it("words a chip as 'Playing ...' with the points it added", () => {
    const n = chipNode("bboost");
    expect(n.deltaSeason).toBeLessThan(0);
    expect(bestCallHighlight(n, data).line).toBe(`Playing Bench Boost \u00B7 gained ${Math.abs(n.deltaSeason)} pts`);
    expect(bestCallHighlight(chipNode("3xc"), data).label).toBe("Playing Triple Captain");
  });
});

describe("share model", () => {
  const m = shareModel(data, nodes);
  it("carries the season total, the two highlights and a small glyph", () => {
    expect(m.total).toBe(data.actual.total);
    expect(m.latestGw).toBe(data.latestGw);
    expect(m.regret?.delta).toBe(Math.max(...nodes.map((x) => x.deltaSeason)));
    expect(m.best?.delta).toBe(Math.min(...nodes.map((x) => x.deltaSeason)));
    expect(m.glyph.length).toBeGreaterThan(0);
    expect(m.glyph.length).toBeLessThanOrEqual(7);
    expect(m.glyph.filter((g) => g.highlight === "regret")).toHaveLength(1);
    expect(m.glyph.filter((g) => g.highlight === "best")).toHaveLength(1);
    for (const g of m.glyph) expect(g.at >= 0 && g.at <= 1).toBe(true);
    expect(m.empty).toBe(false);
  });

  it("an empty tree has the total and no highlights", () => {
    const e = shareModel(data, []);
    expect(e).toMatchObject({ empty: true, regret: null, best: null, glyph: [], total: data.actual.total });
  });

  it("no regret when nothing would have scored more, no best call when nothing would have scored less", () => {
    expect(pickRegret(nodes.filter((n) => n.deltaSeason < 0))).toBeNull();
    expect(pickBest(nodes.filter((n) => n.deltaSeason > 0))).toBeNull();
  });
});

describe("card name and link", () => {
  it("shows 'Demo team' for the demo, the team name otherwise, and 'My season' when hidden", () => {
    expect(cardTeamName(data, false)).toBe("Demo team");
    expect(cardTeamName(data, true)).toBe("My season");
    const real = { ...data, isDemo: false };
    expect(cardTeamName(real, false)).toBe(data.manager.teamName);
    expect(cardTeamName(real, true)).toBe("My season");
  });

  it("shareUrl keeps ?team= and &gw=, and drops the rest", () => {
    expect(shareUrl("https://fpltree.fplhindsight.workers.dev/?team=123&view=analyst&gw=4#x")).toBe("https://fpltree.fplhindsight.workers.dev/?team=123&gw=4");
    expect(shareUrl("https://x.dev/?team=123&view=story")).toBe("https://x.dev/?team=123");
    expect(shareUrl("http://localhost:5173/?demo=1&gw=6")).toBe("http://localhost:5173/?demo=1&gw=6");
  });
});

describe("hindsight totals on the share card", () => {
  it("are the lensed trunk totals and their gain over the real total, whole season", () => {
    const m = shareModel(data, nodes);
    expect(m.lenses.map((l) => l.id)).toEqual(["captain", "xi"]);
    for (const l of m.lenses) {
      expect(l.gain).toBe(l.total - data.actual.total);
      expect(l.gain).toBeGreaterThanOrEqual(0);
    }
    expect(m.total).toBe(data.actual.total);
  });
});
