import { describe, expect, it } from "vitest";
import { loadManagerASnapshot } from "../snapshot/fixture";
import { buildTree, listDecisions, reconcile, simulate, windowTotal } from "./index";

const snapshot = loadManagerASnapshot();

describe("Manager A fixture (real 2026/27 season, GW1-14)", () => {
  it("snapshot has no consistency warnings", () => {
    expect(snapshot.warnings).toBeUndefined();
    expect(snapshot.managerGameweeks).toHaveLength(14);
  });

  it("Actual Route reproduces FPL's history exactly", () => {
    expect(reconcile(snapshot)).toEqual([]);
  });

  it("Actual Route also matches FPL's final lineup multipliers and bank", () => {
    const route = simulate(snapshot, { reverted: [], policy: "follow-slot" });
    route.gameweeks.forEach((rg, i) => {
      const mg = snapshot.managerGameweeks[i];
      const official = Object.fromEntries(mg.finalLineup.map((p) => [p.player, p.multiplier]));
      const mine = Object.fromEntries(rg.lineup.map((p) => [p.player, p.multiplier]));
      expect(mine, `GW${mg.gameweek} multipliers`).toEqual(official);
      if (mg.chip !== "freehit") expect(rg.bank, `GW${mg.gameweek} bank`).toBe(mg.official.bank);
      expect(rg.hitPoints).toBe(0);
      expect(rg.converged).toBe(true);
    });
  });

  it("Free Hit GW14: squad is the Free Hit squad, hits are 0", () => {
    const route = simulate(snapshot, { reverted: [], policy: "follow-slot" });
    const gw14 = route.gameweeks[13];
    expect(gw14.chip).toBe("freehit");
    expect(gw14.hitPoints).toBe(0);
    expect(gw14.grossPoints).toBe(66);
  });

  it("lists Decisions: free-hit transfers are not decisions, the chip is", () => {
    const ds = listDecisions(snapshot);
    expect(ds.filter((d) => d.kind === "chip").map((d) => d.id)).toEqual(["c:1:bboost", "c:3:3xc", "c:14:freehit"]);
    expect(ds.filter((d) => d.kind === "transfer")).toHaveLength(11);
    expect(ds.some((d) => d.gameweek === 14 && d.kind !== "chip")).toBe(false);
  });

  it("buildTree finishes in under 100 ms", () => {
    buildTree(snapshot); // warm-up
    const t0 = performance.now();
    const { actual, branches } = buildTree(snapshot);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(100);
    expect(actual.total).toBe(913);
    expect(branches.length).toBeGreaterThan(30);
  });

  it("every branch is internally consistent", () => {
    const { actual, branches } = buildTree(snapshot);
    for (const r of branches) {
      expect(r.gameweeks).toHaveLength(14);
      for (const g of r.gameweeks) {
        expect(g.squad).toHaveLength(15);
        expect(new Set(g.squad).size).toBe(15);
        expect(g.bank).toBeGreaterThanOrEqual(0);
      }
      // routes are identical to the actual one until they diverge
      for (const g of r.gameweeks) {
        if (r.divergesAt !== null && g.gameweek < r.divergesAt) {
          expect(g.netPoints).toBe(actual.gameweeks[g.gameweek - 1].netPoints);
        }
      }
    }
  });

  it("lenses exist on every GW, satisfy the invariants and never change real scoring", () => {
    const { actual, branches } = buildTree(snapshot);
    for (const r of [actual, ...branches]) {
      for (const g of r.gameweeks) {
        const l = g.lens;
        const tag = `GW${g.gameweek}`;
        const n = g.chip === "bboost" ? 15 : 11;
        for (const k of ["captain", "xi", "both"] as const) {
          expect(l[k].scoring, `${tag} ${k}`).toHaveLength(n);
          expect(l[k].grossPoints, `${tag} ${k} >= real`).toBeGreaterThanOrEqual(g.grossPoints);
        }
        expect(l.both.grossPoints, tag).toBeGreaterThanOrEqual(l.captain.grossPoints);
        expect(l.both.grossPoints, tag).toBeGreaterThanOrEqual(l.xi.grossPoints);
      }
    }
    expect(reconcile(snapshot)).toEqual([]);
  });

  it("the season baseline (freeze from GW1) makes no transfers", () => {
    const base = buildTree(snapshot).branches.find((r) => r.key.policy === "freeze" && r.key.freezeFrom === 1)!;
    expect(base.gameweeks.every((g) => g.transfersApplied.length === 0)).toBe(true);
    expect(new Set(base.gameweeks[13].squad).size).toBe(15);
    const w = { from: 1, to: 14 };
    expect(windowTotal(base, w)).toBe(base.total);
  });
});
