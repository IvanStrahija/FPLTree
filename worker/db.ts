// D1 access: index and status only. Raw data is in R2.

export type ManagerStatus = "pending" | "syncing" | "ready" | "error";

export interface ManagerRow {
  id: number;
  season: string;
  status: ManagerStatus;
  error: string | null;
  first_seen_at: number;
  updated_at: number;
  last_refreshed_at: number | null;
  last_gw_synced: number;
  progress_have: number;
  progress_need: number;
  player_ids: string;
  /** unix ms; touched at most once a day (see touchManager). GW fan-out skips Managers not seen for 30 days. */
  last_seen_at: number;
}

export async function getManager(db: D1Database, season: string, id: number): Promise<ManagerRow | null> {
  return db.prepare("SELECT * FROM managers WHERE season = ?1 AND id = ?2").bind(season, id).first<ManagerRow>();
}

/** UTC day key of the daily new-Manager budget, e.g. "2026-12-10". */
export const budgetDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/**
 * Take one slot of today's new-Manager budget, atomically (one statement). Returns false when the
 * daily budget is used up or the Manager table already holds `maxTotal` rows. Only call it for
 * UNKNOWN ids: known ids and reads never use the budget.
 */
export async function takeNewManagerSlot(
  db: D1Database,
  season: string,
  now: number,
  maxPerDay: number,
  maxTotal: number,
): Promise<boolean> {
  const r = await db
    .prepare(
      "INSERT INTO budget (day, n) SELECT ?1, 1 WHERE ?2 >= 1 AND (SELECT COUNT(*) FROM managers WHERE season = ?3) < ?4 " +
        "ON CONFLICT (day) DO UPDATE SET n = n + 1 WHERE n < ?2 RETURNING n",
    )
    .bind(budgetDay(now), maxPerDay, season, maxTotal)
    .all<{ n: number }>();
  return r.results.length === 1;
}

/** Give a slot back (the id turned out to be registered already, or the insert hit the total cap). */
export async function refundNewManagerSlot(db: D1Database, now: number) {
  await db.prepare("UPDATE budget SET n = n - 1 WHERE day = ?1 AND n > 0").bind(budgetDay(now)).run();
}

/**
 * Insert a Manager as `pending`. Returns true if it was inserted. False means it already existed
 * (a concurrent POST won) or the table holds `maxTotal` rows. The cap is checked in the same statement.
 */
export async function registerManager(
  db: D1Database,
  season: string,
  id: number,
  now: number,
  maxTotal: number,
): Promise<boolean> {
  const r = await db
    .prepare(
      "INSERT OR IGNORE INTO managers (id, season, status, first_seen_at, updated_at, last_seen_at) " +
        "SELECT ?1, ?2, 'pending', ?3, ?3, ?3 WHERE (SELECT COUNT(*) FROM managers WHERE season = ?2) < ?4",
    )
    .bind(id, season, now, maxTotal)
    .run();
  return r.meta.changes === 1;
}

/** Record that the Manager was opened. The caller skips this when `last_seen_at` is under a day old. */
export async function touchManager(db: D1Database, season: string, id: number, now: number) {
  await db.prepare("UPDATE managers SET last_seen_at = ?3 WHERE season = ?1 AND id = ?2").bind(season, id, now).run();
}

/** Move an errored Manager back to `pending` if its error is old enough. Returns true if it moved. */
export async function reopenErrored(
  db: D1Database,
  season: string,
  id: number,
  now: number,
  olderThanMs: number,
): Promise<boolean> {
  const r = await db
    .prepare(
      "UPDATE managers SET status = 'pending', error = NULL, updated_at = ?3 " +
        "WHERE season = ?1 AND id = ?2 AND status = 'error' AND updated_at <= ?4",
    )
    .bind(season, id, now, now - olderThanMs)
    .run();
  return r.meta.changes === 1;
}

/**
 * A `pending`/`syncing` Manager whose last progress is older than `olderThanMs` has probably lost its
 * queue message (a failed send, an exhausted queue). Stamp `updated_at` and return true so the caller
 * enqueues a fresh sync. The stamp also stops the next POST from enqueueing again straight away.
 */
export async function requeueStale(
  db: D1Database,
  season: string,
  id: number,
  now: number,
  olderThanMs: number,
): Promise<boolean> {
  const r = await db
    .prepare(
      "UPDATE managers SET updated_at = ?3 " +
        "WHERE season = ?1 AND id = ?2 AND status IN ('pending', 'syncing') AND updated_at <= ?4",
    )
    .bind(season, id, now, now - olderThanMs)
    .run();
  return r.meta.changes === 1;
}

/**
 * The queue refused the sync message after the Manager was registered or reopened. Mark it `error`
 * and immediately retryable (updated_at is backdated past the retry window) so the next POST starts
 * it again instead of leaving a stuck `pending` row.
 */
export async function markEnqueueFailed(db: D1Database, season: string, id: number, now: number, retryAfterMs: number) {
  await db
    .prepare("UPDATE managers SET status = 'error', error = ?3, updated_at = ?4 WHERE season = ?1 AND id = ?2")
    .bind(season, id, ENQUEUE_FAILED_MESSAGE, now - retryAfterMs)
    .run();
}

export const ENQUEUE_FAILED_MESSAGE = "Couldn't start collecting this team. Try again in a minute.";

export async function setManagerError(db: D1Database, season: string, id: number, message: string, now: number) {
  await db
    .prepare("UPDATE managers SET status = 'error', error = ?3, updated_at = ?4 WHERE season = ?1 AND id = ?2")
    .bind(season, id, message, now)
    .run();
}

/**
 * Record progress after a chunk. A pending Manager becomes syncing; ready/syncing keep their status.
 * Not-ready Managers also get updated_at = now: it is the heartbeat that requeueStale() looks at.
 */
export async function saveProgress(
  db: D1Database,
  season: string,
  id: number,
  p: { have: number; need: number; playerIds: readonly number[]; now: number },
) {
  await db
    .prepare(
      "UPDATE managers SET progress_have = ?3, progress_need = ?4, player_ids = ?5, " +
        "status = CASE WHEN status IN ('pending', 'error') THEN 'syncing' ELSE status END, " +
        "updated_at = CASE WHEN status != 'ready' THEN ?6 ELSE updated_at END " +
        "WHERE season = ?1 AND id = ?2",
    )
    .bind(season, id, p.have, p.need, JSON.stringify(p.playerIds), p.now)
    .run();
}

export async function markReady(
  db: D1Database,
  season: string,
  id: number,
  p: { lastGw: number; have: number; need: number; now: number },
) {
  await db
    .prepare(
      "UPDATE managers SET status = 'ready', error = NULL, last_gw_synced = ?3, last_refreshed_at = ?6, " +
        "progress_have = ?4, progress_need = ?5, updated_at = ?6 WHERE season = ?1 AND id = ?2",
    )
    .bind(season, id, p.lastGw, p.have, p.need, p.now)
    .run();
}

/** Ids of Managers that should receive a refresh: not errored, and opened since `seenSince` (unix ms). */
export async function listRefreshableManagerIds(db: D1Database, season: string, seenSince: number): Promise<number[]> {
  const r = await db
    .prepare("SELECT id FROM managers WHERE season = ?1 AND status != 'error' AND last_seen_at >= ?2 ORDER BY id")
    .bind(season, seenSince)
    .all<{ id: number }>();
  return r.results.map((x) => x.id);
}

export async function listArchivedGws(db: D1Database, season: string): Promise<number[]> {
  const r = await db
    .prepare("SELECT id FROM gameweeks WHERE season = ?1 AND archived_at IS NOT NULL ORDER BY id")
    .bind(season)
    .all<{ id: number }>();
  return r.results.map((x) => x.id);
}

/** Highest GW known to be final (0 = none). Every earlier GW is final too. */
export async function latestFinalGw(db: D1Database, season: string): Promise<number> {
  const r = await db
    .prepare("SELECT MAX(id) AS gw FROM gameweeks WHERE season = ?1 AND finished = 1")
    .bind(season)
    .first<{ gw: number | null }>();
  return r?.gw ?? 0;
}

/**
 * Record GWs 1..upTo as final in one batch (one internal call). Keeps archived_at. The
 * data_checked column from migration 0001 is no longer used (finality comes from event-status).
 */
export async function markGwsFinal(db: D1Database, season: string, upTo: number) {
  if (upTo < 1) return;
  const stmt = db.prepare(
    "INSERT INTO gameweeks (season, id, finished) VALUES (?1, ?2, 1) ON CONFLICT (season, id) DO UPDATE SET finished = 1",
  );
  await db.batch(Array.from({ length: upTo }, (_, i) => stmt.bind(season, i + 1)));
}

export async function markGwArchived(db: D1Database, season: string, gw: number, now: number) {
  await db
    .prepare("UPDATE gameweeks SET archived_at = ?3 WHERE season = ?1 AND id = ?2")
    .bind(season, gw, now)
    .run();
}

/** True when the newest archived GW has not been fanned out yet (a failed fan-out is retried by the next cron). */
export async function fanOutPending(db: D1Database, season: string): Promise<boolean> {
  const r = await db
    .prepare(
      "SELECT fanned_out_at FROM gameweeks WHERE season = ?1 AND archived_at IS NOT NULL ORDER BY id DESC LIMIT 1",
    )
    .bind(season)
    .first<{ fanned_out_at: number | null }>();
  return r !== null && r.fanned_out_at === null;
}

/** Record that a refresh was fanned out for every archived GW so far. */
export async function markFannedOut(db: D1Database, season: string, now: number) {
  await db
    .prepare(
      "UPDATE gameweeks SET fanned_out_at = ?2 WHERE season = ?1 AND archived_at IS NOT NULL AND fanned_out_at IS NULL",
    )
    .bind(season, now)
    .run();
}
