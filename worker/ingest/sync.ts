// Backfill / refresh one Manager, a bounded chunk per queue invocation.

import { playersNeeded } from "../../src/snapshot";
import { CONTINUE_DELAY_S, FETCH_BUDGET, FETCH_CONCURRENCY, MAX_ARCHIVE_WAITS, SEASON } from "../config";
import { getManager, listArchivedGws, markReady, saveProgress, setManagerError } from "../db";
import { FplNotFoundError, fplBytes, fplSmallJson, mapPool } from "../fpl/get";
import {
  elementSummaryKey,
  elementSummaryPrefix,
  entryKey,
  entryKindFromKey,
  entryPrefix,
  numberFromKey,
  picksKey,
  type EntryKind,
} from "../storage/keys";
import { getSmallJson, listAll, putRaw } from "../storage/r2";
import { sendIngest } from "./archive";
import { entryBytes } from "./entry";
import type { IngestMessage } from "./messages";
import { contiguousLatest, planManager, planNeedsInput, type FetchTask, type ManagerState } from "./plan";

export const NOT_FOUND_MESSAGE =
  "FPL doesn't know this team ID. Check the number (it's in the URL of your FPL points page) and try again.";

function fplPath(id: number, t: FetchTask): string {
  switch (t.kind) {
    case "entry":
      return `entry/${id}/`;
    case "history":
      return `entry/${id}/history/`;
    case "transfers":
      return `entry/${id}/transfers/`;
    case "picks":
      return `entry/${id}/event/${t.gw}/picks/`;
    case "element":
      return `element-summary/${t.id}/`;
  }
}

function r2Key(id: number, t: FetchTask): string {
  switch (t.kind) {
    case "picks":
      return picksKey(SEASON, id, t.gw);
    case "element":
      return elementSummaryKey(SEASON, t.id);
    default:
      return entryKey(SEASON, id, t.kind);
  }
}

/** entry/{id}/, entry/{id}/history/, entry/{id}/transfers/ (not picks): a 404 means a bad team id. */
export function isManagerRootPath(path: string): boolean {
  return /^entry\/\d+\/(history\/|transfers\/)?$/.test(path);
}

/** Extract GWs from history.current[].event. */
function playedGwsOf(history: unknown): number[] {
  const cur = (history as { current?: { event?: unknown }[] } | null)?.current;
  if (!Array.isArray(cur)) return [];
  return cur.map((r) => r.event).filter((e): e is number => typeof e === "number");
}

/**
 * Process one sync message. Throws on transient failures (the queue handler retries with backoff).
 * A 404 on the Manager's own entry endpoints is permanent: the Manager is marked `error`.
 */
export async function runSync(env: Env, msg: Extract<IngestMessage, { t: "sync" }>, now = Date.now()): Promise<void> {
  const id = msg.id;
  const row = await getManager(env.DB, SEASON, id);
  if (!row) return;

  // Only the gap-free prefix of archived GWs counts: a partial archive pass must not look complete.
  const latest = contiguousLatest(await listArchivedGws(env.DB, SEASON));
  const archivedGws = Array.from({ length: latest }, (_, i) => i + 1);
  if (latest === 0) {
    const waits = msg.waits ?? 0;
    if (waits >= MAX_ARCHIVE_WAITS) {
      await setManagerError(env.DB, SEASON, id, "No gameweek has finished yet, so there is nothing to show. Check back after GW1.", now);
      return;
    }
    await sendIngest(env, { t: "archive" });
    await sendIngest(env, { t: "sync", id, waits: waits + 1 }, 20);
    return;
  }

  // What's already in R2 for this Manager and the shared element-summaries (two lists).
  const own = await listAll(env.RAW, entryPrefix(SEASON, id));
  const topFetchedAt: ManagerState["topFetchedAt"] = {};
  const havePicks = new Set<number>();
  for (const o of own) {
    const kind = entryKindFromKey(o.key);
    if (kind) topFetchedAt[kind] = o.gw ?? 0;
    else if (o.key.includes("/picks/")) {
      const gw = numberFromKey(o.key);
      if (gw !== null) havePicks.add(gw);
    }
  }
  // The element-summary list is large (one object per player in the pool), so only read it once the
  // plan reaches the element phase.
  const loadElementFetchedAt = async () => {
    const m = new Map<number, number>();
    for (const o of await listAll(env.RAW, elementSummaryPrefix(SEASON))) {
      const pid = numberFromKey(o.key);
      if (pid !== null) m.set(pid, o.gw ?? 0);
    }
    return m;
  };

  const storedIds: number[] = JSON.parse(row.player_ids); // small: ids of the ~40 players a Manager used
  const playerIds = new Set(storedIds);
  const state: ManagerState = {
    latestArchivedGw: latest,
    archivedGws,
    topFetchedAt,
    playedGws: null,
    havePicks,
    playerIds: null,
    elementFetchedAt: new Map(),
  };

  let history: unknown = null;
  let budget = FETCH_BUDGET;
  let wrote = false;
  let plan = planManager(state);

  try {
    for (;;) {
      const needs = planNeedsInput(state);
      if (needs === "history") {
        history ??= await getSmallJson(env.RAW, entryKey(SEASON, id, "history"));
        state.playedGws = playedGwsOf(history);
        plan = planManager(state);
        continue;
      }
      if (needs === "playerIds") {
        state.playerIds = [...playerIds].sort((a, b) => a - b);
        state.elementFetchedAt = await loadElementFetchedAt();
        plan = planManager(state);
        continue;
      }
      plan = planManager(state);
      if (plan.tasks.length === 0 || budget <= 0) break;

      const batch = plan.tasks.slice(0, budget);
      budget -= batch.length;
      const fresh: { picks: Record<number, unknown>; transfers: unknown } = { picks: {}, transfers: null };
      await mapPool(batch, FETCH_CONCURRENCY, async (task) => {
        const path = fplPath(id, task);
        const meta = { gw: String(latest) };
        if (task.kind === "element") {
          // Up to 30 KB and needed only by the browser: copy the bytes, don't parse.
          await putRaw(env.RAW, r2Key(id, task), await fplBytes(path), meta);
          state.elementFetchedAt = new Map(state.elementFetchedAt).set(task.id, latest);
          return;
        }
        // entry, history, transfers, picks: under about 10 KB each. Parsed for sync planning and playersNeeded().
        const { bytes, value } = await fplSmallJson(path);
        // entry.json is stored whitelisted (worker/ingest/entry.ts); the rest verbatim.
        await putRaw(env.RAW, r2Key(id, task), task.kind === "entry" ? entryBytes(value) : bytes, meta);
        if (task.kind === "picks") {
          fresh.picks[task.gw] = value;
          state.havePicks = new Set(state.havePicks).add(task.gw);
        } else {
          const kind: EntryKind = task.kind;
          state.topFetchedAt[kind] = latest;
          if (kind === "history") {
            history = value;
            state.playedGws = playedGwsOf(history);
          }
          if (kind === "transfers") fresh.transfers = value;
        }
      });
      wrote = true;

      if (batch[0]?.kind === "picks" || fresh.transfers) {
        for (const pid of playersNeeded({
          bootstrap: null,
          entry: null,
          history: null,
          transfers: fresh.transfers,
          picks: fresh.picks,
          live: {},
        })) {
          playerIds.add(pid);
        }
        // Newly discovered players extend the element phase.
        if (state.playerIds) state.playerIds = [...playerIds].sort((a, b) => a - b);
      }
    }
  } catch (err) {
    if (err instanceof FplNotFoundError && isManagerRootPath(err.path)) {
      await setManagerError(env.DB, SEASON, id, NOT_FOUND_MESSAGE, Date.now());
      return;
    }
    // Keep what we learned so the retry resumes where this one stopped.
    if (wrote) await saveProgress(env.DB, SEASON, id, { have: plan.have, need: plan.need, playerIds: [...playerIds], now: Date.now() });
    throw err;
  }

  const ids = [...playerIds].sort((a, b) => a - b);
  if (plan.tasks.length === 0) {
    await saveProgress(env.DB, SEASON, id, { have: plan.need, need: plan.need, playerIds: ids, now: Date.now() });
    await markReady(env.DB, SEASON, id, { lastGw: latest, have: plan.need, need: plan.need, now: Date.now() });
    return;
  }
  await saveProgress(env.DB, SEASON, id, { have: plan.have, need: plan.need, playerIds: ids, now: Date.now() });
  await sendIngest(env, { t: "sync", id }, CONTINUE_DELAY_S);
}
