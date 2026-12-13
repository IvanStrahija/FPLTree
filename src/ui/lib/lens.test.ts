import { describe, expect, it } from "vitest";
import { simulate } from "../../engine";
import { makeSnapshot } from "../../engine/testing";
import { applyLens, lensKey } from "./lens";

const snap = makeSnapshot({
  gws: [
    { gw: 1, pts: { 9: 10, 13: 2, 7: 12, 14: 1 } },
    { gw: 2, transfers: [{ out: 3, in: 111 }, { out: 4, in: 112 }], pts: { 9: 6, 15: 9, 13: 3 } },
    { gw: 3, chip: "3xc", pts: { 8: 7, 12: 11 } },
  ],
});
const route = simulate(snap, { reverted: [], policy: "follow-slot" });

describe("lensKey", () => {
  it("maps choices", () => {
    expect(lensKey({ bestCaptain: false, best11: false })).toBeNull();
    expect(lensKey({ bestCaptain: true, best11: false })).toBe("captain");
    expect(lensKey({ bestCaptain: false, best11: true })).toBe("xi");
    expect(lensKey({ bestCaptain: true, best11: true })).toBe("both");
  });
});

describe("applyLens", () => {
  it("is the identity when the lens is off", () => {
    expect(applyLens(route, { bestCaptain: false, best11: false })).toBe(route);
  });

  it("is memoised per (route, key)", () => {
    const a = applyLens(route, { bestCaptain: true, best11: true });
    expect(applyLens(route, { bestCaptain: true, best11: true })).toBe(a);
    expect(applyLens(route, { bestCaptain: true, best11: false })).not.toBe(a);
  });

  for (const [choice, key] of [
    [{ bestCaptain: true, best11: false }, "captain"],
    [{ bestCaptain: false, best11: true }, "xi"],
    [{ bestCaptain: true, best11: true }, "both"],
  ] as const) {
    it(`${key}: gross/net/cumulative/total are consistent`, () => {
      const out = applyLens(route, choice);
      let run = 0;
      out.gameweeks.forEach((g, i) => {
        const src = route.gameweeks[i];
        expect(g.grossPoints).toBe(src.lens[key].grossPoints);
        expect(g.netPoints).toBe(g.grossPoints - src.hitPoints);
        run += g.netPoints;
        expect(g.cumulativePoints).toBe(run);
        expect(g.effectiveCaptain).toBe(src.lens[key].captain);
        expect(g.lensApplied).toBe(key);
        // multipliers re-add to the lens gross
        expect(g.lineup.reduce((s, p) => s + p.multiplier * p.points, 0)).toBe(g.grossPoints);
        expect(g.lineup.filter((p) => p.multiplier > 0)).toHaveLength(src.lens[key].scoring.length);
      });
      expect(out.total).toBe(run);
      expect(out.gameweeks.at(-1)!.hitPoints).toBe(route.gameweeks.at(-1)!.hitPoints);
      // original untouched
      expect(route.gameweeks[0].lensApplied).toBeUndefined();
    });
  }

  it("3xc GW triples the lens captain", () => {
    const g = applyLens(route, { bestCaptain: true, best11: false }).gameweeks[2];
    expect(g.lineup.find((p) => p.player === 12)?.multiplier ?? 0).toBe(0); // 12 is on the bench
    const cap = g.lineup.find((p) => p.player === g.effectiveCaptain)!;
    expect(cap.multiplier).toBe(3);
  });

  it("Best 11 re-slots: scoring players 1..11 ordered GKP,DEF,MID,FWD, bench 12..15", () => {
    const out = applyLens(route, { bestCaptain: false, best11: true });
    const order = { GKP: 0, DEF: 1, MID: 2, FWD: 3 };
    for (const g of out.gameweeks) {
      expect(g.lineup.map((p) => p.slot)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
      const xi = g.lineup.slice(0, 11);
      expect(xi.every((p) => p.multiplier > 0)).toBe(true);
      expect(g.lineup.slice(11).every((p) => p.multiplier === 0)).toBe(true);
      const ranks = xi.map((p) => order[p.position!]);
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
      expect(g.lineup.some((p) => p.autoSubbedIn || p.autoSubbedOut)).toBe(false);
    }
  });
});
