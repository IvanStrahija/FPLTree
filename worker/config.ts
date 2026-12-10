/** Season served by this deployment. R2 keys are prefixed with it (see storage/keys.ts). */
export const SEASON = "2026-27";

/** Largest team id accepted by the public API. FPL ids are about 1.3e7 in 2026: bump this per season. */
export const MAX_MANAGER_ID = 20_000_000;

/**
 * Abuse caps (security review H1). Registering an UNKNOWN id costs D1 writes, queue messages and
 * FPL fetches, all of which are small Free-plan allowances. Known ids and GETs never use the budget.
 * Both can be overridden for local testing with `wrangler dev --var DAILY_NEW_MANAGERS:2` (see api.ts).
 */
export const DAILY_NEW_MANAGERS = 100;
export const MAX_TOTAL_MANAGERS = 1000;

/** A Manager counts as active (and gets GW fan-out refreshes) if it was opened within this window. */
export const ACTIVE_WINDOW_MS = 30 * 24 * 60 * 60_000;

/** `last_seen_at` is written at most this often per Manager. */
export const SEEN_TOUCH_INTERVAL_MS = 24 * 60 * 60_000;

/** A `pending`/`syncing` Manager with no progress for this long is re-enqueued when it is POSTed again. */
export const STALE_SYNC_AFTER_MS = 3 * 60_000;

/** Largest FPL response we accept (bootstrap-static is about 1.8 MB). Bigger counts as a transient error. */
export const MAX_FPL_BODY_BYTES = 5 * 1024 * 1024;

/**
 * FPL fetches per queue/cron invocation. Workers Free allows 50 external subrequests and 10 ms CPU
 * per invocation. The 10 ms is the real limit: every fetch means a body copy, an R2 put and (for
 * small payloads) a JSON.parse, so we keep chunks small and re-enqueue the remainder. R2/D1/Queue
 * calls count against the separate "internal" allowance (1,000 on Free).
 */
export const FETCH_BUDGET = 3; // 4 fetches: 20% of queue runs measured 11-18 ms CPU on Free at launch (10 Dec); 8 peaked at 19 ms

/** Parallel FPL requests inside one invocation (platform cap is 6; we stay polite). */
export const FETCH_CONCURRENCY = 4;

/** Seconds before a continuation message runs, to space out FPL calls. */
export const CONTINUE_DELAY_S = 5;

/** bootstrap-static (1.8 MB, streamed to R2, never parsed) is refreshed at most this often, or when a GW becomes final. */
export const BOOTSTRAP_MAX_AGE_MS = 24 * 60 * 60_000;

/** Queue deliveries before a transient failure is recorded as a Manager error. Keep max_retries + 1. */
export const MAX_ATTEMPTS = 5;

/** An errored Manager can be retried by a new POST only after this long. */
export const ERROR_RETRY_AFTER_MS = 5 * 60_000;

/** Times a sync waits for the first GW archive before giving up. */
export const MAX_ARCHIVE_WAITS = 6;
