// Module Web Worker: Manager id -> raw FPL files -> Snapshot -> tree + decisions, off the main thread.
//
// Data path: GET /api/managers/:id/manifest, then every /api/raw/* object (about 6 in parallel).
// Each raw request costs the Worker 0-1 ms CPU. The single-response bundle (GET .../bundle) was
// measured on the deployed Free-plan Worker at 21-22 ms CPU (over the 10 ms limit), because stitching
// ~70 R2 streams in JS is CPU-bound. It stays deployed and tested, but is opt-in (`useBundle`) until
// the shared objects are compacted (backlog). See adr/0004.

import { BundleError, fetchBundle, fetchManifest, loadRawBundle, ManifestError } from "../client/loadBundle";
import { buildTree, listDecisions } from "../engine";
import type { Decision, Route, Snapshot } from "../engine/types";
import { buildSnapshot } from "../snapshot";

export interface EngineRequest {
  managerId: number;
  /** Opt in to the single-response bundle endpoint (CPU-heavy on Free; see header). */
  useBundle?: boolean;
}
export interface EngineResult {
  snapshot: Snapshot;
  tree: { actual: Route; branches: Route[] };
  decisions: Decision[];
}
/** A failed bundle download keeps its HTTP facts so the UI can tell "busy" from "broken". */
export interface EngineFailure {
  error: string;
  status?: number;
  retryAfterMs?: number;
  html?: boolean;
}
export type EngineResponse = EngineResult | EngineFailure;

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<EngineRequest>) => void) | null;
  postMessage(msg: EngineResponse): void;
};

scope.onmessage = async (e) => {
  try {
    const bundle = e.data.useBundle
      ? await fetchBundle(e.data.managerId)
      : await loadRawBundle(await fetchManifest(e.data.managerId));
    const snapshot = buildSnapshot(bundle);
    const tree = buildTree(snapshot);
    const decisions = listDecisions(snapshot);
    scope.postMessage({ snapshot, tree, decisions });
  } catch (err) {
    if (err instanceof ManifestError) {
      scope.postMessage({ error: err.message, status: err.status });
    } else if (err instanceof BundleError) {
      scope.postMessage({ error: err.message, status: err.status, retryAfterMs: err.retryAfterMs, html: err.html });
    } else {
      scope.postMessage({ error: err instanceof Error ? err.message : String(err) });
    }
  }
};
