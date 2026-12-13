import { useCallback, useMemo, useState } from "react";
import type { ComparisonWindow, GameweekId, ReplayPolicy, Route } from "../../engine/types";
import type { TreeData } from "../model";
import { ACTUAL_ID, buildBranches } from "../lib/routes";
import type { Branch, BranchKind } from "../lib/routes";
import { gwWindow, parseSpan, windowDelta, windowTotal } from "../lib/window";
import type { Span } from "../lib/window";
import { applyLens, lensKey } from "../lib/lens";
import type { LensChoice } from "../lib/lens";
import { LENS_ROUTES, lensParam, parseLens } from "../lib/lensUi";
import { routeFor } from "../lib/forks";
import { defaultWcGw, parseWc, pickKey, serializeWc, withPick } from "../lib/wildcardPick";
import type { WcPicks } from "../lib/wildcardPick";
import { wildcardPlanOf } from "../lib/wildcard";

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
export function useTreeView(realData: TreeData) {
  // Hindsight lenses (Best Captain / Best 11): every route, trunk included, is re-scored under the same lens, so all
  // deltas are lens vs lens. `data` is the lensed view of the season; `realData` is what you really played.
  const [lens, setLensState] = useState<LensChoice>(() => parseLens(new URLSearchParams(globalThis.location?.search ?? "").get("lens")));
  // Your own choice of Wildcard transfers (&wc=7:101,102): the default "No Wildcard" branch is swapped for that route.
  const [wcPicks, setWcPicksState] = useState<WcPicks>(() => parseWc(new URLSearchParams(globalThis.location?.search ?? "").get("wc")));
  const data = useMemo<TreeData>(() => {
    const hasPick = Object.keys(wcPicks).length > 0;
    if (lensKey(lens) === null && !hasPick) return realData;
    const branches = realData.branches.map((r) => {
      const gw = defaultWcGw(r);
      const ids = gw !== null ? wcPicks[gw] : undefined;
      // (same on-demand simulation the story canvas uses for nested forks)
      const base = ids ? routeFor(realData.snapshot, pickKey(r.key, ids)) : r;
      return applyLens(base, lens);
    });
    return { ...realData, actual: applyLens(realData.actual, lens), branches };
  }, [realData, lens, wcPicks]);
  /** Points the lens adds to your real trunk over the season so far. */
  const lensGain = data.actual.total - realData.actual.total;
  /** What each lens alone would add to your real season (always vs your real picks, whatever lens is on). */
  const lensRoutes = useMemo(
    () => LENS_ROUTES.map((r) => ({ ...r, gain: applyLens(realData.actual, r.lens).total - realData.actual.total, on: r.id === "captain" ? lens.bestCaptain : lens.best11 })),
    [realData, lens],
  );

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

  /** Which Wildcard's picker is open (its GW), or null. */
  const [picker, setPicker] = useState<GameweekId | null>(null);
  const setWcPick = useCallback(
    (gw: GameweekId, ids: readonly number[] | null) => {
      const def = realData.branches.map((r) => (defaultWcGw(r) === gw ? wildcardPlanOf(r, gw) : null)).find(Boolean);
      const defaultIds = def?.ranked?.filter((x) => x.picked).map((x) => x.transfer.playerIn) ?? [];
      setWcPicksState((cur) => {
        const next = ids === null ? Object.fromEntries(Object.entries(cur).filter(([k]) => Number(k) !== gw)) : withPick(cur, gw, ids, defaultIds);
        const url = new URL(globalThis.location.href);
        const v = serializeWc(next);
        if (v) url.searchParams.set("wc", v);
        else url.searchParams.delete("wc");
        globalThis.history.replaceState(globalThis.history.state, "", url);
        return next;
      });
      setExtras([]);
    },
    [realData],
  );

  const setLens = useCallback((next: LensChoice) => {
    setLensState(next);
    setExtras([]); // nested routes re-register (re-scored) as the canvas redraws
    const url = new URL(globalThis.location.href);
    const p = lensParam(next);
    if (p) url.searchParams.set("lens", p);
    else url.searchParams.delete("lens");
    globalThis.history.replaceState(globalThis.history.state, "", url);
  }, []);

  /** The same route with your real picks, for "real figure" notes next to a lensed number. */
  const realRoute = useCallback(
    (routeId: string): Route | undefined => {
      if (routeId === ACTUAL_ID) return realData.actual;
      const b = branchById.get(routeId);
      return b ? routeFor(realData.snapshot, b.route.key) : undefined;
    },
    [realData, branchById],
  );

  // What a branch's +/- counts. "gw": only the gameweek of its decision (the Comparison Window then only picks which
  // decisions to list). Lives in the URL as &span=gw; absent = season.
  const [span, setSpanState] = useState<Span>(() => parseSpan(new URLSearchParams(globalThis.location?.search ?? "").get("span")));
  const setSpan = useCallback((next: Span) => {
    setSpanState(next);
    const url = new URL(globalThis.location.href);
    if (next === "gw") url.searchParams.set("span", "gw");
    else url.searchParams.delete("span");
    // keep history.state: the phone Story stores its trail of opened routes there
    globalThis.history.replaceState(globalThis.history.state, "", url);
  }, []);

  const rows = useMemo<BranchRow[]>(
    () =>
      branches.map((branch) => {
        const w = span === "gw" ? gwWindow(branch.startGw) : window;
        return { branch, total: windowTotal(branch.route, w), delta: windowDelta(branch.route, data.actual, w) };
      }),
    [branches, data.actual, window, span],
  );
  const rowById = useMemo(() => new Map(rows.map((r) => [r.branch.id, r])), [rows]);
  const actualTotal = useMemo(() => windowTotal(data.actual, window), [data.actual, window]);

  /** Rows that pass the filters (before collapse, which the tree applies per Decision Point). */
  const visibleRows = useMemo(() => {
    let list = rows.filter(({ branch: b }) => {
      if (!policies[b.policy] || !kinds[b.kind]) return false;
      if (b.startGw > window.to) return false;
      // (a GW-only number has nothing to carry in from before the window, so "include earlier" doesn't apply)
      return b.startGw >= window.from || (includeEarlier && span === "season");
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
  }, [rows, policies, kinds, window, includeEarlier, span, topN, selected]);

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
    span,
    setSpan,
    lens,
    setLens,
    wcPicks,
    setWcPick,
    picker,
    openPicker: setPicker,
    lensGain,
    lensRoutes,
    realData,
    realRoute,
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
