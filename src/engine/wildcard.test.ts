import { describe, expect, it } from "vitest";
import { buildTree, routeKeyId, simulate } from "./index";
import type { Route, RouteKey, Snapshot } from "./types";
import { type GwSpec, type TransferSpec, makeSnapshot } from "./testing";

// "No Wildcard" Route (adr/0003 §4): the Wildcard's NET transfers, ranked without hindsight, made with
// the free transfers the Route has that GW.

const noWc = (snap: Snapshot, gw: number, extra = 0): Route =>
  simulate(snap, { reverted: [`c:${gw}:wildcard`], policy: "follow-slot", ...(extra ? { wildcardExtra: extra } : {}) });
const gwOf = (r: Route, gw: number) => r.gameweeks.find((g) => g.gameweek === gw)!;
const ins = (ts: { playerIn: number }[]) => ts.map((t) => t.playerIn);

/** Five MID swaps (8..12 -> 101..105) and two DEF swaps (3,4 -> 111,112), all on separate clubs. */
const SEVEN: TransferSpec[] = [
  { out: 8, in: 101 },
  { out: 9, in: 102 },
  { out: 10, in: 103 },
  { out: 11, in: 104 },
  { out: 12, in: 105 },
  { out: 3, in: 111 },
  { out: 4, in: 112 },
];

function wcAt(gw: number, transfers: TransferSpec[], more: GwSpec[] = [], opts: Partial<Parameters<typeof makeSnapshot>[0]> = {}): Snapshot {
  const gws: GwSpec[] = [];
  for (let g = 1; g < gw; g++) gws.push({ gw: g });
  gws.push({ gw, chip: "wildcard", transfers });
  gws.push(...more);
  return makeSnapshot({ gws, ...opts });
}

describe("No Wildcard: how many transfers (k from the free-transfer bank)", () => {
  it.each([
    [2, 1],
    [3, 2],
    [6, 5],
  ])("WC in GW%i has %i free transfers: that many net transfers are kept, the rest dropped", (gw, k) => {
    const snap = wcAt(gw, SEVEN, [{ gw: gw + 1 }]);
    const r = noWc(snap, gw);
    const g = gwOf(r, gw);
    expect(g.freeTransfers).toBe(k);
    expect(g.transfersApplied).toHaveLength(k);
    expect(g.wildcardPlan!.kept).toHaveLength(k);
    expect(g.wildcardPlan!.dropped).toHaveLength(7 - k);
    expect(g.wildcardPlan!.skipped).toHaveLength(0);
    expect(g.wildcardPlan!.freeTransfers).toBe(k);
    expect(g.wildcardPlan!.hits).toBe(0);
    expect(g.hitPoints).toBe(0);
    // the transfers consumed the whole bank (the WC no longer exists on this route): 0 left, +1 accrues
    expect(gwOf(r, gw + 1).freeTransfers).toBe(1);
    expect(g.chip).toBeNull();
    expect(g.squad).toHaveLength(15);
    expect(new Set(g.squad).size).toBe(15);
    expect(r.divergesAt).toBe(gw);
  });

  it("fewer net pairs than free transfers: only the pairs exist, the rest of the bank is banked", () => {
    const snap = wcAt(6, [{ out: 8, in: 101 }, { out: 9, in: 102 }], [{ gw: 7 }]);
    const r = noWc(snap, 6);
    expect(gwOf(r, 6).transfersApplied).toHaveLength(2);
    expect(gwOf(r, 6).wildcardPlan!.dropped).toHaveLength(0);
    expect(gwOf(r, 6).converged).toBe(true);
    expect(gwOf(r, 7).freeTransfers).toBe(4); // 5 - 2 + 1
  });

  it("the Actual Route is untouched and has no plan", () => {
    const snap = wcAt(3, SEVEN, [{ gw: 4 }]);
    const a = simulate(snap, { reverted: [], policy: "follow-slot" });
    expect(gwOf(a, 3).wildcardPlan).toBeUndefined();
    expect(gwOf(a, 3).transfersApplied).toHaveLength(7);
    expect(gwOf(a, 4).freeTransfers).toBe(3); // WC keeps the bank, +1
  });
});

describe("No Wildcard: netting WC churn", () => {
  // GW2 WC with churn: 8 -> 101 -> 102 (one net swap 8 -> 102), 9 -> 103. 102 leaves in GW4; 103 stays.
  const price = (id: number) => (id === 102 ? 70 : id === 101 ? 55 : 50);
  const snap = makeSnapshot({
    price,
    bank: 100,
    gws: [
      { gw: 1 },
      { gw: 2, chip: "wildcard", transfers: [{ out: 8, in: 101 }, { out: 101, in: 102 }, { out: 9, in: 103 }] },
      { gw: 3 },
      { gw: 4, transfers: [{ out: 102, in: 105 }] },
      { gw: 5 },
    ],
  });

  it("A -> B -> C in one week is one pair A -> C; the intermediate player never appears", () => {
    const r = noWc(snap, 2, 1); // k = 1 + 1 extra: both net pairs, nothing else
    const plan = gwOf(r, 2).wildcardPlan!;
    const all = [...plan.kept, ...plan.dropped];
    expect(all).toHaveLength(2);
    expect(all.map((t) => [t.playerOut, t.playerIn]).sort()).toEqual([[8, 102], [9, 103]]);
    expect(all.some((t) => t.playerIn === 101 || t.playerOut === 101)).toBe(false);
  });

  it("ranks by how long the Actual Route kept the player, and records the final buy's price", () => {
    const r = noWc(snap, 2); // k = 1
    const plan = gwOf(r, 2).wildcardPlan!;
    // 103 is held GW2-5, 102 only GW2-3
    expect(ins(plan.kept)).toEqual([103]);
    expect(plan.kept[0].playerOut).toBe(9);
    expect(ins(plan.dropped)).toEqual([102]);
    expect(plan.dropped[0]).toMatchObject({ playerOut: 8, priceIn: 70 });
    expect(gwOf(r, 2).squad).toContain(8);
    expect(gwOf(r, 2).squad).toContain(103);
    expect(gwOf(r, 2).standIns).toEqual({ 102: 8 });
  });

  it("later real transfers replay through the stand-in (Follow-the-slot)", () => {
    const r = noWc(snap, 2);
    const t = gwOf(r, 4).transfersApplied;
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ playerOut: 8, playerIn: 105 });
    expect(gwOf(r, 4).converged).toBe(true);
    expect(gwOf(r, 3).freeTransfers).toBe(1);
  });
});

describe("No Wildcard: ranking tie-breaks", () => {
  // WC in GW6 (5 FT). Same incoming ownership except 104, sold in GW7. Prices: 102, 103 = 60; 105 = 55; rest 50.
  const price = (id: number) => (id === 102 || id === 103 ? 60 : id === 105 ? 55 : 50);
  const snap = makeSnapshot({
    bank: 100,
    price,
    gws: [
      ...[1, 2, 3, 4, 5].map((gw) => ({ gw })),
      {
        gw: 6,
        chip: "wildcard" as const,
        transfers: [
          { out: 8, in: 101 },
          { out: 9, in: 102 },
          { out: 10, in: 103 },
          { out: 11, in: 104 },
          { out: 12, in: 105 },
        ],
      },
      { gw: 7, transfers: [{ out: 104, in: 106 }] },
      { gw: 8 },
    ],
  });

  it("kept longest first, then higher purchase price, then lower player id", () => {
    const r = noWc(snap, 6);
    expect(ins(gwOf(r, 6).wildcardPlan!.kept)).toEqual([102, 103, 105, 101, 104]);
  });

  it("is deterministic", () => {
    expect(noWc(snap, 6)).toEqual(noWc(snap, 6));
    expect(ins(noWc(snap, 6, 1).gameweeks[5].wildcardPlan!.kept)).toEqual([102, 103, 105, 101, 104]);
  });
});

describe("No Wildcard: greedy skip of illegal transfers", () => {
  it("skips a top-ranked transfer the route cannot afford and tries the next one", () => {
    // 101 costs 8.0 (ranked first by price) but 8 only sells for 5.0 and the bank is empty. The actual
    // WC is affordable overall because 10 (10.0) funds it.
    const price = (id: number) => (id === 10 ? 100 : id === 101 ? 80 : 50);
    const snap = makeSnapshot({
      price,
      gws: [
        { gw: 1 },
        { gw: 2, chip: "wildcard", transfers: [{ out: 8, in: 101 }, { out: 9, in: 102 }, { out: 10, in: 103 }] },
        { gw: 3 },
      ],
    });
    const r = noWc(snap, 2); // k = 1
    const plan = gwOf(r, 2).wildcardPlan!;
    expect(plan.skipped.map((s) => [s.transfer.playerIn, s.reason])).toEqual([[101, "budget"]]);
    expect(ins(plan.kept)).toEqual([102]);
    expect(ins(plan.dropped)).toEqual([103]);
    expect(gwOf(r, 2).transfersSkipped).toEqual(plan.skipped);
    expect(gwOf(r, 2).squad).toContain(8); // stayed
    expect(gwOf(r, 2).hitPoints).toBe(0);
    expect(gwOf(r, 3).freeTransfers).toBe(1);
  });

  it("skips a transfer that would break the 3-per-club limit", () => {
    // 3, 4, 5 are club 99; the WC sends 5 out, 8 -> 101 (club 99) and 9 -> 102 come in. On the route 5 is
    // still there, so 101 (ranked first by id) would be the 4th club-99 player.
    const snap = makeSnapshot({
      players: { 3: ["DEF", 99], 4: ["DEF", 99], 5: ["DEF", 99], 101: ["MID", 99], 111: ["DEF", 98] },
      gws: [
        { gw: 1 },
        { gw: 2, chip: "wildcard", transfers: [{ out: 5, in: 111 }, { out: 8, in: 101 }, { out: 9, in: 102 }] },
        { gw: 3 },
      ],
    });
    const r = noWc(snap, 2); // k = 1
    const plan = gwOf(r, 2).wildcardPlan!;
    expect(plan.skipped.map((s) => [s.transfer.playerIn, s.reason])).toEqual([[101, "club-limit"]]);
    expect(ins(plan.kept)).toEqual([102]);
    expect(ins(plan.dropped)).toEqual([111]);
  });

  it("skipped transfers do not consume free transfers or cost hits", () => {
    // Two expensive buys (+3.0 each) and one that frees 6.0: only the third is affordable on the route.
    const price = (id: number) => (id === 101 || id === 102 ? 80 : id === 12 ? 110 : 50);
    const snap = makeSnapshot({
      price,
      gws: [
        { gw: 1 },
        { gw: 2, chip: "wildcard", transfers: [{ out: 8, in: 101 }, { out: 9, in: 102 }, { out: 12, in: 103 }] },
        { gw: 3 },
      ],
    });
    const r = noWc(snap, 2, 1); // k = 2: the two skipped ones don't count, the third is made
    const plan = gwOf(r, 2).wildcardPlan!;
    expect(plan.skipped.map((s) => [s.transfer.playerIn, s.reason])).toEqual([[101, "budget"], [102, "budget"]]);
    expect(ins(plan.kept)).toEqual([103]);
    expect(plan.dropped).toHaveLength(0);
    expect(gwOf(r, 2).hitPoints).toBe(0);
    expect(gwOf(r, 3).freeTransfers).toBe(1); // 1 FT, 1 used, +1
  });
});

describe("No Wildcard plus one -4 hit", () => {
  const snap = wcAt(3, SEVEN, [{ gw: 4 }]);

  it("makes one more transfer than the free transfers and pays exactly one hit", () => {
    const base = noWc(snap, 3);
    const hit = noWc(snap, 3, 1);
    const g = gwOf(hit, 3);
    expect(g.freeTransfers).toBe(2);
    expect(g.transfersApplied).toHaveLength(3);
    expect(g.hitPoints).toBe(4);
    expect(g.netPoints).toBe(g.grossPoints - 4);
    expect(g.wildcardPlan).toMatchObject({ freeTransfers: 2, hits: 1 });
    expect(gwOf(base, 3).hitPoints).toBe(0);
    // the first k are identical to the default route's: the hit variant only adds one
    expect(ins(g.transfersApplied).slice(0, 2)).toEqual(ins(gwOf(base, 3).transfersApplied));
    expect(gwOf(hit, 4).freeTransfers).toBe(1); // bank emptied, +1
    expect(hit.key.wildcardExtra).toBe(1);
  });

  it("is a separate route key; existing key ids are unchanged", () => {
    const a: RouteKey = { reverted: ["c:3:wildcard"], policy: "follow-slot" };
    expect(routeKeyId(a)).toBe("follow-slot|c:3:wildcard|");
    expect(routeKeyId({ ...a, wildcardExtra: 0 })).toBe(routeKeyId(a));
    expect(routeKeyId({ ...a, wildcardExtra: 1 })).not.toBe(routeKeyId(a));
  });

  it("buildTree adds it for a wildcard (follow-slot only) and not when it would change nothing", () => {
    const { branches } = buildTree(snap);
    const variants = branches.filter((b) => b.key.wildcardExtra === 1);
    expect(variants).toHaveLength(1);
    expect(variants[0].key).toMatchObject({ reverted: ["c:3:wildcard"], policy: "follow-slot" });
    const two = wcAt(3, [{ out: 8, in: 101 }, { out: 9, in: 102 }]); // k = 2 covers both pairs: no extra to make
    expect(buildTree(two).branches.some((b) => b.key.wildcardExtra === 1)).toBe(false);
  });
});

describe("Freeze variant of the Wildcard decision is unchanged", () => {
  it("makes none of the WC GW's transfers, banks the FT, and freezes later transfers", () => {
    const snap = wcAt(3, SEVEN, [{ gw: 4, transfers: [{ out: 13, in: 116 }] }]);
    const r = simulate(snap, { reverted: ["c:3:wildcard"], policy: "freeze" });
    expect(gwOf(r, 3).transfersApplied).toHaveLength(0);
    expect(gwOf(r, 3).transfersSkipped).toHaveLength(0);
    expect(gwOf(r, 3).wildcardPlan).toBeUndefined();
    expect(gwOf(r, 4).freeTransfers).toBe(3);
    expect(gwOf(r, 4).transfersSkipped.map((s) => s.reason)).toEqual(["frozen"]);
  });
});

describe("wildcardPick: choose which net WC transfers to still make", () => {
  const snap = wcAt(3, SEVEN, [{ gw: 4 }]); // 2 FT; ranks by id: 101..105, 111, 112
  const pick = (ids: number[]) => simulate(snap, { reverted: ["c:3:wildcard"], policy: "follow-slot", wildcardPick: ids });
  const plan = (r: Route) => gwOf(r, 3).wildcardPlan!;

  it("ranked lists every net pair in rank order with held GWs; the default route pre-checks its kept ones", () => {
    const p = plan(noWc(snap, 3));
    expect(p.ranked!.map((r) => r.transfer.playerIn)).toEqual([101, 102, 103, 104, 105, 111, 112]);
    expect(p.ranked!.filter((r) => r.picked).map((r) => r.transfer.playerIn)).toEqual([101, 102]);
    expect(p.ranked![0]).toMatchObject({ heldGws: 2, stillOwned: true }); // GW3 and GW4, the latest
    expect(p.ranked![0].transfer).toMatchObject({ playerOut: 8, priceIn: 50 });
    expect(plan(noWc(snap, 3, 1)).ranked!.filter((r) => r.picked)).toHaveLength(3);
  });

  it("picking none makes no transfers, no hit, and banks the FTs (still follow-slot)", () => {
    const r = pick([]);
    expect(plan(r).kept).toHaveLength(0);
    expect(plan(r).dropped).toHaveLength(7);
    expect(plan(r).ranked!.some((x) => x.picked)).toBe(false);
    expect(gwOf(r, 3).hitPoints).toBe(0);
    expect(gwOf(r, 4).freeTransfers).toBe(3); // 2 + 1
    expect(r.key.policy).toBe("follow-slot");
  });

  it("picking the default's kept set reproduces the default route exactly", () => {
    const base = noWc(snap, 3);
    const r = pick([102, 101]);
    expect(r.gameweeks).toEqual(base.gameweeks);
    expect(r.total).toBe(base.total);
    expect(r.key.wildcardPick).toEqual([101, 102]); // stored ascending
  });

  it("a lower-ranked pair alone is made on its own", () => {
    const r = pick([112]);
    expect(gwOf(r, 3).transfersApplied.map((t) => [t.playerOut, t.playerIn])).toEqual([[4, 112]]);
    expect(plan(r).ranked!.filter((x) => x.picked).map((x) => x.transfer.playerIn)).toEqual([112]);
    expect(gwOf(r, 3).hitPoints).toBe(0);
  });

  it("transfers beyond the free transfers cost hits: picked - FTs", () => {
    const all = pick([101, 102, 103, 104, 105, 111, 112]);
    expect(gwOf(all, 3).transfersApplied).toHaveLength(7);
    expect(gwOf(all, 3).hitPoints).toBe(20);
    expect(plan(all).hits).toBe(5);
    expect(plan(all).dropped).toHaveLength(0);
    expect(gwOf(all, 3).converged).toBe(true);
    expect(gwOf(all, 4).freeTransfers).toBe(1);
    expect(gwOf(pick([101, 102, 103]), 3).hitPoints).toBe(4);
    expect(gwOf(pick([101, 102]), 3).hitPoints).toBe(0);
  });

  it("illegal picks are skipped with a reason and do not count towards hits", () => {
    const price = (id: number) => (id === 101 || id === 102 ? 80 : id === 12 ? 110 : 50);
    const s = makeSnapshot({
      price,
      gws: [
        { gw: 1 },
        { gw: 2, chip: "wildcard", transfers: [{ out: 8, in: 101 }, { out: 9, in: 102 }, { out: 12, in: 103 }] },
        { gw: 3 },
      ],
    });
    const r = simulate(s, { reverted: ["c:2:wildcard"], policy: "follow-slot", wildcardPick: [101, 102, 103] });
    const p = gwOf(r, 2).wildcardPlan!;
    expect(p.skipped.map((x) => [x.transfer.playerIn, x.reason])).toEqual([[101, "budget"], [102, "budget"]]);
    expect(ins(p.kept)).toEqual([103]);
    expect(p.ranked!.every((x) => x.picked)).toBe(true); // tried = picked
    expect(gwOf(r, 2).hitPoints).toBe(0);
  });

  it("wildcardExtra is ignored when a pick is set; keys are order-insensitive and distinct", () => {
    const a = simulate(snap, { reverted: ["c:3:wildcard"], policy: "follow-slot", wildcardExtra: 1, wildcardPick: [101] });
    expect(gwOf(a, 3).transfersApplied).toHaveLength(1);
    const k: RouteKey = { reverted: ["c:3:wildcard"], policy: "follow-slot" };
    expect(routeKeyId({ ...k, wildcardPick: [112, 101] })).toBe("follow-slot|c:3:wildcard||p101,112");
    expect(routeKeyId({ ...k, wildcardPick: [101, 112] })).toBe(routeKeyId({ ...k, wildcardPick: [112, 101] }));
    expect(routeKeyId({ ...k, wildcardPick: [] })).toBe("follow-slot|c:3:wildcard||p");
    expect(routeKeyId({ ...k, wildcardPick: [] })).not.toBe(routeKeyId(k));
    expect(routeKeyId(k)).toBe("follow-slot|c:3:wildcard|");
  });

  it("is deterministic", () => {
    expect(pick([105, 101])).toEqual(pick([101, 105]));
  });
});
