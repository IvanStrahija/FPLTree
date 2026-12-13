/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSnapshot } from "../snapshot/build";
import type { RawFplBundle } from "../snapshot";
import { buildTree, reconcile, simulate } from "./index";
import type { Route, Snapshot, Transfer } from "./types";

// Two anonymised public managers that played a Wildcard by GW14 (adr/0003 §4 "No Wildcard"):
//   manager-b: WC GW7, 8 transfer rows (no churn), Free Hit GW13.
//   manager-c: WC GW3, 56 transfer rows (heavy churn: the net set is much smaller), Free Hit GW14.
const load = (name: string): Snapshot =>
  buildSnapshot(JSON.parse(readFileSync(new URL(`../../test/fixtures/anon/${name}.bundle.json`, import.meta.url), "utf8")) as RawFplBundle);

const CASES = [
  { name: "manager-b", wc: 7, rows: 8, netPairs: 8, delta: -53, deltaHit: -58, deltaAll: -68, allHits: 4 },
  { name: "manager-c", wc: 3, rows: 56, netPairs: 9, delta: -41, deltaHit: -45, deltaAll: -71, allHits: 4 },
] as const;

for (const c of CASES) {
  describe(`${c.name} (Wildcard GW${c.wc})`, () => {
    const snap = load(c.name);
    const id = `c:${c.wc}:wildcard`;
    const actual = simulate(snap, { reverted: [], policy: "follow-slot" });
    const base = simulate(snap, { reverted: [id], policy: "follow-slot" });
    const hit = simulate(snap, { reverted: [id], policy: "follow-slot", wildcardExtra: 1 });
    const gw = (r: Route) => r.gameweeks[c.wc - 1];
    const mg = snap.managerGameweeks[c.wc - 1];

    // Independent net set: squad difference between the GW before and the WC GW.
    const pre = new Set(snap.managerGameweeks[c.wc - 2].chosenLineup.map((p) => p.player));
    const post = new Set(mg.chosenLineup.map((p) => p.player));
    const netIn = [...post].filter((p) => !pre.has(p));
    const netOut = [...pre].filter((p) => !post.has(p));

    // Rank key, recomputed from the Actual Route's squads (no points).
    const keptLen = (p: number) => {
      let n = 0;
      for (let j = c.wc - 1; j < snap.managerGameweeks.length; j++) {
        if (snap.managerGameweeks[j].chip === "freehit") continue;
        if (!snap.managerGameweeks[j].chosenLineup.some((x) => x.player === p)) break;
        n++;
      }
      return n;
    };
    const cmp = (a: Transfer, b: Transfer) => keptLen(b.playerIn) - keptLen(a.playerIn) || b.priceIn - a.priceIn || a.playerIn - b.playerIn;

    it("snapshot is clean and the Actual Route reconciles exactly", () => {
      expect(snap.warnings).toBeUndefined();
      expect(snap.managerGameweeks).toHaveLength(14);
      expect(reconcile(snap)).toEqual([]);
      expect(mg.chip).toBe("wildcard");
      expect(mg.transfers).toHaveLength(c.rows);
    });

    it("the plan covers exactly the net transfers (churn collapsed), each player once", () => {
      const plan = gw(base).wildcardPlan!;
      const all = [...plan.kept, ...plan.dropped, ...plan.skipped.map((s) => s.transfer)];
      expect(netIn).toHaveLength(c.netPairs);
      expect(all).toHaveLength(c.netPairs);
      expect(new Set(all.map((t) => t.playerIn))).toEqual(new Set(netIn));
      expect(new Set(all.map((t) => t.playerOut)).size).toBe(c.netPairs);
      // kept transfers sell the Route's own player, which here is the real pre-WC player
      for (const t of plan.kept) expect(netOut).toContain(t.playerOut);
      for (const t of all) expect(snap.players[t.playerIn].position).toBe(snap.players[t.playerOut].position);
    });

    it("applies the free transfers greedily in rank order, skipping illegal ones, no hits", () => {
      const g = gw(base);
      const plan = g.wildcardPlan!;
      const k = g.freeTransfers;
      expect(plan.freeTransfers).toBe(k);
      expect(plan.hits).toBe(0);
      expect(g.hitPoints).toBe(0);
      expect(g.transfersApplied).toEqual(plan.kept);
      expect(g.transfersSkipped).toEqual(plan.skipped);
      expect(g.chip).toBeNull();
      expect(plan.kept.length).toBe(Math.min(k, c.netPairs - plan.skipped.length));
      expect(plan.kept.length).toBeLessThanOrEqual(k);
      if (plan.kept.length < k) expect(plan.dropped).toHaveLength(0); // ran out of candidates
      for (const s of plan.skipped) expect(["budget", "club-limit", "already-owned"]).toContain(s.reason);
      const ranked = (ts: Transfer[]) => [...ts].sort(cmp);
      expect(plan.kept.map((t) => t.playerIn)).toEqual(ranked(plan.kept).map((t) => t.playerIn));
      // every dropped pair ranks below everything that was kept or tried
      const tried = [...plan.kept, ...plan.skipped.map((s) => s.transfer)];
      for (const d of plan.dropped) for (const t of tried) expect(cmp(t, d)).toBeLessThan(0);
    });

    it("kept transfers are the top of the ranking among the legal ones", () => {
      const plan = gw(base).wildcardPlan!;
      const all = [...plan.kept, ...plan.dropped, ...plan.skipped.map((s) => s.transfer)].sort(cmp);
      const skippedIn = new Set(plan.skipped.map((s) => s.transfer.playerIn));
      const legal = all.filter((t) => !skippedIn.has(t.playerIn));
      expect(plan.kept.map((t) => t.playerIn)).toEqual(legal.slice(0, plan.kept.length).map((t) => t.playerIn));
    });

    it("pairs that were not made leave a stand-in; made ones do not; squad stays valid", () => {
      const g = gw(base);
      const plan = g.wildcardPlan!;
      const made = new Set(plan.kept.map((t) => t.playerIn));
      for (const p of netIn) expect(g.standIns[p] !== undefined).toBe(!made.has(p));
      for (const r of [base, hit]) {
        for (const x of r.gameweeks) {
          expect(new Set(x.squad).size).toBe(15);
          expect(x.bank).toBeGreaterThanOrEqual(0);
        }
        expect(r.total).toBe(r.gameweeks.reduce((s, x) => s + x.netPoints, 0));
        expect(r.total).toBe(r.gameweeks[13].cumulativePoints);
      }
    });

    it("FT accounting after the WC GW", () => {
      const g = gw(base);
      const used = g.transfersApplied.length;
      const next = base.gameweeks[c.wc];
      if (snap.managerGameweeks[c.wc].chip !== "freehit") {
        expect(next.freeTransfers).toBe(Math.min(5, Math.max(g.freeTransfers - used, 0) + 1));
      }
    });

    it("the plus-one-hit variant takes exactly one -4 in the WC GW", () => {
      const g = gw(hit);
      expect(g.hitPoints).toBe(4);
      expect(g.wildcardPlan!.hits).toBe(1);
      expect(g.transfersApplied).toHaveLength(gw(base).transfersApplied.length + 1);
      expect(g.netPoints).toBe(g.grossPoints - 4);
      expect(hit.gameweeks.filter((x) => x.gameweek < c.wc).every((x, i) => x.netPoints === actual.gameweeks[i].netPoints)).toBe(true);
    });

    it("totals vs the Actual Route (regression pin) and vs the old 'no transfers' freeze variant", () => {
      expect(base.total - actual.total).toBe(c.delta);
      expect(hit.total - actual.total).toBe(c.deltaHit);
      const frozen = simulate(snap, { reverted: [id], policy: "freeze" });
      expect(gw(frozen).transfersApplied).toHaveLength(0);
      expect(gw(frozen).wildcardPlan).toBeUndefined();
      expect(base.total).toBeGreaterThan(frozen.total); // using the free transfers beats making none
    });

    it("wildcardPick: the default's kept set reproduces the default route; picking everything pays hits", () => {
      const plan = gw(base).wildcardPlan!;
      expect(plan.ranked).toHaveLength(c.netPairs);
      expect(plan.ranked!.filter((r) => r.picked).map((r) => r.transfer.playerIn).sort((x, y) => x - y)).toEqual(
        [...plan.kept, ...plan.skipped.map((s) => s.transfer)].map((t) => t.playerIn).sort((x, y) => x - y),
      );
      const same = simulate(snap, { reverted: [id], policy: "follow-slot", wildcardPick: plan.ranked!.filter((r) => r.picked).map((r) => r.transfer.playerIn) });
      expect(same.total).toBe(base.total);
      expect(same.gameweeks).toEqual(base.gameweeks);
      const all = simulate(snap, { reverted: [id], policy: "follow-slot", wildcardPick: netIn });
      const g = gw(all);
      expect(g.transfersApplied.length + g.transfersSkipped.length).toBe(c.netPairs);
      expect(g.wildcardPlan!.hits).toBe(Math.max(0, g.transfersApplied.length - g.freeTransfers));
      expect(g.hitPoints).toBe(4 * g.wildcardPlan!.hits);
      expect(g.wildcardPlan!.dropped).toHaveLength(0);
      expect(all.total - actual.total).toBe(c.deltaAll);
      expect(g.hitPoints).toBe(c.allHits * 4);
      const none = simulate(snap, { reverted: [id], policy: "follow-slot", wildcardPick: [] });
      expect(gw(none).transfersApplied).toHaveLength(0);
      expect(gw(none).hitPoints).toBe(0);
    });

    it("is deterministic and buildTree lists the hit variant once, with the follow-slot default", () => {
      expect(simulate(snap, { reverted: [id], policy: "follow-slot" })).toEqual(base);
      const { branches } = buildTree(snap);
      expect(branches.filter((b) => b.key.wildcardExtra === 1)).toHaveLength(1);
      expect(branches.filter((b) => b.key.reverted.join() === id).map((b) => b.key.policy + (b.key.wildcardExtra ?? 0))).toEqual([
        "follow-slot0",
        "freeze0",
        "follow-slot1",
      ]);
    });
  });
}
