import { useCallback, useMemo } from "react";
import { childForks, rootNodes } from "../lib/forks";
import type { ForkNode } from "../lib/forks";
import type { TreeView } from "./useTreeView";

/** The branches off the trunk, and a cached way to ask for the forks of any branch (simulated lazily). */
export function useForkTree(view: TreeView) {
  const { data } = view;
  const roots = useMemo(() => rootNodes(data, view.branches), [data, view.branches]);
  const childCache = useMemo(() => new Map<string, ForkNode[]>(), []);
  const childrenOf = useCallback(
    (n: ForkNode) => {
      let kids = childCache.get(n.id);
      if (!kids) childCache.set(n.id, (kids = childForks(data, n)));
      return kids;
    },
    [data, childCache],
  );
  return { roots, childrenOf };
}
