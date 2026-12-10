// The real TreeSource.
//   1. POST /api/managers/:id            register / start the backfill (returns the status)
//   2. GET  /api/managers/:id            poll until status is "ready"
//   3. GET  /api/managers/:id/manifest   list of raw objects in R2
//   4. build(manifest)                   download + buildSnapshot + buildTree + listDecisions (Web Worker)

import { ManifestError, fetchManifest } from "../../client/loadBundle";
import type { FetchLike, Manifest } from "../../client/loadBundle";
import type { Decision, Route, Snapshot } from "../../engine/types";
import { toTreeData } from "../model";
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
  /** Downloads the manifest's objects and runs the engine (in a Web Worker). */
  build: (manifest: Manifest, signal: AbortSignal) => Promise<BuildResult>;
  fetch?: FetchLike;
  /** First poll delay; grows by 1.3x up to maxPollMs. */
  pollMs?: number;
  maxPollMs?: number;
}

const RATE_LIMITED = "Too many requests, try again in a minute.";

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

function fromStatus(status: number): TreeSourceError {
  if (status === 400) return new TreeSourceError("invalid-id", "That is not a valid team ID.");
  if (status === 404) return new TreeSourceError("not-found", "FPL has no team with that ID.");
  if (status === 429) return new TreeSourceError("server", RATE_LIMITED);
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

export function createApiTreeSource({
  build,
  fetch: fetchImpl = (input, init) => fetch(input, init),
  pollMs = 1500,
  maxPollMs = 5000,
}: ApiSourceDeps): TreeSource {
  return {
    name: "api",
    async load(managerId: number, { signal, onPhase }: LoadOptions) {
      const f: FetchLike = (input, init) => fetchImpl(input, { ...init, signal });
      const status = async (init?: RequestInit): Promise<ManagerStatus> => {
        const res = await f(`/api/managers/${managerId}`, init);
        if (!res.ok && res.status !== 202) throw fromStatus(res.status);
        return (await res.json()) as ManagerStatus;
      };
      try {
        onPhase({ phase: "checking" });
        let s = await status({ method: "POST" });
        let delay = pollMs;
        for (;;) {
          if (s.status === "ready") break;
          if (s.status === "error") throw fromStatusError(s.error);
          onPhase({ phase: "collecting", done: s.progress?.have ?? 0, total: s.progress?.need ?? 0 });
          await sleep(delay, signal);
          delay = Math.min(maxPollMs, Math.round(delay * 1.3));
          s = await status();
        }

        let manifest: Manifest;
        try {
          manifest = await fetchManifest(managerId, f);
        } catch (e) {
          if (e instanceof ManifestError) throw fromStatus(e.status);
          throw e;
        }
        onPhase({ phase: "simulating" });
        let built: BuildResult;
        try {
          built = await build(manifest, signal);
        } catch (e) {
          if (isAbort(e) || signal.aborted) throw e;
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
