// Pure planning for ingestion: no I/O, unit-tested.

import { ENTRY_KINDS, type EntryKind } from "../storage/keys";

// ---------- GW finalisation (cron) ----------
// Finality comes from the tiny event-status/ (162 bytes) plus fixtures/?event=N (26 KB), never from
// bootstrap-static (1.8 MB, not parseable on the Free plan). See README "Free plan".

export interface EventStatusRow {
  event: number;
  bonus_added: boolean;
}

export interface EventStatus {
  rows: EventStatusRow[];
  /** `leagues` === "Updated" (league tables recomputed after the last matches). */
  leaguesUpdated: boolean;
}

/** Parse event-status/: {status:[{bonus_added,date,event,points}], leagues}. Malformed input yields no rows. */
export function parseEventStatus(payload: unknown): EventStatus {
  const p = payload as { status?: unknown; leagues?: unknown } | null;
  const rows: EventStatusRow[] = [];
  if (p && Array.isArray(p.status)) {
    for (const s of p.status) {
      const r = s as { event?: unknown; bonus_added?: unknown } | null;
      if (r && typeof r.event === "number") rows.push({ event: r.event, bonus_added: r.bonus_added === true });
    }
  }
  return { rows, leaguesUpdated: p?.leagues === "Updated" };
}

/**
 * GWs that might have become final, best candidate first, to be confirmed by fixtures?event=N:
 *  - E = the GW named by the status rows (the one being played or just finished);
 *  - E itself if every one of its rows has bonus_added and leagues are Updated;
 *  - E - 1 otherwise (E started, so the GW before it is over).
 * Anything not above `latestFinal` is already known and skipped. Empty rows mean "between GWs".
 */
export function finalCandidates(status: EventStatus, latestFinal: number): number[] {
  if (status.rows.length === 0) return [];
  const e = Math.max(...status.rows.map((r) => r.event));
  const done = status.leaguesUpdated && status.rows.filter((r) => r.event === e).every((r) => r.bonus_added);
  const out = done ? [e, e - 1] : [e - 1];
  return out.filter((gw) => gw >= 1 && gw > latestFinal);
}

/** fixtures?event=N: a non-empty list where every fixture is `finished` (bonus points confirmed). */
export function fixturesAllFinished(payload: unknown): boolean {
  return Array.isArray(payload) && payload.length > 0 && payload.every((f) => (f as { finished?: unknown } | null)?.finished === true);
}

/** Final GWs whose live data is not in R2 yet, ascending. All GWs up to `latestFinal` are final. */
export function gwsToArchive(latestFinal: number, archived: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (let gw = 1; gw <= latestFinal; gw++) if (!archived.has(gw)) out.push(gw);
  return out;
}

/** Highest GW g such that GW 1..g are all archived (0 = none). Gaps from a partial pass don't count. */
export function contiguousLatest(archived: readonly number[]): number {
  const set = new Set(archived);
  let g = 0;
  while (set.has(g + 1)) g++;
  return g;
}

/** Refresh bootstrap-static when missing, older than `maxAgeMs`, or a GW just became final. */
export function bootstrapNeedsRefresh(p: { fetchedAt: number | null; now: number; maxAgeMs: number; newlyFinal: boolean }): boolean {
  if (p.newlyFinal || p.fetchedAt === null || !Number.isFinite(p.fetchedAt)) return true;
  return p.now - p.fetchedAt >= p.maxAgeMs;
}

// ---------- What a Manager still needs (queue consumer) ----------

export type FetchTask =
  | { kind: EntryKind }
  | { kind: "picks"; gw: number }
  | { kind: "element"; id: number };

export interface ManagerState {
  /** Highest archived GW (0 = none). Objects fetched before it are stale for mutable endpoints. */
  latestArchivedGw: number;
  /** Archived GWs (live is in R2), any order. */
  archivedGws: readonly number[];
  /** entry/history/transfers: the latest archived GW at fetch time; absent = never fetched. */
  topFetchedAt: Partial<Record<EntryKind, number>>;
  /** GWs the Manager played (history.current[].event); null until history is known and fresh. */
  playedGws: readonly number[] | null;
  havePicks: ReadonlySet<number>;
  /** Players needed by playersNeeded() so far; null until picks and transfers are all present. */
  playerIds: readonly number[] | null;
  /** element-summary: latest archived GW at fetch time. */
  elementFetchedAt: ReadonlyMap<number, number>;
}

export interface Plan {
  /** Tasks of the earliest phase that still has work, in fetch order. Empty = Manager is complete. */
  tasks: FetchTask[];
  /** Objects present / needed overall, for progress display. */
  have: number;
  need: number;
}

/**
 * Phases run in order because each needs the previous one's data:
 *  1. entry, history, transfers (stale after every archived GW)
 *  2. picks for each played, archived GW (immutable, fetched once)
 *  3. element-summary for each needed player (shared; stale after every archived GW)
 */
export function planManager(s: ManagerState): Plan {
  const stale = (at: number | undefined) => at === undefined || at < s.latestArchivedGw;

  const top: FetchTask[] = ENTRY_KINDS.filter((k) => stale(s.topFetchedAt[k])).map((kind) => ({ kind }));
  const archived = new Set(s.archivedGws);
  const pickGws = (s.playedGws ?? []).filter((gw) => archived.has(gw)).sort((a, b) => a - b);
  const picks: FetchTask[] = pickGws.filter((gw) => !s.havePicks.has(gw)).map((gw) => ({ kind: "picks", gw }));
  const playerIds = s.playerIds ?? [];
  const elements: FetchTask[] = playerIds
    .filter((id) => stale(s.elementFetchedAt.get(id)))
    .map((id) => ({ kind: "element", id }));

  const need = ENTRY_KINDS.length + pickGws.length + playerIds.length;
  const missing = top.length + picks.length + elements.length;
  const have = Math.max(0, need - missing);

  if (top.length > 0) return { tasks: top, have, need };
  if (s.playedGws === null) return { tasks: [], have, need }; // history absent but not stale: caller must load it
  if (picks.length > 0) return { tasks: picks, have, need };
  if (s.playerIds === null) return { tasks: [], have, need }; // caller must derive playerIds
  return { tasks: elements, have, need };
}

/** True when planManager can make no further progress without caller-supplied data. */
export function planNeedsInput(s: ManagerState): "history" | "playerIds" | null {
  const stale = (at: number | undefined) => at === undefined || at < s.latestArchivedGw;
  if (ENTRY_KINDS.some((k) => stale(s.topFetchedAt[k]))) return null;
  if (s.playedGws === null) return "history";
  const archived = new Set(s.archivedGws);
  if (s.playedGws.some((gw) => archived.has(gw) && !s.havePicks.has(gw))) return null;
  if (s.playerIds === null) return "playerIds";
  return null;
}

// ---------- Retry ----------

/** Seconds to wait before redelivery after the `attempts`-th failed delivery (1-based), capped. */
export function backoffSeconds(attempts: number): number {
  return Math.min(30 * 2 ** Math.max(0, attempts - 1), 600);
}
