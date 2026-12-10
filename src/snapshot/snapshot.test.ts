import { describe, expect, it } from "vitest";
import { buildSnapshot, checkSquadConsistency, playersNeeded } from "./index";
import { loadManagerABundle } from "./fixture";

describe("buildSnapshot (Manager A fixture)", () => {
  const bundle = loadManagerABundle();
  const snap = buildSnapshot(bundle);

  it("is anonymised", () => {
    expect(snap.manager).toEqual({ id: 1000001, teamName: "Team A", playerName: "Manager A", startedEvent: 1 });
  });

  it("derives rules from game_settings and element_types", () => {
    expect(snap.season).toBe("2026/27");
    expect(snap.rules).toMatchObject({
      squadSize: 15,
      startingSize: 11,
      clubLimit: 3,
      hitCost: 4,
      maxFreeTransfers: 5,
      sellOnFee: 0.5,
      formation: { GKP: { min: 1, max: 1 }, DEF: { min: 3, max: 5 }, MID: { min: 2, max: 5 }, FWD: { min: 1, max: 3 } },
      squadComposition: { GKP: 2, DEF: 5, MID: 5, FWD: 3 },
    });
    expect(snap.gameweeks).toHaveLength(38);
    expect(Object.keys(snap.clubs)).toHaveLength(20);
  });

  it("needs exactly the players in picks and transfers", () => {
    const needed = playersNeeded(bundle);
    expect(needed).toHaveLength(36);
    expect(Object.keys(snap.players).map(Number).sort((a, b) => a - b)).toEqual(needed);
  });

  it("reverses automatic_subs to recover the chosen Lineup (GW5: two subs)", () => {
    const gw5 = snap.managerGameweeks.find((g) => g.gameweek === 5)!;
    expect(gw5.autoSubs).toHaveLength(2);
    for (const s of gw5.autoSubs) {
      const slotOf = (id: number, lineup: { player: number; slot: number }[]) => lineup.find((p) => p.player === id)!.slot;
      // final: subbed-in is in the XI, subbed-out on the bench; chosen: the other way round, slots swapped
      expect(slotOf(s.playerIn, gw5.finalLineup)).toBeLessThanOrEqual(11);
      expect(slotOf(s.playerOut, gw5.finalLineup)).toBeGreaterThan(11);
      expect(slotOf(s.playerOut, gw5.chosenLineup)).toBe(slotOf(s.playerIn, gw5.finalLineup));
      expect(slotOf(s.playerIn, gw5.chosenLineup)).toBe(slotOf(s.playerOut, gw5.finalLineup));
    }
    expect(gw5.chosenLineup).toHaveLength(15);
    expect(gw5.chosenLineup.filter((p) => p.isCaptain)).toHaveLength(1);
    expect(gw5.chosenLineup.filter((p) => p.isViceCaptain)).toHaveLength(1);
  });

  it("Free Hit GW14: its transfers are ordinary rows of that GW; history reports 0 transfers and no cost", () => {
    const gw14 = snap.managerGameweeks.find((g) => g.gameweek === 14)!;
    expect(gw14.chip).toBe("freehit");
    expect(gw14.transfers).toHaveLength(12);
    expect(gw14.transfers.every((t) => t.gameweek === 14)).toBe(true);
    expect(gw14.official.transfersMade).toBe(0);
    expect(gw14.official.transfersCost).toBe(0);
    const times = gw14.transfers.map((t) => t.time);
    expect([...times].sort()).toEqual(times); // ascending
  });

  it("squads from picks agree with the transfers log (no warnings)", () => {
    expect(snap.warnings).toBeUndefined();
    expect(checkSquadConsistency(snap.managerGameweeks)).toEqual([]);
  });

  it("consistency check flags a transfer that doesn't match the squads", () => {
    const tampered = structuredClone(snap.managerGameweeks);
    tampered[3].transfers[0].playerIn = 9999;
    expect(checkSquadConsistency(tampered).length).toBeGreaterThan(0);
  });

  it("prices come from element-summary, carried forward over blanks and backward at the start", () => {
    const b = structuredClone(bundle) as typeof bundle;
    const id = playersNeeded(b)[0];
    const summary = b.elementSummaries[id] as { history: { round: number; value: number }[] };
    const v1 = summary.history.find((h) => h.round === 1)!.value;
    const v3 = summary.history.find((h) => h.round === 3)!.value;
    summary.history = summary.history.filter((h) => h.round !== 1 && h.round !== 2);
    const s = buildSnapshot(b);
    const v = summary.history.find((h) => h.round === 3)!.value;
    expect(v).toBe(v3);
    expect(s.playerGameweeks[1][id].price).toBe(v3); // backfilled from the first known price
    expect(s.playerGameweeks[2][id].price).toBe(v3);
    expect(v1).toBeGreaterThan(0);
  });

  it("every needed player has a price in every finished GW, and live flags are kept", () => {
    for (let gw = 1; gw <= 14; gw++) {
      for (const id of Object.keys(snap.players).map(Number)) {
        const pg = snap.playerGameweeks[gw][id];
        expect(pg.price).toBeGreaterThan(0);
        expect(typeof pg.canAutoSubOut).toBe("boolean");
      }
    }
  });
});
