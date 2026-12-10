/** Season served by this deployment. R2 keys are prefixed with it (see storage/keys.ts). */
export const SEASON = "2026-27";

/** Largest team id accepted by the public API. FPL ids are well below this (about 1.3e7 in 2026). */
export const MAX_MANAGER_ID = 100_000_000;

/**
 * FPL fetches per queue/cron invocation. Workers Free allows 50 external subrequests and 10 ms CPU
 * per invocation. The 10 ms is the real limit: every fetch means a body copy, an R2 put and (for
 * small payloads) a JSON.parse, so we keep chunks small and re-enqueue the remainder. R2/D1/Queue
 * calls count against the separate "internal" allowance (1,000 on Free).
 */
export const FETCH_BUDGET = 4; // measured 2026-12-10: 8 fetches peaked at 19 ms CPU on Free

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
