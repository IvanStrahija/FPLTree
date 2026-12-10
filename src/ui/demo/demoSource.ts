// Demo TreeSource: real 2026/27 data for an anonymised Manager, run through the real pipeline
// (bundle -> buildSnapshot -> buildTree/listDecisions -> TreeData) on the main thread.
// Special team IDs exist only to reach the loading / error / empty states:
//   429 at capacity (the daily new-team limit)
//   1 empty tree, 202 "collecting" progress, 404 not found, 500 server error, 503 network error.

import { buildTree, listDecisions } from "../../engine";
import { buildSnapshot } from "../../snapshot";
import type { RawFplBundle } from "../../snapshot";
import { toTreeData } from "../model";
import type { TreeData } from "../model";
import { TreeSourceError } from "../source/TreeSource";
import type { LoadOptions, TreeSource } from "../source/TreeSource";

export const DEMO_BUNDLE_URL = "/demo/manager-a.bundle.json";

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

let bundleCache: Promise<RawFplBundle> | null = null;
function fetchBundle(signal: AbortSignal): Promise<RawFplBundle> {
  bundleCache ??= fetch(DEMO_BUNDLE_URL, { signal }).then((res) => {
    if (!res.ok) throw new TreeSourceError("server", `Demo data not found (${res.status}).`);
    return res.json() as Promise<RawFplBundle>;
  });
  bundleCache.catch(() => (bundleCache = null));
  return bundleCache;
}

export const demoTreeSource: TreeSource = {
  name: "demo",
  async load(managerId: number, { signal, onPhase }: LoadOptions): Promise<TreeData> {
    onPhase({ phase: "checking" });
    await wait(350, signal);
    if (managerId === 429) throw new TreeSourceError("busy", "FPLTree is at capacity for today, try again tomorrow");
    if (managerId === 404) throw new TreeSourceError("not-found", "FPL has no team with that ID.");
    if (managerId === 503) throw new TreeSourceError("network", "Could not reach the server.");
    if (managerId === 500) throw new TreeSourceError("server", "Something went wrong on our side.");
    if (managerId === 202) {
      for (let done = 2; done <= 14; done += 3) {
        onPhase({ phase: "collecting", done, total: 14 });
        await wait(700, signal);
      }
    }
    const bundle = await fetchBundle(signal);
    onPhase({ phase: "simulating" });
    await wait(0, signal);
    const snapshot = buildSnapshot(bundle);
    const tree = buildTree(snapshot);
    const decisions = listDecisions(snapshot);
    if (managerId === 1) return toTreeData(snapshot, { actual: tree.actual, branches: [] }, [], true);
    return toTreeData(snapshot, tree, decisions, true);
  },
};
