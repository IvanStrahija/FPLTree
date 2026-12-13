// Hindsight Lenses on a Route (adr/GLOSSARY "Lens"). Pure; imports only engine TYPES.
// The engine precomputes every GW's lens result (RouteGameweek.lens); this just rewrites a Route with it.

import type { LensKey, Position, Route, RouteGameweek, ScoredPick } from "../../engine/types";

export type LensChoice = { bestCaptain: boolean; best11: boolean };

export function lensKey(c: LensChoice): LensKey | null {
  if (c.bestCaptain && c.best11) return "both";
  if (c.bestCaptain) return "captain";
  if (c.best11) return "xi";
  return null;
}

const POS_ORDER: Record<Position, number> = { GKP: 0, DEF: 1, MID: 2, FWD: 3 };

function lensGameweek(rg: RouteGameweek, key: LensKey, cumulativeBefore: number): RouteGameweek {
  const res = rg.lens[key];
  const scoring = new Set(res.scoring);
  const capMult = rg.chip === "3xc" ? 3 : 2;
  const reslot = key !== "captain";

  const picks: ScoredPick[] = rg.lineup.map((p) => ({
    ...p,
    multiplier: !scoring.has(p.player) ? 0 : p.player === res.captain ? capMult : 1,
    ...(reslot ? { autoSubbedIn: false, autoSubbedOut: false } : {}),
  }));

  let lineup = picks;
  if (reslot) {
    // Scoring players first, ordered GKP, DEF, MID, FWD (stable: existing relative order inside a position;
    // if a pick has no `position`, they just keep their existing relative order), then the bench.
    const rank = (p: ScoredPick) => (p.position ? POS_ORDER[p.position] : 0);
    const inXI = picks.filter((p) => p.multiplier > 0).sort((a, b) => rank(a) - rank(b) || a.slot - b.slot);
    const out = picks.filter((p) => p.multiplier === 0).sort((a, b) => a.slot - b.slot);
    lineup = [...inXI, ...out].map((p, i) => ({ ...p, slot: i + 1 }));
  }

  const grossPoints = res.grossPoints;
  const netPoints = grossPoints - rg.hitPoints;
  return {
    ...rg,
    lineup,
    effectiveCaptain: res.captain,
    grossPoints,
    netPoints,
    cumulativePoints: cumulativeBefore + netPoints,
    lensApplied: key,
  };
}

const cache = new WeakMap<Route, Map<LensKey, Route>>();

/** Returns a Route copy re-scored under the lens; returns the same object when the lens is off. */
export function applyLens(route: Route, choice: LensChoice): Route {
  const key = lensKey(choice);
  if (key === null) return route;
  let perRoute = cache.get(route);
  if (!perRoute) cache.set(route, (perRoute = new Map()));
  const hit = perRoute.get(key);
  if (hit) return hit;

  let running = 0;
  const gameweeks = route.gameweeks.map((rg) => {
    const out = lensGameweek(rg, key, running);
    running = out.cumulativePoints;
    return out;
  });
  const result: Route = { ...route, gameweeks, total: running };
  perRoute.set(key, result);
  return result;
}
