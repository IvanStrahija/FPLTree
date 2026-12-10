// The seam between the UI and wherever its data comes from.
//
//   demo:  src/ui/demo  (real 2026/27 bundle run through the real engine in the browser)
//   real:  src/ui/source/apiSource.ts
//          POST /api/managers/:id -> poll GET /api/managers/:id -> GET /api/managers/:id/bundle
//          (one response) -> engine buildTree() in a Web Worker.

import type { TreeData } from "../model";

export type LoadPhase =
  | { phase: "checking" }
  /** Backfill is running on the server: `done` of `total` finished GWs stored so far. */
  | { phase: "collecting"; done: number; total: number }
  | { phase: "simulating" };

export type TreeErrorCode =
  /** Not a positive integer. */
  | "invalid-id"
  /** FPL has no such entry. */
  | "not-found"
  | "network"
  | "server"
  /** The Worker is out of capacity (daily new-team budget, rate limit, Cloudflare 1027/HTML error). */
  | "busy"
  /** Polling gave up after about 3 minutes; the server keeps collecting. */
  | "still-collecting";

export class TreeSourceError extends Error {
  readonly code: TreeErrorCode;
  /** The server's Retry-After, if it sent one. */
  readonly retryAfterMs: number | undefined;
  constructor(code: TreeErrorCode, message: string, retryAfterMs?: number) {
    super(message);
    this.name = "TreeSourceError";
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

export interface LoadOptions {
  signal: AbortSignal;
  onPhase: (phase: LoadPhase) => void;
}

export interface TreeSource {
  readonly name: string;
  /** Resolves with the full tree, rejects with TreeSourceError (or AbortError when cancelled). */
  load(managerId: number, options: LoadOptions): Promise<TreeData>;
}
