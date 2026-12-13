import { describe, expect, it } from "vitest";
import { buildTree, listDecisions, routeKeyId, sellingPrice, simulate, windowTotal } from "./index";
import type { ReplayPolicy, Route, RouteKey, Snapshot } from "./types";
import { type GwSpec, makeSnapshot } from "./testing";

const ACTUAL: RouteKey = { reverted: [], policy: "follow-slot" };
const revert = (snap: Snapshot, policy: ReplayPolicy, ...ids: string[]) => simulate(snap, { reverted: ids, policy });
const gwOf = (r: Route, gw: number) => r.gameweeks.find((g) => g.gameweek === gw)!;
const nets = (r: Route) => r.gameweeks.map((g) => g.netPoints);
const diff = (a: Route, b: Route) => a.gameweeks.map((g, i) => g.netPoints - b.gameweeks[i].netPoints);

describe("selling price", () => {
  it("keeps half of a rise (rounded down to 0.1m) and takes falls in full", () => {
    expect(sellingPrice(50, 55, 0.5)).toBe(52);
    expect(sellingPrice(50, 51, 0.5)).toBe(50);
    expect(sellingPrice(50, 50, 0.5)).toBe(50);
    expect(sellingPrice(50, 48, 0.5)).toBe(48);
  });
});

// ---- ADR 0003 §2 example: GW5 Salah>Palmer, GW9 Palmer>Saka, GW12 Gabriel>Saliba ----
const SALAH = 8;
const PALMER = 101;
const SAKA = 102;
const GABRIEL = 3;
const SALIBA = 111;

function adrExample(): Snapshot {
  const gws: GwSpec[] = [];
  for (let gw = 1; gw <= 13; gw++) {
    const spec: GwSpec = { gw, pts: { [SALAH]: 4, [PALMER]: 7, [SAKA]: 6, [GABRIEL]: 3, [SALIBA]: 5 } };
    if (gw === 1) spec.captain = SALAH; // Salah wears the armband...
    if (gw === 5) {
      spec.transfers = [{ out: SALAH, in: PALMER }];
      spec.captain = PALMER; // ...and the Manager hands it to Palmer
    }
    if (gw === 9) {
      spec.transfers = [{ out: PALMER, in: SAKA }];
      spec.captain = SAKA;
    }
    if (gw === 12) spec.transfers = [{ out: GABRIEL, in: SALIBA }];
    gws.push(spec);
  }
  return makeSnapshot({ gws });
}

describe("Follow-the-slot (ADR example)", () => {
  const snap = adrExample();
  const actual = simulate(snap, ACTUAL);

  it("lists the three transfers as Decisions", () => {
    expect(listDecisions(snap).map((d) => d.id)).toEqual([`t:5:${SALAH}>${PALMER}`, `t:9:${PALMER}>${SAKA}`, `t:12:${GABRIEL}>${SALIBA}`]);
  });

  it("reverting GW5: Salah stands in, GW9 becomes Salah>Saka, GW12 happens as normal", () => {
    const r = revert(snap, "follow-slot", `t:5:${SALAH}>${PALMER}`);
    expect(r.divergesAt).toBe(5);
    expect(gwOf(r, 5).squad).toContain(SALAH);
    expect(gwOf(r, 5).squad).not.toContain(PALMER);
    expect(gwOf(r, 5).standIns).toEqual({ [PALMER]: SALAH });
    expect(gwOf(r, 5).converged).toBe(false);
    // captain fallback: Palmer (captain) isn't owned, so the real vice-captain (14) takes the armband
    // and Salah, who stands in for Palmer, becomes vice-captain instead of inheriting it
    expect(gwOf(r, 5).captain).toBe(14);
    expect(gwOf(r, 5).viceCaptain).toBe(SALAH);
    expect(gwOf(r, 5).captainMovedToVice).toBe(true);
    expect(gwOf(r, 5).lineup.find((p) => p.player === SALAH)!.multiplier).toBe(1);
    // GW9: re-mapped transfer
    expect(gwOf(r, 9).transfersApplied).toHaveLength(1);
    expect(gwOf(r, 9).transfersApplied[0]).toMatchObject({ playerOut: SALAH, playerIn: SAKA });
    expect(gwOf(r, 9).converged).toBe(true);
    expect(gwOf(r, 9).standIns).toEqual({});
    expect(gwOf(r, 12).transfersApplied[0]).toMatchObject({ playerOut: GABRIEL, playerIn: SALIBA });
    expect(gwOf(r, 9).captainMovedToVice).toBeUndefined();
    // delta isolated to GW5-8: Palmer 7 x2 (captain) vs Salah 4 + the vice-captain 14 (0 pts) x2
    expect(diff(r, actual)).toEqual([0, 0, 0, 0, -10, -10, -10, -10, 0, 0, 0, 0, 0]);
    expect(r.total - actual.total).toBe(-40);
  });

  it("reverting GW9: Palmer stays in Saka's slot but the vice-captain keeps the armband", () => {
    const r = revert(snap, "follow-slot", `t:9:${PALMER}>${SAKA}`);
    expect(gwOf(r, 9).squad).toContain(PALMER);
    expect(gwOf(r, 9).captain).toBe(14);
    expect(gwOf(r, 9).viceCaptain).toBe(PALMER);
    expect(gwOf(r, 9).standIns).toEqual({ [SAKA]: PALMER });
    // Saka 6 x2 vs Palmer 7 + the vice-captain 14 (0 pts) x2
    expect(diff(r, actual)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, -5, -5, -5, -5, -5]);
    // GW12 unaffected (Gabriel>Saliba is not touched by the MID stand-in)
    expect(gwOf(r, 12).transfersApplied).toHaveLength(1);
  });

  it("reverting GW12 only changes GW12+", () => {
    const r = revert(snap, "follow-slot", `t:12:${GABRIEL}>${SALIBA}`);
    expect(diff(r, actual)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -2, -2]);
  });

  it("Freeze after the reverted GW5 transfer drops GW9 and GW12 too", () => {
    const r = revert(snap, "freeze", `t:5:${SALAH}>${PALMER}`);
    expect(gwOf(r, 9).transfersApplied).toHaveLength(0);
    expect(gwOf(r, 9).transfersSkipped.map((s) => s.reason)).toEqual(["frozen"]);
    expect(gwOf(r, 12).transfersSkipped.map((s) => s.reason)).toEqual(["frozen"]);
    expect(gwOf(r, 13).squad).toContain(SALAH);
    expect(gwOf(r, 13).squad).toContain(GABRIEL);
    // GW5-8: -10 each. GW9-13 Salah (plain, 4) vs Saka (captain, 6*2): -8 each, GW12-13 also Gabriel vs Saliba: -2
    expect(diff(r, actual)).toEqual([0, 0, 0, 0, -10, -10, -10, -10, -8, -8, -8, -10, -10]);
  });

  it("Freeze from GW1 is the season baseline", () => {
    const r = simulate(snap, { reverted: [], policy: "freeze", freezeFrom: 1 });
    expect(r.gameweeks.every((g) => g.transfersApplied.length === 0)).toBe(true);
    expect(gwOf(r, 13).squad).toEqual(gwOf(actual, 1).squad);
  });

  it("Comparison Window sums only the chosen GWs", () => {
    const r = revert(snap, "follow-slot", `t:5:${SALAH}>${PALMER}`);
    expect(windowTotal(r, { from: 5, to: 8 }) - windowTotal(actual, { from: 5, to: 8 })).toBe(-40);
    expect(windowTotal(r, { from: 9, to: 13 }) - windowTotal(actual, { from: 9, to: 13 })).toBe(0);
    expect(windowTotal(r, { from: 1, to: 13 })).toBe(r.total);
    expect(windowTotal(actual, { from: 3, to: 3 })).toBe(actual.gameweeks[2].netPoints);
    expect(windowTotal(actual, { from: 20, to: 30 })).toBe(0);
  });

  it("the actual route matches itself and has no stand-ins", () => {
    expect(actual.divergesAt).toBeNull();
    expect(actual.gameweeks.every((g) => g.converged && Object.keys(g.standIns).length === 0)).toBe(true);
  });
});

describe("Window sums", () => {
  it("windowTotal adds netPoints over [from, to] inclusive", () => {
    const gws: GwSpec[] = [1, 2, 3, 4, 5, 6].map((gw) => ({ gw, pts: { 13: gw } })); // captain 13 doubles
    const r = simulate(makeSnapshot({ gws }), ACTUAL);
    expect(nets(r)).toEqual([2, 4, 6, 8, 10, 12]);
    expect(windowTotal(r, { from: 3, to: 5 })).toBe(24);
    expect(windowTotal(r, { from: 1, to: 6 })).toBe(42);
    expect(r.gameweeks[5].cumulativePoints).toBe(42);
  });
});

describe("rebuy no-op and saved hits", () => {
  // GW3: Salah>Palmer + Gabriel... (2 transfers, 2 FT); GW4: Palmer>Salah (rebuy) + another (2 transfers, 1 FT => hit)
  const snap = makeSnapshot({
    gws: [
      { gw: 1 },
      { gw: 2 },
      { gw: 3, transfers: [{ out: SALAH, in: PALMER }, { out: 4, in: SALIBA }] },
      { gw: 4, transfers: [{ out: PALMER, in: SALAH }, { out: 5, in: 112 }] },
    ],
  });
  const actual = simulate(snap, ACTUAL);

  it("the actual route pays a hit in GW4", () => {
    expect(gwOf(actual, 3).hitPoints).toBe(0);
    expect(gwOf(actual, 4).freeTransfers).toBe(1);
    expect(gwOf(actual, 4).hitPoints).toBe(4);
  });

  it("reverting GW3's Salah>Palmer turns the GW4 rebuy into a no-op and saves the hit", () => {
    const r = revert(snap, "follow-slot", `t:3:${SALAH}>${PALMER}`);
    expect(gwOf(r, 3).freeTransfers).toBe(2);
    expect(gwOf(r, 4).freeTransfers).toBe(2); // 2 - 1 used + 1
    expect(gwOf(r, 4).transfersSkipped).toMatchObject([{ reason: "already-owned" }]);
    expect(gwOf(r, 4).transfersApplied).toHaveLength(1);
    expect(gwOf(r, 4).hitPoints).toBe(0);
    expect(gwOf(r, 4).converged).toBe(true);
    expect(gwOf(r, 4).standIns).toEqual({});
    expect(gwOf(r, 4).netPoints - gwOf(actual, 4).netPoints).toBe(4);
  });
});

describe("budget and club limit skip re-mapped transfers", () => {
  it("skips a transfer the route can't afford with its own selling prices", () => {
    // Salah bought at 6.0 and flat; Palmer bought at 10.0 in GW3 and rises to 14.0 by GW5 (sells at 12.0).
    const price = (id: number, gw: number) => (id === SALAH ? 60 : id === PALMER ? (gw >= 5 ? 140 : 100) : id === SAKA ? 120 : 50);
    const snap = makeSnapshot({
      bank: 40,
      price,
      gws: [
        { gw: 1 },
        { gw: 2 },
        { gw: 3, transfers: [{ out: SALAH, in: PALMER, priceOut: 60, priceIn: 100 }] },
        { gw: 4 },
        { gw: 5, transfers: [{ out: PALMER, in: SAKA, priceOut: 120, priceIn: 120 }] },
      ],
    });
    const actual = simulate(snap, ACTUAL);
    expect(gwOf(actual, 3).bank).toBe(0);
    expect(gwOf(actual, 5).bank).toBe(0);
    expect(gwOf(actual, 5).transfersApplied[0].priceOut).toBe(120);

    const r = revert(snap, "follow-slot", `t:3:${SALAH}>${PALMER}`);
    expect(gwOf(r, 3).bank).toBe(40);
    expect(gwOf(r, 5).transfersApplied).toHaveLength(0);
    expect(gwOf(r, 5).transfersSkipped).toMatchObject([{ reason: "budget" }]);
    expect(gwOf(r, 5).squad).toContain(SALAH);
    expect(gwOf(r, 5).squad).not.toContain(SAKA);
    expect(gwOf(r, 5).standIns).toEqual({ [SAKA]: SALAH });
    expect(gwOf(r, 5).bank).toBe(40);
  });

  it("skips a transfer that would exceed the 3-per-club limit", () => {
    const snap = makeSnapshot({
      players: { 3: ["DEF", 99], 4: ["DEF", 99], [SALAH]: ["MID", 99], [PALMER]: ["MID", 98], [SAKA]: ["MID", 99] },
      gws: [
        { gw: 1 },
        { gw: 2 },
        { gw: 3, transfers: [{ out: SALAH, in: PALMER }] },
        { gw: 4 },
        { gw: 5, transfers: [{ out: 9, in: SAKA }] }, // actual club 99: 3, 4, Saka = 3
      ],
    });
    const actual = simulate(snap, ACTUAL);
    expect(gwOf(actual, 5).transfersApplied).toHaveLength(1);
    const r = revert(snap, "follow-slot", `t:3:${SALAH}>${PALMER}`); // still holds Salah: 3, 4, Salah + Saka = 4 from club 99
    expect(gwOf(r, 5).transfersSkipped).toMatchObject([{ reason: "club-limit" }]);
    expect(gwOf(r, 5).squad).toContain(9);
  });

  it("when a GW's transfers are affordable only as a set, they are not skipped one by one", () => {
    // 2 transfers: buy an expensive MID first, sell a pricey one second; bank 0 -> only valid as a set.
    const price = (id: number) => (id === 8 ? 100 : id === PALMER ? 100 : id === 9 ? 60 : id === SAKA ? 60 : 50);
    const snap = makeSnapshot({
      price,
      gws: [{ gw: 1 }, { gw: 2, transfers: [{ out: 9, in: PALMER }, { out: 8, in: SAKA }] }],
    });
    // 9 (60) -> Palmer (100) needs +40; 8 (100) -> Saka (60) gives +40.
    const r = simulate(snap, ACTUAL);
    expect(gwOf(r, 2).transfersApplied).toHaveLength(2);
    expect(gwOf(r, 2).transfersSkipped).toHaveLength(0);
    expect(gwOf(r, 2).bank).toBe(0);
  });
});

describe("free-transfer bank and hits", () => {
  const gws: GwSpec[] = [
    { gw: 1 },
    { gw: 2 },
    { gw: 3 },
    { gw: 4 },
    { gw: 5 },
    { gw: 6 },
    { gw: 7, transfers: [{ out: 8, in: 101 }, { out: 9, in: 102 }, { out: 10, in: 103 }] },
    {
      gw: 8,
      transfers: [
        { out: 11, in: 104 },
        { out: 12, in: 105 },
        { out: 4, in: 111 },
        { out: 5, in: 112 },
      ],
    },
    { gw: 9 },
    {
      gw: 10,
      chip: "wildcard",
      transfers: [
        { out: 6, in: 113 },
        { out: 7, in: 114 },
        { out: 101, in: 106 },
        { out: 102, in: 107 },
        { out: 103, in: 108 },
        { out: 104, in: 109 },
      ],
    },
    { gw: 11, chip: "freehit", lineup: [121, 111, 112, 113, 114, 106, 107, 108, 109, 116, 117, 122, 115, 105, 118] },
    { gw: 12 },
  ];
  const snap = makeSnapshot({ gws });
  const r = simulate(snap, ACTUAL);

  it("GW1 unlimited, then +1 per GW, capped at 5", () => {
    expect(r.gameweeks.map((g) => g.freeTransfers)).toEqual([15, 1, 2, 3, 4, 5, 5, 3, 1, 2, 3, 4]);
  });

  it("transfers beyond the bank cost 4 each; Wildcard and Free Hit GWs keep the bank and cost nothing", () => {
    expect(r.gameweeks.map((g) => g.hitPoints)).toEqual([0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0]);
    expect(gwOf(r, 8).netPoints).toBe(-4);
    expect(r.total).toBe(-4);
    expect(gwOf(r, 10).transfersApplied).toHaveLength(6);
  });

  it("the squad reverts to the pre-Free-Hit squad the GW after a Free Hit", () => {
    expect(gwOf(r, 11).squad).toContain(121);
    expect(gwOf(r, 12).squad).not.toContain(121);
    expect(new Set(gwOf(r, 12).squad)).toEqual(new Set(gwOf(r, 10).squad));
    expect(gwOf(r, 12).converged).toBe(true);
  });

  it("FREEZE variant: reverting the wildcard drops its transfers and still banks the free transfer", () => {
    const rr = revert(snap, "freeze", "c:10:wildcard");
    expect(gwOf(rr, 10).chip).toBeNull();
    expect(gwOf(rr, 10).transfersApplied).toHaveLength(0);
    expect(gwOf(rr, 10).transfersSkipped).toHaveLength(0);
    expect(gwOf(rr, 10).wildcardPlan).toBeUndefined();
    expect(gwOf(rr, 11).freeTransfers).toBe(3);
    expect(gwOf(rr, 10).squad).toEqual(gwOf(r, 9).squad);
    expect(rr.divergesAt).toBe(10);
  });

  it("follow-slot (default No Wildcard): the free transfers are used on the top-ranked net WC transfers", () => {
    const rr = revert(snap, "follow-slot", "c:10:wildcard");
    expect(gwOf(rr, 10).chip).toBeNull();
    expect(gwOf(rr, 10).freeTransfers).toBe(2);
    // all six incoming players stay equally long and cost the same, so the lower player ids rank first
    expect(gwOf(rr, 10).transfersApplied.map((t) => [t.playerOut, t.playerIn])).toEqual([[101, 106], [102, 107]]);
    expect(gwOf(rr, 10).hitPoints).toBe(0);
    expect(gwOf(rr, 11).freeTransfers).toBe(1); // 2 - 2 + 1: the transfers consumed the bank
    expect(rr.divergesAt).toBe(10);
  });

  it("reverting a whole GW's transfer set removes the hit", () => {
    const rr = revert(snap, "follow-slot", "ts:8");
    expect(gwOf(rr, 8).transfersApplied).toHaveLength(0);
    expect(gwOf(rr, 8).hitPoints).toBe(0);
    expect(gwOf(rr, 9).freeTransfers).toBe(4);
    expect(rr.total).toBe(0);
  });

  it("reverting one of four GW8 transfers makes the hit disappear (3 FT for 3 transfers)", () => {
    const rr = revert(snap, "follow-slot", "t:8:12>105");
    expect(gwOf(rr, 8).transfersApplied).toHaveLength(3);
    expect(gwOf(rr, 8).hitPoints).toBe(0);
  });
});

describe("chips on routes", () => {
  const FH_SQUAD = [121, 111, 112, 113, 114, 101, 102, 103, 104, 116, 117, 122, 115, 105, 118];
  const snap = makeSnapshot({
    gws: [
      { gw: 1 },
      { gw: 2, transfers: [{ out: 8, in: 105 }] },
      { gw: 3, chip: "freehit", lineup: FH_SQUAD, captain: 116, vice: 117, pts: { 116: 10, 13: 4, 105: 9 } },
      { gw: 4, captain: 13, vice: 14, transfers: [{ out: 9, in: 106 }] },
    ],
  });
  const actual = simulate(snap, ACTUAL);

  it("Free Hit GW scores the real Free Hit squad; next GW returns to the pre-Free-Hit squad", () => {
    expect(gwOf(actual, 3).squad).toEqual(FH_SQUAD);
    expect(gwOf(actual, 3).grossPoints).toBe(20);
    expect(gwOf(actual, 4).squad).not.toContain(121);
    expect(gwOf(actual, 4).squad).toContain(105);
    expect(gwOf(actual, 4).squad).toContain(106);
  });

  it("Freeze still plays the real Free Hit squad in its GW", () => {
    const r = simulate(snap, { reverted: [], policy: "freeze", freezeFrom: 2 });
    expect(gwOf(r, 3).squad).toEqual(FH_SQUAD);
    expect(gwOf(r, 3).grossPoints).toBe(20);
    expect(gwOf(r, 2).transfersSkipped.map((s) => s.reason)).toEqual(["frozen"]);
    expect(gwOf(r, 4).squad).toContain(8);
  });

  it("a REVERTED Free Hit uses the route's own squad with its previous-GW Lineup", () => {
    const r = revert(snap, "follow-slot", "c:3:freehit");
    expect(gwOf(r, 3).chip).toBeNull();
    expect(gwOf(r, 3).squad).toEqual(gwOf(actual, 2).squad);
    // GW2 lineup: Salah's slot now holds 105; captain 13 keeps the armband (x2), no Free Hit points
    expect(gwOf(r, 3).captain).toBe(13);
    expect(gwOf(r, 3).grossPoints).toBe(4 * 2 + 9);
    expect(gwOf(r, 4).squad).toEqual(gwOf(actual, 4).squad);
    expect(gwOf(r, 4).converged).toBe(true);
    expect(r.divergesAt).toBe(3);
  });
});

// ---- Captain fallback (ADR 0003 §3): "you wouldn't captain a player you almost sold" ----
describe("captain fallback", () => {
  // Default Lineup: FWD 13 (slot 10) and FWD 14 (slot 11). GW2: sold A=13 for B=116, captained B, vice 14.
  const A = 13;
  const B = 116;
  const VC = 14;
  const T_AB = `t:2:${A}>${B}`;
  const base = (over: Partial<GwSpec> = {}): Snapshot =>
    makeSnapshot({
      gws: [
        { gw: 1 },
        { gw: 2, transfers: [{ out: A, in: B }], captain: B, vice: VC, pts: { [A]: 3, [B]: 8, [VC]: 5 }, ...over },
        { gw: 3 },
      ],
    });
  const capOf = (r: Route, gw: number) => gwOf(r, gw).lineup.find((p) => p.multiplier > 1)?.player;

  it("the Actual Route keeps the real armband and never flags a move", () => {
    const actual = simulate(base(), ACTUAL);
    expect(gwOf(actual, 2).captain).toBe(B);
    expect(gwOf(actual, 2).viceCaptain).toBe(VC);
    expect(actual.gameweeks.some((g) => g.captainMovedToVice)).toBe(false);
  });

  it("sold A for B and captained B: reverting gives the armband to the VC and makes A the VC", () => {
    const snap = base();
    const r = revert(snap, "follow-slot", T_AB);
    const g2 = gwOf(r, 2);
    expect(g2.standIns).toEqual({ [B]: A });
    expect(g2.captain).toBe(VC);
    expect(g2.viceCaptain).toBe(A);
    expect(g2.effectiveCaptain).toBe(VC);
    expect(g2.captainMovedToVice).toBe(true);
    // actual: B 8 x2 + VC 5 = 21; route: VC 5 x2 + A 3 = 13
    expect(g2.grossPoints).toBe(13);
    expect(gwOf(simulate(snap, ACTUAL), 2).grossPoints).toBe(21);
    // GW3 the real captain B is still not owned (A stands in): same fallback every GW of the divergence
    expect(gwOf(r, 3).captain).toBe(VC);
    expect(gwOf(r, 3).captainMovedToVice).toBe(true);
    // the flags are the only thing the fallback touches: slots are inherited
    expect(g2.lineup.find((p) => p.player === A)!.chosenSlot).toBe(10);
    expect(g2.lineup.find((p) => p.player === VC)!.chosenSlot).toBe(11);
  });

  it("Triple Captain goes to the new captain", () => {
    const snap = base({ chip: "3xc" });
    const r = revert(snap, "follow-slot", T_AB);
    expect(gwOf(r, 2).chip).toBe("3xc");
    expect(gwOf(r, 2).captainMovedToVice).toBe(true);
    // VC 5 x3 + A 3 = 18
    expect(gwOf(r, 2).lineup.find((p) => p.player === VC)!.multiplier).toBe(3);
    expect(gwOf(r, 2).grossPoints).toBe(18);
    expect(gwOf(simulate(snap, ACTUAL), 2).grossPoints).toBe(8 * 3 + 5);
  });

  it("if the real VC is also replaced by a stand-in, the inherited captain stays", () => {
    const snap = makeSnapshot({
      gws: [
        { gw: 1 },
        { gw: 2, transfers: [{ out: A, in: B }, { out: VC, in: 117 }], captain: B, vice: 117, pts: { [A]: 3, [B]: 8, [VC]: 5, 117: 6 } },
      ],
    });
    const r = revert(snap, "follow-slot", "ts:2");
    expect(gwOf(r, 2).standIns).toEqual({ [B]: A, 117: VC });
    expect(gwOf(r, 2).captain).toBe(A);
    expect(gwOf(r, 2).viceCaptain).toBe(VC);
    expect(gwOf(r, 2).captainMovedToVice).toBeUndefined();
    expect(gwOf(r, 2).grossPoints).toBe(3 * 2 + 5);
  });

  it("only the captain's transfer reverted: the bought VC takes the armband; only the VC's: inherited", () => {
    const snap = makeSnapshot({
      gws: [
        { gw: 1 },
        { gw: 2, transfers: [{ out: A, in: B }, { out: VC, in: 117 }], captain: B, vice: 117, pts: { [A]: 3, [B]: 8, [VC]: 5, 117: 6 } },
      ],
    });
    const captainReverted = gwOf(revert(snap, "follow-slot", T_AB), 2);
    expect(captainReverted.captain).toBe(117);
    expect(captainReverted.viceCaptain).toBe(A);
    expect(captainReverted.captainMovedToVice).toBe(true);
    // The real captain is owned: the vice-captain flag alone stays inherited.
    const viceReverted = gwOf(revert(snap, "follow-slot", `t:2:${VC}>117`), 2);
    expect(viceReverted.captain).toBe(B);
    expect(viceReverted.viceCaptain).toBe(VC);
    expect(viceReverted.captainMovedToVice).toBeUndefined();
  });

  it("if the fallback captain didn't play, the VC (now A) takes over", () => {
    const r = revert(base({ mins: { [VC]: 0 } }), "follow-slot", T_AB);
    const g2 = gwOf(r, 2);
    expect(g2.captain).toBe(VC);
    expect(g2.viceCaptain).toBe(A);
    expect(g2.effectiveCaptain).toBe(A);
    expect(g2.grossPoints).toBe(3 * 2); // VC (0 min) scores nothing, A doubled
  });

  it("applies to Freeze routes too", () => {
    const r = simulate(base(), { reverted: [], policy: "freeze", freezeFrom: 2 });
    expect(gwOf(r, 2).transfersSkipped.map((s) => s.reason)).toEqual(["frozen"]);
    expect(gwOf(r, 2).captain).toBe(VC);
    expect(gwOf(r, 2).viceCaptain).toBe(A);
    expect(gwOf(r, 2).captainMovedToVice).toBe(true);
    expect(capOf(r, 3)).toBe(VC);
  });

  describe("reverted Free Hit", () => {
    const FH_SQUAD = [121, 111, 112, 113, 114, 101, 102, 103, 104, B, 117, 122, 115, 105, 118];
    const snap = makeSnapshot({
      gws: [
        { gw: 1 },
        { gw: 2, transfers: [{ out: A, in: B }], captain: B, vice: VC },
        { gw: 3, chip: "freehit", lineup: FH_SQUAD, captain: B, vice: 117, pts: { [B]: 10, [A]: 4, [VC]: 6 } },
        { gw: 4, captain: B, vice: VC },
      ],
    });

    it("replays the previous GW's lineup through the stand-ins, with the fallback applied", () => {
      const r = revert(snap, "follow-slot", T_AB, "c:3:freehit");
      expect(gwOf(r, 3).chip).toBeNull();
      expect(gwOf(r, 3).captain).toBe(VC);
      expect(gwOf(r, 3).viceCaptain).toBe(A);
      expect(gwOf(r, 3).captainMovedToVice).toBe(true);
      expect(gwOf(r, 3).grossPoints).toBe(6 * 2 + 4);
      expect(gwOf(r, 4).captainMovedToVice).toBe(true);
    });

    it("a real (non-reverted) Free Hit GW is untouched", () => {
      const r = revert(snap, "follow-slot", T_AB);
      expect(gwOf(r, 3).chip).toBe("freehit");
      expect(gwOf(r, 3).captain).toBe(B);
      expect(gwOf(r, 3).captainMovedToVice).toBeUndefined();
    });
  });
});

describe("tree", () => {
  const snap = adrExample();

  it("builds one Divergent Route per Decision per policy plus baseline freezes, memoised", () => {
    const { actual, branches } = buildTree(snap);
    expect(actual.total).toBe(simulate(snap, ACTUAL).total);
    // 3 decisions x 2 policies + baseline freeze + freezes from later transfer GWs (9, 12)
    expect(branches).toHaveLength(6 + 3);
    expect(new Set(branches.map((b) => routeKeyId(b.key))).size).toBe(branches.length);
  });

  it("simulate is deterministic and does not mutate the snapshot", () => {
    const before = JSON.stringify(snap);
    const a = simulate(snap, { reverted: ["t:5:8>101"], policy: "follow-slot" });
    const b = simulate(snap, { reverted: ["t:5:8>101"], policy: "follow-slot" });
    expect(a).toEqual(b);
    expect(JSON.stringify(snap)).toBe(before);
  });
});
