// Promise wrapper around engine.worker.ts. One short-lived worker per build; aborting terminates it.

import type { EngineFailure, EngineResponse, EngineResult } from "../engine.worker";

/** The worker could not build the tree. `status`/`html` are set when the bundle download itself failed. */
export class BuildError extends Error {
  readonly status: number | undefined;
  readonly retryAfterMs: number | undefined;
  readonly html: boolean;
  constructor(f: EngineFailure) {
    super(f.error);
    this.name = "BuildError";
    this.status = f.status;
    this.retryAfterMs = f.retryAfterMs;
    this.html = f.html === true;
  }
}

const RELOAD_KEY = "fpltree:reloaded-for-new-version-at";

/** Reloads the page at most once a minute (guarded via sessionStorage, so it can't loop). */
function reloadOnceForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false; // storage blocked: fall back to the normal error screen
  }
  location.reload();
  return true;
}

export function buildInWorker(managerId: number, signal: AbortSignal): Promise<EngineResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const worker = new Worker(new URL("../engine.worker.ts", import.meta.url), { type: "module" });
    const done = () => {
      signal.removeEventListener("abort", onAbort);
      worker.terminate();
    };
    const onAbort = () => {
      done();
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = (e: MessageEvent<EngineResponse>) => {
      done();
      if ("error" in e.data) reject(new BuildError(e.data));
      else resolve(e.data);
    };
    worker.onerror = (e) => {
      done();
      // Most likely cause: a deploy happened while this tab was open, so the old, content-hashed
      // worker chunk this page points at no longer exists (404). Reload once to pick up the new build.
      if (reloadOnceForNewVersion()) return;
      reject(new Error(e.message || "Engine worker failed"));
    };
    worker.postMessage({ managerId });
  });
}
