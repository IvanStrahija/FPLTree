// The seam between the UI and wherever its data comes from.
//
//   demo:  src/ui/demo  (real 2026/27 bundle run through the real engine in the browser)
//   real:  src/ui/source/apiSource.ts
//          POST /api/managers/:id -> poll GET /api/managers/:id -> GET /api/managers/:id/snapshot
//          -> engine buildTree() in a Web Worker.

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
  | "server";

export class TreeSourceError extends Error {
  readonly code: TreeErrorCode;
  constructor(code: TreeErrorCode, message: string) {
    super(message);
    this.name = "TreeSourceError";
    this.code = code;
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
