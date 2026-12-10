import { describe, expect, it } from "vitest";
import { simulate } from "./index";
import { type GwSpec, makeSnapshot } from "./testing";
import type { RouteKey } from "./types";

const KEY: RouteKey = { reverted: [], policy: "follow-slot" };

/** Score a single GW with the default squad. XI: 1 | 3 4 5 6 | 8 9 10 11 | 13(C) 14(V); bench: 2 7 12 15. */
function score(spec: Omit<GwSpec, "gw">) {
  const snap = makeSnapshot({ gws: [{ gw: 1, ...spec }] });
  return simulate(snap, KEY).gameweeks[0];
}
const mult = (gw: ReturnType<typeof score>, id: number) => gw.lineup.find((p) => p.player === id)!;

describe("auto-subs (FPL rules re-simulated)", () => {
  it("GK who did not play is replaced by the bench GK", () => {
    const gw = score({ pts: { 1: 2, 2: 3, 3: 1, 4: 1, 5: 1, 6: 1, 8: 1, 9: 1, 10: 1, 11: 1, 13: 1, 14: 1 }, mins: { 1: 0 } });
    expect(mult(gw, 2)).toMatchObject({ multiplier: 1, autoSubbedIn: true, slot: 1 });
    expect(mult(gw, 1)).toMatchObject({ multiplier: 0, autoSubbedOut: true, slot: 12 });
    // GK2 3 + 4 DEF + 4 MID + captain 13 (x2) + 14
    expect(gw.grossPoints).toBe(3 + 4 + 4 + 2 + 1);
  });

  it("outfield starter is replaced by the first bench outfielder who played (bench order)", () => {
    const gw = score({ pts: { 7: 5, 12: 4, 15: 6 }, mins: { 8: 0 } });
    expect(mult(gw, 7).autoSubbedIn).toBe(true); // bench order 2(GK) 7 12 15: DEF 7 is first outfield
    expect(mult(gw, 12).multiplier).toBe(0);
    expect(gw.grossPoints).toBe(5);
  });

  it("skips a bench player who did not play and takes the next one", () => {
    const gw = score({ pts: { 12: 4, 15: 6 }, mins: { 8: 0, 7: 0 } });
    expect(mult(gw, 7).multiplier).toBe(0);
    expect(mult(gw, 12).autoSubbedIn).toBe(true);
    expect(gw.grossPoints).toBe(4);
  });

  it("formation minimum blocks a sub: 3-4-3 with a DEF out cannot take a MID", () => {
    // XI 1 | 3 4 5 | 8 9 10 11 | 13 14 15; bench GK2, MID12, DEF7, DEF6
    const lineup = [1, 3, 4, 5, 8, 9, 10, 11, 13, 14, 15, 2, 12, 7, 6];
    const gw = score({ lineup, pts: { 7: 5, 12: 9 }, mins: { 3: 0 } });
    expect(mult(gw, 12).autoSubbedIn).toBe(false);
    expect(mult(gw, 7).autoSubbedIn).toBe(true);
    expect(gw.grossPoints).toBe(5);
  });

  it("formation maximum blocks a sub: 5 DEF already, a DEF cannot replace a MID", () => {
    // XI 1 | 3 4 5 6 7 | 8 9 10 | 13 14; bench GK2, DEF? none left: use pool DEF 111, then MID 12
    const lineup = [1, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 2, 111, 12, 15];
    const gw = score({ lineup, pts: { 111: 7, 12: 3 }, mins: { 8: 0 } });
    expect(mult(gw, 111).autoSubbedIn).toBe(false);
    expect(mult(gw, 12).autoSubbedIn).toBe(true);
    expect(gw.grossPoints).toBe(3);
  });

  it("the bench GK cannot replace an outfielder, nor an outfielder the GK", () => {
    const a = score({ pts: { 2: 8 }, mins: { 14: 0, 7: 0, 12: 0, 15: 0 } });
    expect(a.lineup.some((p) => p.autoSubbedIn)).toBe(false);
    const b = score({ pts: { 7: 8, 12: 8, 15: 8 }, mins: { 1: 0, 2: 0 } });
    expect(b.lineup.some((p) => p.autoSubbedIn)).toBe(false);
    expect(mult(b, 1).multiplier).toBe(1); // still "scoring" 0 points, nobody replaced him
  });

  it("captain did not play: vice-captain gets the multiplier", () => {
    const gw = score({ pts: { 13: 0, 14: 5 }, mins: { 13: 0 } });
    expect(gw.captain).toBe(13);
    expect(gw.effectiveCaptain).toBe(14);
    expect(mult(gw, 14).multiplier).toBe(2);
    expect(gw.grossPoints).toBe(10);
  });

  it("captain and vice-captain both blank: nobody gets the armband", () => {
    const gw = score({ pts: { 8: 3 }, mins: { 13: 0, 14: 0 } });
    expect(gw.effectiveCaptain).toBeNull();
    expect(gw.lineup.every((p) => p.multiplier <= 1)).toBe(true);
  });

  it("Bench Boost: all 15 score and there are no auto-subs", () => {
    const pts = { 1: 1, 3: 1, 4: 1, 5: 1, 6: 1, 8: 1, 9: 1, 10: 1, 11: 1, 13: 1, 14: 1, 2: 3, 7: 5, 12: 4, 15: 6 };
    const gw = score({ chip: "bboost", pts, mins: { 1: 0 } });
    expect(gw.lineup.filter((p) => p.multiplier > 0)).toHaveLength(15);
    expect(gw.lineup.some((p) => p.autoSubbedIn || p.autoSubbedOut)).toBe(false);
    expect(gw.grossPoints).toBe(10 + 2 /* captain x2 */ + 3 + 5 + 4 + 6);
  });

  it("Triple Captain triples the captain", () => {
    const gw = score({ chip: "3xc", pts: { 13: 4 } });
    expect(mult(gw, 13).multiplier).toBe(3);
    expect(gw.grossPoints).toBe(12);
  });
});
