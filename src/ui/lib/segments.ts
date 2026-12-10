import type { GameweekId, PlayerId, Route, RouteGameweek } from "../../engine/types";

/** A run of GWs over which a Route kept the same Squad and played no chip: one pitch card on the canvas. */
export interface Segment {
  from: GameweekId;
  to: GameweekId;
  gws: RouteGameweek[];
}

const sameSet = (a: PlayerId[], b: PlayerId[]): boolean => {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((p) => s.has(p));
};

/** Split a Route (optionally only GWs in [from, to]) into Segments. A chip GW is always its own Segment. */
export function segmentsOf(route: Route, from = 1, to = Infinity): Segment[] {
  const segs: Segment[] = [];
  let prev: RouteGameweek | undefined;
  let cur: Segment | undefined;
  for (const g of route.gameweeks) {
    if (g.gameweek < from || g.gameweek > to) continue;
    if (cur && prev && !g.chip && !prev.chip && sameSet(g.squad, prev.squad)) {
      cur.to = g.gameweek;
      cur.gws.push(g);
    } else {
      cur = { from: g.gameweek, to: g.gameweek, gws: [g] };
      segs.push(cur);
    }
    prev = g;
  }
  return segs;
}

export const segmentPoints = (s: Segment): number => s.gws.reduce((sum, g) => sum + g.netPoints, 0);
export const segmentHits = (s: Segment): number => s.gws.reduce((sum, g) => sum + g.hitPoints, 0);
