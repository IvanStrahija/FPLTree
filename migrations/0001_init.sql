-- Index and status only (ADR 0004 "v1 simplification"). Raw FPL JSON and built Snapshots live in R2.

-- Known Managers. One row per (season, manager).
CREATE TABLE managers (
  id                INTEGER NOT NULL,
  season            TEXT    NOT NULL,                 -- e.g. '2026-27'
  status            TEXT    NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'syncing', 'ready', 'error')),
  error             TEXT,                             -- friendly message when status = 'error'
  first_seen_at     INTEGER NOT NULL,                 -- unix ms
  updated_at        INTEGER NOT NULL,                 -- unix ms of the last status change
  last_refreshed_at INTEGER,                          -- unix ms of the last completed sync
  last_gw_synced    INTEGER NOT NULL DEFAULT 0,       -- highest archived GW fully synced
  progress_have     INTEGER NOT NULL DEFAULT 0,       -- raw objects present
  progress_need     INTEGER NOT NULL DEFAULT 0,       -- raw objects needed (0 = not planned yet)
  player_ids        TEXT    NOT NULL DEFAULT '[]',    -- JSON number[]: playersNeeded() accumulated so far
  PRIMARY KEY (season, id)
);

CREATE INDEX managers_status ON managers (season, status);

-- Gameweeks whose shared data (event/{gw}/live) has been archived to R2.
CREATE TABLE gameweeks (
  season       TEXT    NOT NULL,
  id           INTEGER NOT NULL,                      -- GW number 1..38
  finished     INTEGER NOT NULL DEFAULT 0,            -- bootstrap events[].finished
  data_checked INTEGER NOT NULL DEFAULT 0,            -- bootstrap events[].data_checked
  archived_at  INTEGER,                               -- unix ms; NULL until live/{gw} is in R2
  PRIMARY KEY (season, id)
);
