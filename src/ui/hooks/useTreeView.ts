import { useCallback, useMemo, useState } from "react";
import type { ComparisonWindow, GameweekId, ReplayPolicy, Route } from "../../engine/types";
import type { TreeData } from "../model";
import { ACTUAL_ID, buildBranches } from "../lib/routes";
import type { Branch, BranchKind } from "../lib/routes";
import { windowDelta, windowTotal } from "../lib/window";

export interface BranchRow {
  branch: Branch;
  total: number;
  delta: number;
}

export type ChartMode = "points" | "delta";
export interface DetailTarget {
  routeId: string;
  gw: GameweekId;
}

export const MAX_SELECTED = 4;
export const TOP_N_OPTIONS = [5, 10, 15, null] as const;

/** All interactive state of the tree screen, plus the derived rows every component reads. */
export function useTreeView(data: TreeData) {
  const [window, setWindowState] = useState<ComparisonWindow>({ from: 1, to: data.latestGw });
  const [policies, setPolicies] = useState<Record<ReplayPolicy, boolean>>({ "follow-slot": true, freeze: true });
  const [kinds, setKinds] = useState<Record<BranchKind, boolean>>({ transfer: true, "transfer-set": true, chip: true });
  const [topN, setTopN] = useState<number | null>(null);
  const [includeEarlier, setIncludeEarlier] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<GameweekId>>(new Set());
  const [selected, setSelected] = useState<string[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailTarget | null>(null);
  const [chartMode, setChartMode] = useState<ChartMode>("delta");

  const branches = useMemo(() => buildBranches(data), [data]);
  // Nested forks the story canvas simulates on demand: known to the GW detail panel, never listed in the Analyst view.
  const [extras, setExtras] = useState<Branch[]>([]);
  const registerBranches = useCallback((bs: Branch[]) => {
    setExtras((cur) => {
      const known = new Set(cur.map((b) => b.id));
      const add = bs.filter((b) => !known.has(b.id));
      return add.length > 0 ? [...cur, ...add] : cur;
    });
  }, []);
  const routes = useMemo(() => {
    const m = new Map<string, Route>([[ACTUAL_ID, data.actual]]);
    for (const b of branches) m.set(b.id, b.route);
    for (const b of extras) m.set(b.id, b.route);
    return m;
  }, [data, branches, extras]);
  const branchById = useMemo(() => new Map([...branches, ...extras].map((b) => [b.id, b])), [branches, extras]);

  const rows = useMemo<BranchRow[]>(
    () =>
      branches.map((branch) => ({
        branch,
        total: windowTotal(branch.route, window),
        delta: windowDelta(branch.route, data.actual, window),
      })),
    [branches, data.actual, window],
  );
  const rowById = useMemo(() => new Map(rows.map((r) => [r.branch.id, r])), [rows]);
  const actualTotal = useMemo(() => windowTotal(data.actual, window), [data.actual, window]);

  /** Rows that pass the filters (before collapse, which the tree applies per Decision Point). */
  const visibleRows = useMemo(() => {
    let list = rows.filter(({ branch: b }) => {
      if (!policies[b.policy] || !kinds[b.kind]) return false;
      if (b.startGw > window.to) return false;
      return b.startGw >= window.from || includeEarlier;
    });
    if (topN !== null) {
      const keep = new Set(
        [...list]
          .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
          .slice(0, topN)
          .map((r) => r.branch.id),
      );
      list = list.filter((r) => keep.has(r.branch.id) || selected.includes(r.branch.id));
    }
    return list;
  }, [rows, policies, kinds, window, includeEarlier, topN, selected]);

  const setWindow = useCallback((next: ComparisonWindow) => {
    const from = Math.max(1, Math.min(next.from, next.to));
    const to = Math.min(data.latestGw, Math.max(next.from, next.to));
    setWindowState({ from, to });
  }, [data.latestGw]);

  const select = useCallback((id: string, additive: boolean) => {
    setSelected((cur) => {
      if (additive) {
        if (cur.includes(id)) return cur.filter((x) => x !== id);
        return [...cur, id].slice(-MAX_SELECTED);
      }
      return cur.length === 1 && cur[0] === id ? [] : [id];
    });
  }, []);

  const deselect = useCallback((id: string) => setSelected((cur) => cur.filter((x) => x !== id)), []);

  const toggleCollapsed = useCallback((gw: GameweekId) => {
    setCollapsed((cur) => {
      const next = new Set(cur);
      if (next.has(gw)) next.delete(gw);
      else next.add(gw);
      return next;
    });
  }, []);

  const collapseAll = useCallback(() => setCollapsed(new Set(branches.map((b) => b.startGw))), [branches]);
  const expandAll = useCallback(() => setCollapsed(new Set()), []);

  const openGw = useCallback((routeId: string, gw: GameweekId, additive = false) => {
    setDetail({ routeId, gw });
    if (routeId !== ACTUAL_ID) {
      setSelected((cur) => (cur.includes(routeId) ? cur : additive ? [...cur, routeId].slice(-MAX_SELECTED) : [routeId]));
    }
  }, []);

  return {
    data,
    branches,
    routes,
    branchById,
    registerBranches,
    rows,
    rowById,
    visibleRows,
    actualTotal,
    window,
    setWindow,
    policies,
    setPolicies,
    kinds,
    setKinds,
    topN,
    setTopN,
    includeEarlier,
    setIncludeEarlier,
    collapsed,
    toggleCollapsed,
    collapseAll,
    expandAll,
    selected,
    select,
    deselect,
    clearSelection: useCallback(() => setSelected([]), []),
    hover,
    setHover,
    detail,
    setDetail,
    openGw,
    chartMode,
    setChartMode,
  };
}

export type TreeView = ReturnType<typeof useTreeView>;
