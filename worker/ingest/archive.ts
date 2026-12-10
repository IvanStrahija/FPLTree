// Shared GW data, fetched once for every Manager (ADR 0002 section 6). Runs from the cron trigger
// and from `archive` queue messages. Free-plan rules: at most FETCH_BUDGET FPL fetches per
// invocation, small JSON parsed (event-status, fixtures), big JSON (bootstrap, live) only moved as bytes.

import { BOOTSTRAP_MAX_AGE_MS, CONTINUE_DELAY_S, FETCH_BUDGET, FETCH_CONCURRENCY, SEASON } from "../config";
import { latestFinalGw, listArchivedGws, listRefreshableManagerIds, markGwArchived, markGwsFinal } from "../db";
import { fplBytes, fplSmallJson, mapPool } from "../fpl/get";
import { bootstrapKey, liveKey } from "../storage/keys";
import { putRaw } from "../storage/r2";
import type { IngestMessage } from "./messages";
import { bootstrapNeedsRefresh, finalCandidates, fixturesAllFinished, gwsToArchive, parseEventStatus } from "./plan";

export function sendIngest(env: Env, msg: IngestMessage, delaySeconds?: number) {
  return (env.INGEST as Queue<IngestMessage>).send(msg, delaySeconds ? { delaySeconds } : undefined);
}

/** Copy bootstrap-static (1.8 MB) into R2 as raw bytes, never parsed. Returns true if it was fetched. */
async function refreshBootstrap(env: Env, now: number, newlyFinal: boolean): Promise<boolean> {
  const key = bootstrapKey(SEASON);
  const head = await env.RAW.head(key);
  const fetchedAt = head?.customMetadata?.fetchedAt === undefined ? null : Number(head.customMetadata.fetchedAt);
  if (head && !bootstrapNeedsRefresh({ fetchedAt, now, maxAgeMs: BOOTSTRAP_MAX_AGE_MS, newlyFinal })) return false;
  await putRaw(env.RAW, key, await fplBytes("bootstrap-static/"), { fetchedAt: String(now) });
  return true;
}

export interface ArchiveResult {
  /** Latest GW known to be final (0 = none). */
  latestFinal: number;
  archived: number[];
  remaining: number;
}

/**
 * One archive pass, at most FETCH_BUDGET FPL fetches:
 *  1. event-status/ (+ fixtures?event=N for a candidate) decides whether a new GW is final;
 *  2. bootstrap-static is copied into R2 when a GW just became final or the copy is a day old;
 *  3. live data of final GWs not yet archived goes into R2 as raw bytes;
 *  4. more left: enqueue a `resume` continuation; all done: fan a refresh out to every Manager.
 */
export async function runArchive(env: Env, opts: { resume?: boolean } = {}, now = Date.now()): Promise<ArchiveResult> {
  let budget = FETCH_BUDGET;
  let latestFinal = await latestFinalGw(env.DB, SEASON);
  let newlyFinal = false;

  if (!opts.resume) {
    budget--;
    const status = parseEventStatus((await fplSmallJson("event-status/")).value);
    for (const gw of finalCandidates(status, latestFinal)) {
      if (budget <= 2) break; // keep one fetch for bootstrap
      budget--;
      if (fixturesAllFinished((await fplSmallJson(`fixtures/?event=${gw}`)).value)) {
        await markGwsFinal(env.DB, SEASON, gw);
        latestFinal = gw;
        newlyFinal = true;
        break;
      }
    }
    if (budget > 0 && (await refreshBootstrap(env, now, newlyFinal))) budget--;
  }

  const archivedBefore = new Set(await listArchivedGws(env.DB, SEASON));
  const todo = gwsToArchive(latestFinal, archivedBefore);
  const batch = todo.slice(0, Math.max(0, budget));

  const done: number[] = [];
  await mapPool(batch, FETCH_CONCURRENCY, async (gw) => {
    await putRaw(env.RAW, liveKey(SEASON, gw), await fplBytes(`event/${gw}/live/`), { archivedAt: String(now) });
    await markGwArchived(env.DB, SEASON, gw, Date.now());
    done.push(gw);
  });

  const remaining = todo.length - batch.length;
  if (remaining > 0) {
    await sendIngest(env, { t: "archive", resume: true }, CONTINUE_DELAY_S);
  } else if (done.length > 0) {
    await fanOutRefresh(env);
  }
  return { latestFinal, archived: done.sort((a, b) => a - b), remaining };
}

/** Enqueue a sync for every known (non-errored) Manager. Up to 100 messages per sendBatch. */
export async function fanOutRefresh(env: Env) {
  const ids = await listRefreshableManagerIds(env.DB, SEASON);
  for (let i = 0; i < ids.length; i += 100) {
    await (env.INGEST as Queue<IngestMessage>).sendBatch(
      ids.slice(i, i + 100).map((id) => ({ body: { t: "sync", id } as IngestMessage })),
    );
  }
}
