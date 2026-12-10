import type { ComparisonWindow, Route } from "../../engine/types";

/** Sum of netPoints over the Comparison Window (same rule as engine windowTotal; kept local so the UI never imports engine runtime). */
export function windowTotal(route: Route, w: ComparisonWindow): number {
  let sum = 0;
  for (const g of route.gameweeks) if (g.gameweek >= w.from && g.gameweek <= w.to) sum += g.netPoints;
  return sum;
}

export const windowDelta = (route: Route, actual: Route, w: ComparisonWindow): number =>
  windowTotal(route, w) - windowTotal(actual, w);

export interface SeriesPoint {
  gw: number;
  /** Running total of netPoints from the window start. */
  value: number;
}

export function cumulativeSeries(route: Route, w: ComparisonWindow): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  let run = 0;
  for (const g of route.gameweeks) {
    if (g.gameweek < w.from || g.gameweek > w.to) continue;
    run += g.netPoints;
    out.push({ gw: g.gameweek, value: run });
  }
  return out;
}

export function deltaSeries(route: Route, actual: Route, w: ComparisonWindow): SeriesPoint[] {
  const a = cumulativeSeries(actual, w);
  return cumulativeSeries(route, w).map((p, i) => ({ gw: p.gw, value: p.value - a[i].value }));
}
