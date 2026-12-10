// Single switch point between demo and real data.
//   ?demo=1        -> demo source (also enables its special test IDs); the landing link uses it
//   anything else  -> real API (every real team ID, so no real team can be shadowed by the demo)

import { demoTreeSource } from "../demo/demoSource";
import { buildInWorker } from "./buildInWorker";
import { createApiTreeSource } from "./apiSource";
import type { LoadOptions, TreeSource } from "./TreeSource";

const apiTreeSource = createApiTreeSource({ build: buildInWorker });

const wantsDemo = () => !!new URLSearchParams(window.location.search).get("demo");

export const treeSource: TreeSource = {
  name: "auto",
  load(managerId: number, options: LoadOptions) {
    return (wantsDemo() ? demoTreeSource : apiTreeSource).load(managerId, options);
  },
};
export type { LoadOptions, LoadPhase, TreeErrorCode, TreeSource } from "./TreeSource";
export { TreeSourceError } from "./TreeSource";
