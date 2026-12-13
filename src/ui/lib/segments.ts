import type { GameweekId, Route, RouteGameweek } from "../../engine/types";

/**
 * One gameweek of a Route: one pitch card on the canvas or the phone timeline. Gameweeks are never merged, so
 * every card shows its own points, running total and captain. (`from` === `to`; kept as a span so a card can be
 * addressed by "the GW it covers".)
 */
export interface Segment {
  from: GameweekId;
  to: GameweekId;
  gws: RouteGameweek[];
}

/** One Segment per GW of a Route (optionally only GWs in [from, to]). */
export function segmentsOf(route: Route, from = 1, to = Infinity): Segment[] {
  return route.gameweeks
    .filter((g) => g.gameweek >= from && g.gameweek <= to)
    .map((g) => ({ from: g.gameweek, to: g.gameweek, gws: [g] }));
}

export const segmentPoints = (s: Segment): number => s.gws.reduce((sum, g) => sum + g.netPoints, 0);
export const segmentHits = (s: Segment): number => s.gws.reduce((sum, g) => sum + g.hitPoints, 0);
