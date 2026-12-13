import { describe, expect, it } from "vitest";
import { simulate } from "./index";
import { DEFAULT_LINEUP, type GwSpec, makeSnapshot } from "./testing";
import type { PlayerId, Position, RouteGameweek, RouteKey, Snapshot } from "./types";

const KEY: RouteKey = { reverted: [], policy: "follow-slot" };

function run(spec: Omit<GwSpec, "gw">) {
  const snap = makeSnapshot({ gws: [{ gw: 1, ...spec }] });
  return { snap, gw: simulate(snap, KEY).gameweeks[0] };
}

// Default XI: GK1 | DEF 3 4 5 6 | MID 8 9 10 11 | FWD 13(C) 14(V); bench 2 7 12 15.
describe("Best Captain lens", () => {
  it("armband goes to the top scorer of the scoring XI", () => {
    const { gw } = run({ pts: { 9: 10, 13: 2, 14: 1, 3: 1 } });
    expect(gw.grossPoints).toBe(10 + 2 * 2 + 1 + 1);
    expect(gw.lens.captain.captain).toBe(9);
    expect(gw.lens.captain.grossPoints).toBe(10 * 2 + 2 + 1 + 1);
    expect(gw.lens.captain.scoring).toHaveLength(11);
  });

  it("ignores benched players (the XI after auto-subs only)", () => {
    const { gw } = run({ pts: { 7: 20, 9: 4 } });
    expect(gw.lens.captain.captain).toBe(9);
    expect(gw.lens.captain.scoring).not.toContain(7);
  });

  it("uses an auto-subbed-in player", () => {
    const { gw } = run({ pts: { 7: 20, 9: 4 }, mins: { 3: 0 } });
    expect(gw.lens.captain.captain).toBe(7);
    expect(gw.lens.captain.grossPoints).toBe(40 + 4);
  });

  it("triple captain triples", () => {
    const { gw } = run({ chip: "3xc", pts: { 9: 10, 13: 2 } });
    expect(gw.lens.captain.grossPoints).toBe(10 * 3 + 2);
  });

  it("bench boost: all 15 score, bench player can be captain", () => {
    const { gw } = run({ chip: "bboost", pts: { 7: 15, 9: 4 } });
    expect(gw.lens.captain.scoring).toHaveLength(15);
    expect(gw.lens.captain.captain).toBe(7);
    expect(gw.lens.captain.grossPoints).toBe(15 * 2 + 4);
  });

  it("nobody if the top scorer scored nothing positive", () => {
    const { gw } = run({ pts: {} });
    expect(gw.lens.captain).toMatchObject({ grossPoints: 0, captain: null });
  });
});

describe("Best 11 lens", () => {
  // 6 DEF, 4 MID, 3 FWD, 2 GKP.
  const LINEUP = [1, 3, 4, 5, 6, 7, 111, 8, 9, 10, 13, 2, 12, 14, 15];
  const POS = (ids: PlayerId[], snap: Snapshot, pos: Position) =>
    ids.filter((id) => snap.players[id].position === pos).length;

  it("respects formation maxima: 6 great defenders → only 5, one GK", () => {
    const pts: Record<number, number> = { 1: 6, 2: 6, 12: 1, 15: 1 };
    for (const d of [3, 4, 5, 6, 7, 111]) pts[d] = 10;
    const { snap, gw } = run({ lineup: LINEUP, pts });
    const s = gw.lens.xi.scoring;
    expect(s).toHaveLength(11);
    expect(POS(s, snap, "DEF")).toBe(5);
    expect(POS(s, snap, "GKP")).toBe(1);
    expect(gw.lens.xi.grossPoints).toBe(5 * 10 + 6 + 1 + 1);
  });

  it("no auto-subs: bench player who scored comes in without needing a sub", () => {
    const { gw } = run({ pts: { 7: 9, 12: 8 } });
    expect(gw.lens.xi.scoring).toContain(7);
    expect(gw.lens.xi.scoring).toContain(12);
  });

  it("captain bonus: keeps the manager's captain, switches to vice if captain not in XI / did not play", () => {
    // Captain 13 scored 1 but is outscored by FWD 15, 116 FWD? Only 3 FWD max: put 14,15 great, 13 poor.
    const lineup = [1, 3, 4, 5, 6, 8, 9, 10, 11, 13, 14, 2, 7, 12, 15];
    const a = run({ lineup, pts: { 13: 1, 14: 2, 15: 8 } }).gw;
    // XI keeps 13 (needs 3 FWD? max 3: 13,14,15 all fit), captain stays 13.
    expect(a.lens.xi.captain).toBe(13);
    const b = run({ lineup, pts: { 13: 0, 14: 5 }, mins: { 13: 0 } }).gw;
    expect(b.lens.xi.captain).toBe(14);
    expect(b.lens.xi.grossPoints).toBe(10);
  });

  it("drops a captain who would drag the total down (negative points)", () => {
    const { gw } = run({ pts: { 13: -4 } });
    // Options: keep C=13 (-8), or exclude him (best XI without 13/14 bonus). The latter wins.
    expect(gw.lens.xi.scoring).not.toContain(13);
    expect(gw.lens.xi.grossPoints).toBeGreaterThanOrEqual(gw.grossPoints);
  });

  it("bench boost: equals the real scoring", () => {
    const { gw } = run({ chip: "bboost", pts: { 7: 15, 9: 4, 13: 3 } });
    expect(gw.lens.xi.grossPoints).toBe(gw.grossPoints);
    expect(gw.lens.xi.scoring).toHaveLength(15);
    expect(gw.lens.xi.captain).toBe(gw.effectiveCaptain);
  });
});

describe("Both lens", () => {
  it("best raw XI with the armband on its top scorer", () => {
    const { gw } = run({ pts: { 7: 9, 12: 8, 9: 3, 2: 0 } });
    expect(gw.lens.both.captain).toBe(7);
    expect(gw.lens.both.grossPoints).toBe(9 * 2 + 8 + 3);
  });
  it("triple captain", () => {
    const { gw } = run({ chip: "3xc", pts: { 7: 9 } });
    expect(gw.lens.both.grossPoints).toBe(27);
  });
});

// ---------- brute force cross-check on random squads ----------

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function combos<T>(arr: T[], k: number, from = 0, cur: T[] = [], out: T[][] = []): T[][] {
  if (cur.length === k) {
    out.push([...cur]);
    return out;
  }
  for (let i = from; i < arr.length; i++) {
    cur.push(arr[i]);
    combos(arr, k, i + 1, cur, out);
    cur.pop();
  }
  return out;
}

function brute(snap: Snapshot, rg: RouteGameweek) {
  const rules = snap.rules;
  const gwData = snap.playerGameweeks[rg.gameweek];
  const pts = (id: number) => gwData[id].points;
  const dnp = (id: number) => gwData[id].minutes === 0;
  const mult = rg.chip === "3xc" ? 3 : 2;
  const ids = rg.lineup.map((p) => p.player);
  let xi = -Infinity;
  let both = -Infinity;
  for (const set of combos(ids, rules.startingSize)) {
    const counts = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
    for (const id of set) counts[snap.players[id].position]++;
    if ((Object.keys(counts) as Position[]).some((p) => counts[p] < rules.formation[p].min || counts[p] > rules.formation[p].max))
      continue;
    const sum = set.reduce((s, id) => s + pts(id), 0);
    const c = rg.captain;
    const v = rg.viceCaptain;
    const cap = c !== null && set.includes(c) && !dnp(c) ? c : v !== null && set.includes(v) && !dnp(v) ? v : null;
    xi = Math.max(xi, sum + (cap === null ? 0 : (mult - 1) * pts(cap)));
    both = Math.max(both, sum + (mult - 1) * Math.max(0, ...set.map(pts)));
  }
  return { xi, both };
}

describe("lenses vs brute force on random squads", () => {
  it("xi and both equal exhaustive search; invariants hold", () => {
    const rand = rng(12345);
    for (let n = 0; n < 150; n++) {
      const lineup = [...DEFAULT_LINEUP];
      // random same-formation swap pool: replace some players with pool players of the same position
      const pts: Record<number, number> = {};
      const mins: Record<number, number> = {};
      for (const id of [...lineup, 101, 111, 116]) {
        pts[id] = Math.floor(rand() * 16) - 2;
        if (rand() < 0.15) mins[id] = 0;
      }
      const xiIds = lineup.slice(0, 11);
      const captain = xiIds[Math.floor(rand() * 11)];
      let vice = xiIds[Math.floor(rand() * 11)];
      if (vice === captain) vice = xiIds[(xiIds.indexOf(vice) + 1) % 11];
      const r = rand();
      const chip = r < 0.15 ? "3xc" : r < 0.3 ? "bboost" : null;
      const snap = makeSnapshot({ gws: [{ gw: 1, lineup, captain, vice, pts, mins, chip }] });
      const rg = simulate(snap, KEY).gameweeks[0];
      const b = brute(snap, rg);
      if (chip !== "bboost") {
        expect(rg.lens.xi.grossPoints, `xi #${n}`).toBe(b.xi);
        expect(rg.lens.both.grossPoints, `both #${n}`).toBe(b.both);
        expect(rg.lens.xi.scoring).toHaveLength(11);
      }
      expect(rg.lens.xi.grossPoints).toBeGreaterThanOrEqual(rg.grossPoints);
      expect(rg.lens.captain.grossPoints).toBeGreaterThanOrEqual(rg.grossPoints);
      expect(rg.lens.both.grossPoints).toBeGreaterThanOrEqual(rg.lens.xi.grossPoints);
      expect(rg.lens.both.grossPoints).toBeGreaterThanOrEqual(rg.lens.captain.grossPoints);
    }
  });
});
