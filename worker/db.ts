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
}

export async function getManager(db: D1Database, season: string, id: number): Promise<ManagerRow | null> {
  return db.prepare("SELECT * FROM managers WHERE season = ?1 AND id = ?2").bind(season, id).first<ManagerRow>();
}

/** Insert a Manager as `pending`. Returns true if it was new. */
export async function registerManager(db: D1Database, season: string, id: number, now: number): Promise<boolean> {
  const r = await db
    .prepare(
      "INSERT OR IGNORE INTO managers (id, season, status, first_seen_at, updated_at) VALUES (?1, ?2, 'pending', ?3, ?3)",
    )
    .bind(id, season, now)
    .run();
  return r.meta.changes === 1;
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

export async function setManagerError(db: D1Database, season: string, id: number, message: string, now: number) {
  await db
    .prepare("UPDATE managers SET status = 'error', error = ?3, updated_at = ?4 WHERE season = ?1 AND id = ?2")
    .bind(season, id, message, now)
    .run();
}

/** Record progress after a chunk. A pending Manager becomes syncing; ready/syncing keep their status. */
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
        "updated_at = CASE WHEN status IN ('pending', 'error') THEN ?6 ELSE updated_at END " +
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

/** Ids of Managers that should receive a refresh (everything but errored ones). */
export async function listRefreshableManagerIds(db: D1Database, season: string): Promise<number[]> {
  const r = await db
    .prepare("SELECT id FROM managers WHERE season = ?1 AND status != 'error' ORDER BY id")
    .bind(season)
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
