// Promise wrapper around engine.worker.ts. One short-lived worker per build; aborting terminates it.

import type { Manifest } from "../../client/loadBundle";
import type { EngineResponse, EngineResult } from "../engine.worker";

export function buildInWorker(manifest: Manifest, signal: AbortSignal): Promise<EngineResult> {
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
      if ("error" in e.data) reject(new Error(e.data.error));
      else resolve(e.data);
    };
    worker.onerror = (e) => {
      done();
      reject(new Error(e.message || "Engine worker failed"));
    };
    worker.postMessage({ manifest });
  });
}
