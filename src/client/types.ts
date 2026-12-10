/** What GET /api/managers/:id/manifest returns once a Manager is ready. Paths are same-origin URLs. */
export interface Manifest {
  status: "ready";
  season: string;
  /** Highest final GW the objects cover. */
  lastGw: number;
  objects: {
    bootstrap: string;
    entry: string;
    history: string;
    transfers: string;
    /** gw -> path, for every GW the Manager played up to lastGw. */
    picks: Record<number, string>;
    /** gw -> path, for the same GWs. */
    live: Record<number, string>;
    /** player id -> path, for every player in any picks/transfers (playersNeeded). */
    elementSummaries: Record<number, string>;
  };
}
