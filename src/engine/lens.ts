// Hindsight Lenses (adr/GLOSSARY "Lens"): re-score one route gameweek with the SAME squad, never a new
// Route. Best Captain = armband on the top scorer of the players who score. Best 11 = the best valid
// formation XI of the 15 (no auto-subs), real captain/vice rule kept. Both = best XI + best captain.

import type { ChipName, GameweekId, LensKey, LensResult, PlayerId, Position, SeasonRules, Snapshot } from "./types";
import type { ScoredGameweek } from "./scoring";

const POSITIONS: Position[] = ["GKP", "DEF", "MID", "FWD"];

interface Cand {
  id: PlayerId;
  pos: Position;
  pts: number;
  slot: number; // chosen slot, tie-break
}

/**
 * Best valid XI of `cands` by raw points; `forced` must be in it, `excluded` must not.
 * Per formation the best XI is the top-k of each position (forced first), so this is exact.
 */
function bestXI(
  cands: Cand[],
  rules: SeasonRules,
  forced: PlayerId | null,
  excluded: ReadonlySet<PlayerId>,
): { sum: number; ids: PlayerId[] } | null {
  const lists = {} as Record<Position, Cand[]>;
  const prefix = {} as Record<Position, number[]>;
  for (const pos of POSITIONS) {
    const pool = cands
      .filter((c) => c.pos === pos && !excluded.has(c.id))
      .sort((a, b) => b.pts - a.pts || a.slot - b.slot);
    const f = pool.findIndex((c) => c.id === forced);
    if (f > 0) pool.unshift(...pool.splice(f, 1));
    lists[pos] = pool;
    const pre = [0];
    for (const c of pool) pre.push(pre[pre.length - 1] + c.pts);
    prefix[pos] = pre;
  }
  const forcedPos = forced === null ? null : (cands.find((c) => c.id === forced)?.pos ?? null);
  if (forced !== null && (forcedPos === null || lists[forcedPos][0]?.id !== forced)) return null;

  const range = (pos: Position): [number, number] => [
    Math.max(rules.formation[pos].min, pos === forcedPos ? 1 : 0),
    Math.min(rules.formation[pos].max, lists[pos].length),
  ];
  const [g0, g1] = range("GKP");
  const [d0, d1] = range("DEF");
  const [m0, m1] = range("MID");
  const [f0, f1] = range("FWD");
  let best: { sum: number; k: number[] } | null = null;
  for (let g = g0; g <= g1; g++)
    for (let d = d0; d <= d1; d++)
      for (let m = m0; m <= m1; m++) {
        const f = rules.startingSize - g - d - m;
        if (f < f0 || f > f1) continue;
        const sum = prefix.GKP[g] + prefix.DEF[d] + prefix.MID[m] + prefix.FWD[f];
        if (!best || sum > best.sum) best = { sum, k: [g, d, m, f] };
      }
  if (!best) return null;
  const ids: PlayerId[] = [];
  POSITIONS.forEach((pos, i) => ids.push(...lists[pos].slice(0, best!.k[i]).map((c) => c.id)));
  return { sum: best.sum, ids };
}

export function computeLenses(
  snapshot: Snapshot,
  gw: GameweekId,
  scored: ScoredGameweek,
  chip: ChipName | null,
): Record<LensKey, LensResult> {
  const rules = snapshot.rules;
  const gwData = snapshot.playerGameweeks[gw] ?? {};
  // Same "did not play" rule as scoring.ts.
  const didNotPlay = (id: PlayerId) => {
    const p = gwData[id];
    return p ? (p.canAutoSubOut ?? p.minutes === 0) : true;
  };
  const mult = chip === "3xc" ? 3 : 2;
  const bench = chip === "bboost";

  const all: Cand[] = scored.lineup.map((p) => ({
    id: p.player,
    pos: snapshot.players[p.player].position,
    pts: p.points,
    slot: p.chosenSlot,
  }));
  const posOrder = (ids: PlayerId[]) => {
    const pos = new Map(all.map((c) => [c.id, POSITIONS.indexOf(c.pos)]));
    return [...ids].sort((a, b) => pos.get(a)! - pos.get(b)!);
  };
  const realScoring = scored.lineup.filter((p) => p.multiplier > 0).map((p) => p.player);

  /** Top scorer of `pool`; ties go to the real effective captain, then the lowest chosen slot. */
  const topScorer = (pool: Cand[]): Cand | null => {
    let top: Cand | null = null;
    for (const c of pool) {
      if (
        !top ||
        c.pts > top.pts ||
        (c.pts === top.pts &&
          ((c.id === scored.effectiveCaptain && top.id !== scored.effectiveCaptain) ||
            (top.id !== scored.effectiveCaptain && c.slot < top.slot)))
      )
        top = c;
    }
    return top;
  };
  const withBestCaptain = (pool: Cand[], ids: PlayerId[]): LensResult => {
    const set = new Set(ids);
    const top = topScorer(pool.filter((c) => set.has(c.id)));
    const sum = pool.filter((c) => set.has(c.id)).reduce((s, c) => s + c.pts, 0);
    if (!top || top.pts <= 0) return { grossPoints: sum, scoring: ids, captain: null };
    return { grossPoints: sum + (mult - 1) * top.pts, scoring: ids, captain: top.id };
  };

  const captain = withBestCaptain(all, posOrder(realScoring));

  let xi: LensResult;
  let both: LensResult;
  if (bench) {
    const ids = posOrder(all.map((c) => c.id));
    const c = scored.captain;
    const v = scored.viceCaptain;
    const cap = c !== null && !didNotPlay(c) ? c : v !== null && !didNotPlay(v) ? v : null;
    const sum = all.reduce((s, x) => s + x.pts, 0);
    const bonus = cap === null ? 0 : (mult - 1) * (all.find((x) => x.id === cap)?.pts ?? 0);
    xi = { grossPoints: sum + bonus, scoring: ids, captain: cap };
    both = withBestCaptain(all, ids);
  } else {
    const byId = new Map(all.map((c) => [c.id, c]));
    const c = scored.captain;
    const v = scored.viceCaptain;
    const cPlays = c !== null && byId.has(c) && !didNotPlay(c);
    const vPlays = v !== null && byId.has(v) && !didNotPlay(v);
    const found: { best: LensResult | null } = { best: null };
    const consider = (r: { sum: number; ids: PlayerId[] } | null, cap: PlayerId | null) => {
      if (!r) return;
      const gross = r.sum + (cap === null ? 0 : (mult - 1) * byId.get(cap)!.pts);
      if (!found.best || gross > found.best.grossPoints)
        found.best = { grossPoints: gross, scoring: posOrder(r.ids), captain: cap };
    };
    const none = new Set<PlayerId>();
    if (cPlays) consider(bestXI(all, rules, c, none), c);
    if (vPlays) consider(bestXI(all, rules, v, cPlays ? new Set([c!]) : none), v);
    const skip = new Set<PlayerId>();
    if (cPlays) skip.add(c!);
    if (vPlays) skip.add(v!);
    consider(bestXI(all, rules, null, skip), null);
    xi = found.best ?? { grossPoints: scored.grossPoints, scoring: posOrder(realScoring), captain: scored.effectiveCaptain };

    const top = topScorer(all);
    const forced = top && top.pts > 0 ? top.id : null;
    const r = bestXI(all, rules, forced, none);
    both = r
      ? {
          grossPoints: r.sum + (forced === null ? 0 : (mult - 1) * top!.pts),
          scoring: posOrder(r.ids),
          captain: forced,
        }
      : captain;
  }

  return { captain, xi, both };
}
