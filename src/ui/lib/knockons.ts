// Why a branch scores what it scores: the later real transfers that could NOT be repeated on it.
// Under Follow-the-slot a branch keeps a player, so a later real transfer can become impossible (not enough money,
// or a 4th player from one club). Those skips are already in route.gameweeks[].transfersSkipped; this turns them
// into plain words.

import type { GameweekId, Route, SkipReason, Transfer } from "../../engine/types";
import type { TreeData } from "../model";
import { playerName } from "./routes";

export interface Blocked {
  gw: GameweekId;
  out: string;
  in: string;
  reason: SkipReason;
  /** "not enough money", "would be 4 ARS players", ... */
  why: string;
  /** "Tzolis → Rogers (not enough money)" */
  text: string;
}

export interface KnockOns {
  /** Blocked at the GW where the branch forks. */
  atFork: Blocked[];
  /** Blocked at later GWs. */
  later: Blocked[];
}

export const NO_KNOCK_ONS: KnockOns = { atFork: [], later: [] };

export function skipWhy(reason: SkipReason, transfer: Transfer, data: TreeData): string {
  switch (reason) {
    case "budget":
      return "not enough money";
    case "club-limit": {
      const club = data.clubs[data.players[transfer.playerIn]?.club]?.shortName ?? "one club";
      return `would be ${data.snapshot.rules.clubLimit + 1} ${club} players`;
    }
    case "already-owned":
      return "already had him";
    case "frozen":
      return "frozen";
    default:
      return "player not in squad";
  }
}

const skipKey = (t: Transfer) => `${t.gameweek}|${t.playerIn}|${t.time}`;

/** Skips on `route` that its parent route did not have (a nested fork inherits its parent's skips). */
export function newSkips(route: Route, parent: Route | null, data: TreeData): Blocked[] {
  const inherited = new Set(parent ? parent.gameweeks.flatMap((g) => g.transfersSkipped.map((s) => skipKey(s.transfer))) : []);
  const out: Blocked[] = [];
  for (const g of route.gameweeks) {
    // (a replaced Wildcard lists its skips in the plan, in words of its own)
    if (g.wildcardPlan) continue;
    for (const s of g.transfersSkipped) {
      if (inherited.has(skipKey(s.transfer))) continue;
      const why = skipWhy(s.reason, s.transfer, data);
      const o = playerName(data, s.transfer.playerOut);
      const i = playerName(data, s.transfer.playerIn);
      out.push({ gw: g.gameweek, out: o, in: i, reason: s.reason, why, text: `${o} \u2192 ${i} (${why})` });
    }
  }
  return out;
}

export function knockOns(route: Route, parent: Route | null, forkGw: GameweekId, data: TreeData): KnockOns {
  const all = newSkips(route, parent, data);
  return { atFork: all.filter((b) => b.gw === forkGw), later: all.filter((b) => b.gw !== forkGw) };
}

export const hasKnockOns = (k: KnockOns): boolean => k.atFork.length + k.later.length > 0;

/** "+2 later transfers blocked" */
export const laterSummary = (k: KnockOns): string | null =>
  k.later.length === 0 ? null : `+${k.later.length} later transfer${k.later.length === 1 ? "" : "s"} blocked`;
