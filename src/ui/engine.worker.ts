// Module Web Worker: manifest -> raw bundle -> Snapshot -> tree + decisions, off the main thread.
// Manifest paths are absolute same-origin URLs (/api/raw/...), which fetch accepts inside a worker.

import { loadRawBundle } from "../client/loadBundle";
import type { Manifest } from "../client/loadBundle";
import { buildTree, listDecisions } from "../engine";
import type { Decision, Route, Snapshot } from "../engine/types";
import { buildSnapshot } from "../snapshot";

export interface EngineRequest {
  manifest: Manifest;
}
export interface EngineResult {
  snapshot: Snapshot;
  tree: { actual: Route; branches: Route[] };
  decisions: Decision[];
}
export type EngineResponse = EngineResult | { error: string };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<EngineRequest>) => void) | null;
  postMessage(msg: EngineResponse): void;
};

scope.onmessage = async (e) => {
  try {
    const bundle = await loadRawBundle(e.data.manifest);
    const snapshot = buildSnapshot(bundle);
    const tree = buildTree(snapshot);
    const decisions = listDecisions(snapshot);
    scope.postMessage({ snapshot, tree, decisions });
  } catch (err) {
    scope.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
