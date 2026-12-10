// The real TreeSource.
//   1. POST /api/managers/:id            register / start the backfill (returns the status)
//   2. GET  /api/managers/:id            poll until status is "ready" (bounded, see below)
//   3. build(managerId)                  ONE GET /api/managers/:id/bundle + buildSnapshot + buildTree +
//                                        listDecisions, all in a Web Worker
//
// Polling is bounded because every poll is a Worker request and the Free plan allows 100k a day
// (security review M5): fast at first, every 15 s after the first minute, paused while the tab is
// hidden, and abandoned after about 3 minutes of waiting ("still collecting, check back later").

import { parseRetryAfter, readFailure } from "../../client/loadBundle";
import type { FetchLike } from "../../client/loadBundle";
import type { Decision, Route, Snapshot } from "../../engine/types";
import { toTreeData } from "../model";
import { BuildError } from "./buildInWorker";
import { TreeSourceError } from "./TreeSource";
import type { LoadOptions, TreeSource } from "./TreeSource";

/** Body of POST/GET /api/managers/:id (worker/api.ts statusBody). */
interface ManagerStatus {
  id: number;
  status: "pending" | "syncing" | "ready" | "error";
  error: string | null;
  progress: { have: number; need: number };
}

export interface BuildResult {
  snapshot: Snapshot;
  tree: { actual: Route; branches: Route[] };
  decisions: Decision[];
}

export interface ApiSourceDeps {
  /** Downloads the bundle (one request) and runs the engine, in a Web Worker. */
  build: (managerId: number, signal: AbortSignal) => Promise<BuildResult>;
  fetch?: FetchLike;
  /** First poll delay; grows by 1.3x up to maxPollMs. */
  pollMs?: number;
  maxPollMs?: number;
  /** Give up after this much time spent waiting (time in a hidden tab does not count). */
  maxWaitMs?: number;
  /** Once this much waiting is behind us, poll every slowPollMs instead. */
  slowAfterMs?: number;
  slowPollMs?: number;
  /** Resolves once the tab is visible (immediately if it already is). */
  whenVisible?: (signal: AbortSignal) => Promise<void>;
}

const BUSY = "FPLTree is busy right now. Try again in a few minutes.";
const STILL_COLLECTING = "Still collecting your season. Check back in a few minutes.";

/** Longest Retry-After we honour while polling; anything longer is shown to the user instead. */
const MAX_POLL_RETRY_AFTER_MS = 60_000;

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

interface HttpFacts {
  status: number;
  html?: boolean;
  retryAfterMs?: number | undefined;
  message?: string | undefined;
}

/** HTTP failure -> TreeSourceError. 429, 503 (capacity) and Cloudflare HTML errors (1027) are "busy". */
function fromHttp({ status, html, retryAfterMs, message }: HttpFacts): TreeSourceError {
  if (html || status === 429 || status === 503) {
    // Our own 429/503 bodies are friendly sentences (worker/api.ts); an HTML page never is.
    return new TreeSourceError("busy", !html && message ? message : BUSY, retryAfterMs);
  }
  if (status === 400) return new TreeSourceError("invalid-id", "That is not a valid team ID.");
  if (status === 404) return new TreeSourceError("not-found", "FPL has no team with that ID.");
  if (status === 409) return new TreeSourceError("still-collecting", STILL_COLLECTING);
  return new TreeSourceError("server", `Server answered ${status}.`);
}

function fromStatusError(message: string | null): TreeSourceError {
  // worker/ingest/sync.ts NOT_FOUND_MESSAGE: "FPL doesn't know this team ID. ..."
  if (message && /doesn.t know this team/i.test(message)) {
    return new TreeSourceError("not-found", "FPL has no team with that ID.");
  }
  return new TreeSourceError("server", "Collecting your season failed. Try again later.");
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Resolves when the page is visible. A hidden tab must not keep polling. */
function documentVisible(signal: AbortSignal): Promise<void> {
  if (typeof document === "undefined" || !document.hidden) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      document.removeEventListener("visibilitychange", onChange);
      signal.removeEventListener("abort", onAbort);
    };
    const onChange = () => {
      if (document.hidden) return;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException("Aborted", "AbortError"));
    };
    document.addEventListener("visibilitychange", onChange);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function createApiTreeSource({
  build,
  fetch: fetchImpl = (input, init) => fetch(input, init),
  pollMs = 1500,
  maxPollMs = 5000,
  maxWaitMs = 3 * 60_000,
  slowAfterMs = 60_000,
  slowPollMs = 15_000,
  whenVisible = documentVisible,
}: ApiSourceDeps): TreeSource {
  return {
    name: "api",
    async load(managerId: number, { signal, onPhase }: LoadOptions) {
      const f: FetchLike = (input, init) => fetchImpl(input, { ...init, signal });
      const status = async (init?: RequestInit): Promise<ManagerStatus> => {
        const res = await f(`/api/managers/${managerId}`, init);
        if (!res.ok && res.status !== 202) {
          const failure = await readFailure(res);
          throw fromHttp({
            status: res.status,
            html: failure.html,
            retryAfterMs: parseRetryAfter(res.headers.get("retry-after")),
            message: failure.message,
          });
        }
        return (await res.json()) as ManagerStatus;
      };
      try {
        onPhase({ phase: "checking" });
        let s = await status({ method: "POST" });
        let delay = pollMs;
        let waited = 0;
        let retryAfterMs: number | undefined;
        for (;;) {
          if (s.status === "ready") break;
          if (s.status === "error") throw fromStatusError(s.error);
          onPhase({ phase: "collecting", done: s.progress?.have ?? 0, total: s.progress?.need ?? 0 });
          if (waited >= maxWaitMs) throw new TreeSourceError("still-collecting", STILL_COLLECTING);

          const step = Math.max(waited >= slowAfterMs ? slowPollMs : delay, retryAfterMs ?? 0);
          retryAfterMs = undefined;
          await whenVisible(signal);
          await sleep(step, signal);
          waited += step;
          delay = Math.min(maxPollMs, Math.round(delay * 1.3));
          await whenVisible(signal); // the tab may have been hidden while we slept
          try {
            s = await status();
          } catch (e) {
            // "Try again in N seconds" while we are polling: do that, within the overall time cap.
            if (e instanceof TreeSourceError && e.code === "busy" && e.retryAfterMs !== undefined && e.retryAfterMs <= MAX_POLL_RETRY_AFTER_MS) {
              retryAfterMs = e.retryAfterMs;
              continue;
            }
            throw e;
          }
        }

        onPhase({ phase: "simulating" });
        let built: BuildResult;
        try {
          built = await build(managerId, signal);
        } catch (e) {
          if (isAbort(e) || signal.aborted) throw e;
          if (e instanceof BuildError && (e.status !== undefined || e.html)) {
            throw fromHttp({ status: e.status ?? 0, html: e.html, retryAfterMs: e.retryAfterMs, message: e.message });
          }
          throw new TreeSourceError("server", "Could not build your tree.");
        }
        const { snapshot, tree, decisions } = built;
        return toTreeData(snapshot, tree, decisions, false);
      } catch (e) {
        if (e instanceof TreeSourceError || isAbort(e) || signal.aborted) throw e;
        throw new TreeSourceError("network", "Could not reach the server.");
      }
    },
  };
}
