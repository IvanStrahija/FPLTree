-- Abuse caps (security review H1) and retryable GW fan-out (M1).

-- Daily budget of NEW Managers: one row per UTC day ('2026-12-10'), consumed atomically by POST.
CREATE TABLE budget (
  day TEXT    PRIMARY KEY,
  n   INTEGER NOT NULL
);

-- Last time somebody opened this Manager (POST, manifest or bundle read), unix ms, written at most once a
-- day. GW fan-out only refreshes Managers seen in the last 30 days. Existing rows start "seen now".
-- No index: the table is capped at about 1,000 rows, so the fan-out scan is cheap.
ALTER TABLE managers ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0;
UPDATE managers SET last_seen_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000;

-- Set when a refresh has been fanned out for an archived GW, so a failed fan-out is retried by the next
-- cron. GWs archived before this migration count as fanned out.
ALTER TABLE gameweeks ADD COLUMN fanned_out_at INTEGER;
UPDATE gameweeks SET fanned_out_at = archived_at WHERE archived_at IS NOT NULL;
