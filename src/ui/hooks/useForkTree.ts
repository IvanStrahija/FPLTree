import { useCallback, useMemo } from "react";
import { childForks, rootNodes } from "../lib/forks";
import type { ForkNode } from "../lib/forks";
import type { TreeView } from "./useTreeView";

/**
 * The branches off the trunk, and a cached way to ask for the forks of any branch (simulated lazily).
 * The numbers on the nodes follow the GW / Season switch; the simulated routes themselves are shared between both.
 */
export function useForkTree(view: TreeView) {
  const { data, span, lens } = view;
  const roots = useMemo(() => rootNodes(data, view.branches, span), [data, view.branches, span]);
  // (a fresh cache per span and lens: the cached nodes carry those numbers)
  const childCache = useMemo(() => new Map<string, ForkNode[]>(), [span, data]);
  const childrenOf = useCallback(
    (n: ForkNode) => {
      let kids = childCache.get(n.id);
      if (!kids) childCache.set(n.id, (kids = childForks(data, n, span, lens)));
      return kids;
    },
    [data, childCache, span, lens],
  );
  return { roots, childrenOf };
}
