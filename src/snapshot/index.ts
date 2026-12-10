// Pure mapper: raw FPL API responses -> engine Snapshot. No I/O.
// Used by the Worker (worker/) after it has fetched/archived the raw responses, and by the fixture
// recorder (scripts/). CONTRACT: keep the signature stable.

/** Raw JSON exactly as returned by https://fantasy.premierleague.com/api/... (typed loosely on purpose). */
export interface RawFplBundle {
  /** bootstrap-static/ (may be trimmed to the needed players in fixtures). */
  bootstrap: unknown;
  /** entry/{id}/ */
  entry: unknown;
  /** entry/{id}/history/ */
  history: unknown;
  /** entry/{id}/transfers/ */
  transfers: unknown;
  /** entry/{id}/event/{gw}/picks/ keyed by gw */
  picks: Record<number, unknown>;
  /** event/{gw}/live/ keyed by gw (may be trimmed to the needed players) */
  live: Record<number, unknown>;
  /** element-summary/{playerId}/ keyed by player id, for every player in `Snapshot.players` */
  elementSummaries: Record<number, unknown>;
}

export { playersNeeded } from "./players-needed";
export { buildSnapshot } from "./build";
export { checkSquadConsistency } from "./consistency";
