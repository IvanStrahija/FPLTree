// Scoring one route gameweek (adr/0003 §4): FPL auto-subs re-simulated on the chosen Lineup,
// vice-captain takeover, Bench Boost / Triple Captain. Points themselves are never re-derived:
// they come from event/{gw}/live total_points.

import type { ChipName, GameweekId, Pick, PlayerId, Position, ScoredPick, SeasonRules, Snapshot } from "./types";

export interface ScoredGameweek {
  lineup: ScoredPick[];
  captain: PlayerId | null;
  viceCaptain: PlayerId | null;
  effectiveCaptain: PlayerId | null;
  grossPoints: number;
}

function formationValid(counts: Record<Position, number>, rules: SeasonRules): boolean {
  for (const pos of Object.keys(rules.formation) as Position[]) {
    const { min, max } = rules.formation[pos];
    if (counts[pos] < min || counts[pos] > max) return false;
  }
  return true;
}

/**
 * @param chosen the 15 picks as the Manager chose them (slot 1..11 XI, 12..15 bench order), with
 *   captaincy flags. For counterfactual routes the players are already the route's own (stand-ins).
 * @param chip the chip actually in effect on this route this GW (null if none or reverted).
 */
export function scoreLineup(
  snapshot: Snapshot,
  gw: GameweekId,
  chosen: Pick[],
  chip: ChipName | null,
): ScoredGameweek {
  const rules = snapshot.rules;
  const gwData = snapshot.playerGameweeks[gw] ?? {};
  const pointsOf = (id: PlayerId) => gwData[id]?.points ?? 0;
  const posOf = (id: PlayerId) => snapshot.players[id].position;
  // "Did not play": the live flag if the API sent it, else minutes == 0 (blank/postponed also 0).
  const didNotPlay = (id: PlayerId) => {
    const p = gwData[id];
    return p ? (p.canAutoSubOut ?? p.minutes === 0) : true;
  };
  const canSubIn = (id: PlayerId) => {
    const p = gwData[id];
    return p ? (p.canAutoSubIn ?? p.minutes > 0) : false;
  };

  const sorted = [...chosen].sort((a, b) => a.slot - b.slot);
  const xi = sorted.slice(0, rules.startingSize);
  const bench = sorted.slice(rules.startingSize);

  const finalSlot = new Map<PlayerId, number>(sorted.map((p) => [p.player, p.slot]));
  const subbedIn = new Set<PlayerId>();
  const subbedOut = new Set<PlayerId>();
  const inXI = new Set<PlayerId>(xi.map((p) => p.player));

  if (chip !== "bboost") {
    const counts = { GKP: 0, DEF: 0, MID: 0, FWD: 0 } as Record<Position, number>;
    for (const p of xi) counts[posOf(p.player)]++;
    const used = new Set<PlayerId>();
    for (const starter of xi) {
      if (!didNotPlay(starter.player)) continue;
      const outPos = posOf(starter.player);
      for (const b of bench) {
        if (used.has(b.player) || !canSubIn(b.player)) continue;
        const inPos = posOf(b.player);
        // The goalkeeper can only be replaced by the other goalkeeper, and vice versa.
        if ((outPos === "GKP") !== (inPos === "GKP")) continue;
        const next = { ...counts };
        next[outPos] -= 1;
        next[inPos] += 1;
        if (!formationValid(next, rules)) continue;
        counts[outPos] = next[outPos];
        counts[inPos] = next[inPos];
        used.add(b.player);
        subbedIn.add(b.player);
        subbedOut.add(starter.player);
        inXI.delete(starter.player);
        inXI.add(b.player);
        finalSlot.set(b.player, starter.slot);
        finalSlot.set(starter.player, b.slot);
        break;
      }
    }
  }

  const scoring = (id: PlayerId) => (chip === "bboost" ? true : inXI.has(id));

  const cap = sorted.find((p) => p.isCaptain)?.player ?? null;
  const vice = sorted.find((p) => p.isViceCaptain)?.player ?? null;
  let effectiveCaptain: PlayerId | null = null;
  if (cap !== null && scoring(cap) && !didNotPlay(cap)) effectiveCaptain = cap;
  else if (vice !== null && scoring(vice) && !didNotPlay(vice)) effectiveCaptain = vice;
  const capMultiplier = chip === "3xc" ? 3 : 2;

  let grossPoints = 0;
  const lineup: ScoredPick[] = sorted.map((p) => {
    const multiplier = scoring(p.player) ? (p.player === effectiveCaptain ? capMultiplier : 1) : 0;
    const points = pointsOf(p.player);
    grossPoints += multiplier * points;
    return {
      player: p.player,
      slot: finalSlot.get(p.player)!,
      chosenSlot: p.slot,
      multiplier,
      points,
      autoSubbedIn: subbedIn.has(p.player),
      autoSubbedOut: subbedOut.has(p.player),
      position: posOf(p.player),
    };
  });
  lineup.sort((a, b) => a.slot - b.slot);

  return { lineup, captain: cap, viceCaptain: vice, effectiveCaptain, grossPoints };
}
