import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PlayerId } from "../../engine/types";
import { useElementWidth } from "../hooks/useElementWidth";
import { useForkTree } from "../hooks/useForkTree";
import type { TreeView } from "../hooks/useTreeView";
import type { ForkNode } from "../lib/forks";
import { arrowSide, buildScreen, cardId, endId, resolveTrail, routeShortName, screenCards, targetForGw } from "../lib/verticalModel";
import type { ArrowSide, VScreen } from "../lib/verticalModel";
import { BranchesDrawer } from "./BranchesDrawer";
import { ShirtDefs } from "./Shirt";
import { VerticalScreen } from "./VerticalScreen";
import type { VCtx } from "./VerticalScreen";

/** After a programmatic scroll, ignore the observer for a moment so the bar doesn't flicker through every card. */
const SCROLL_LOCK_MS = 900;
/** The slide, in ms (kept in step with vertical.css). */
const SLIDE_MS = 340;

interface Entry {
  node: ForkNode;
  /** The side its arrow was on: the route slides in from there, and back out to it. */
  side: ArrowSide;
}
/** What is kept in history.state so the browser's back and forward buttons walk the trail. */
interface HistState {
  vtrail?: string[];
  vsides?: ArrowSide[];
}
interface Leaving {
  trail: Entry[];
  /** Where the leaving screen has to sit so it doesn't jump (new scroll - old scroll). */
  top: number;
  /** Slides out to this side. */
  to: ArrowSide;
}

const NONE_OPEN: ReadonlySet<string> = new Set();
const keyOf = (trail: Entry[]) => (trail.length === 0 ? "season" : trail[trail.length - 1].node.id);

interface Props {
  view: TreeView;
  gw: number | null;
  onGw: (gw: number | null) => void;
}

/**
 * The phone Story. Your season is one centred trunk read top to bottom with normal page scrolling. Branches are small
 * arrows (left = minus points, right = plus points); tapping one opens that route as its own column that slides in
 * from that side, with a breadcrumb back. Nothing of a branch is drawn until its arrow is tapped.
 */
export function VerticalStory({ view, gw, onGw }: Props) {
  const { data } = view;
  const { roots, childrenOf } = useForkTree(view);
  const [branchesOpen, setBranchesOpen] = useState(false);
  const [currentFrom, setCurrentFrom] = useState(1);
  const lockUntil = useRef(0);
  const scrolls = useRef(new Map<string, number>());
  const rootRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef<HTMLDivElement>(null);
  const { ref: colRef, width } = useElementWidth<HTMLDivElement>(340);

  // --- the trail of opened routes (empty = your season), restored from history.state after a reload ---
  const entriesFrom = useCallback(
    (st: HistState | null): Entry[] => {
      const ids = st?.vtrail ?? [];
      const nodes = resolveTrail(ids, roots, childrenOf);
      return nodes ? nodes.map((node, i) => ({ node, side: st?.vsides?.[i] ?? arrowSide(node.deltaParent) })) : [];
    },
    [roots, childrenOf],
  );
  const [trail, setTrail] = useState<Entry[]>(() => entriesFrom(window.history.state as HistState | null));
  const [enter, setEnter] = useState<ArrowSide | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const trailRef = useRef(trail);
  trailRef.current = trail;

  // GW / Season switched: the open routes are the same routes, carrying the other span's numbers
  useEffect(() => {
    setTrail((cur) => {
      if (cur.length === 0) return cur;
      const nodes = resolveTrail(cur.map((e) => e.node.id), roots, childrenOf);
      if (!nodes) return cur;
      if (nodes.every((n, i) => n === cur[i].node)) return cur;
      return nodes.map((node, i) => ({ node, side: cur[i].side }));
    });
  }, [roots, childrenOf]);

  const screenFor = useCallback((t: Entry[]): VScreen => buildScreen(data, t.at(-1)?.node ?? null, roots, childrenOf), [data, roots, childrenOf]);
  const screen = useMemo(() => screenFor(trail), [screenFor, trail]);
  const leavingScreen = useMemo(() => (leaving ? screenFor(leaving.trail) : null), [leaving, screenFor]);

  // --- slide from one screen to another, remembering where each one was scrolled to ---
  const navigate = useCallback(
    (next: Entry[], enterFrom: ArrowSide) => {
      const from = trailRef.current;
      const fromScroll = window.scrollY;
      scrolls.current.set(keyOf(from), fromScroll);
      const restore = scrolls.current.get(keyOf(next)) ?? 0;
      setLeaving({ trail: from, top: restore - fromScroll, to: enterFrom === "left" ? "right" : "left" });
      setEnter(enterFrom);
      setTrail(next);
      window.setTimeout(() => setLeaving(null), SLIDE_MS + 40);
    },
    [],
  );
  const restoreScroll = useRef<number | null>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    // the new screen is on the page now: put its scroll position back (top for a route you open)
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const y = restoreScroll.current ?? 0;
    window.scrollTo(0, y);
    // cards re-measure their column on mount and the page height settles a moment later: put it back again
    if (y === 0) return;
    const timers = [0, 60, 200].map((ms) => window.setTimeout(() => window.scrollTo(0, y), ms));
    return () => timers.forEach(window.clearTimeout);
  }, [trail]);
  const withRestore = (next: Entry[]) => {
    restoreScroll.current = scrolls.current.get(keyOf(next)) ?? 0;
  };

  const open = useCallback(
    (node: ForkNode, side: ArrowSide) => {
      const next = [...trailRef.current, { node, side }];
      const state: HistState = { vtrail: next.map((e) => e.node.id), vsides: next.map((e) => e.side) };
      window.history.pushState(state, "", window.location.href);
      restoreScroll.current = 0;
      navigate(next, side);
      onGw(null);
    },
    [navigate, onGw],
  );
  const back = useCallback(() => {
    if (trailRef.current.length === 0) return;
    // the history entry keeps the browser's back button and ours in step; popstate does the sliding
    if ((window.history.state as HistState | null)?.vtrail?.length) window.history.back();
    else {
      const next = trailRef.current.slice(0, -1);
      withRestore(next);
      navigate(next, trailRef.current.at(-1)!.side === "left" ? "right" : "left");
    }
  }, [navigate]);
  /** All the way out, to your season. */
  const home = useCallback(() => {
    const n = (window.history.state as HistState | null)?.vtrail?.length ?? 0;
    if (n > 0) window.history.go(-n);
    else {
      withRestore([]);
      navigate([], trailRef.current[0]?.side === "left" ? "right" : "left");
    }
  }, [navigate]);
  const openFromList = useCallback(
    (id: string) => {
      const node = roots.find((r) => r.id === id);
      if (node) open(node, arrowSide(node.deltaParent));
    },
    [roots, open],
  );

  useEffect(() => {
    const onPop = () => {
      const next = entriesFrom(window.history.state as HistState | null);
      const cur = trailRef.current;
      if (next.length === cur.length && next.every((e, i) => e.node.id === cur[i].node.id)) return;
      withRestore(next);
      if (next.length < cur.length) navigate(next, cur[next.length].side === "left" ? "right" : "left");
      else navigate(next, next.at(-1)?.side ?? "right");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [entriesFrom, navigate]);

  // The GW detail sheet needs to know the routes that are open.
  const { registerBranches } = view;
  useEffect(() => {
    const nodes = trail.map((e) => e.node).filter((n) => n.depth > 0);
    if (nodes.length > 0) registerBranches(nodes.map((n) => n.branch));
  }, [trail, registerBranches]);

  const actualSquadAt = useMemo(() => {
    const m = new Map<number, Set<PlayerId>>();
    for (const g of data.actual.gameweeks) m.set(g.gameweek, new Set(g.squad));
    return m;
  }, [data.actual]);
  const actualChipAt = useMemo(() => new Map(data.actual.gameweeks.map((g) => [g.gameweek, g.chip])), [data.actual]);
  const ctx: VCtx = { data, view, width: Math.max(240, width - 24), actualSquadAt, actualChipAt, onOpen: open };

  // --- the sticky bars: where you are on this route, and a GW pill for every gameweek ---
  useLayoutEffect(() => {
    const stick = stickRef.current;
    const root = rootRef.current;
    if (!stick || !root) return;
    const sync = () => root.style.setProperty("--vstick-h", `${stick.offsetHeight}px`);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(stick);
    return () => ro.disconnect();
  }, []);

  const scrollToEl = useCallback((id: string, behavior: ScrollBehavior = "smooth") => {
    lockUntil.current = Date.now() + SCROLL_LOCK_MS;
    document.getElementById(id)?.scrollIntoView({ behavior, block: "start" });
  }, []);
  const goToGw = useCallback(
    (g: number, behavior: ScrollBehavior = "smooth") => {
      const t = targetForGw(screen, g);
      lockUntil.current = Date.now() + SCROLL_LOCK_MS;
      if (t.kind === "card") {
        setCurrentFrom(t.card.seg.from);
        scrollToEl(cardId(screen.id, t.card.seg), behavior);
      } else if (t.kind === "top") window.scrollTo({ top: 0, behavior });
      else scrollToEl(endId(screen.id), behavior);
      onGw(g);
    },
    [screen, scrollToEl, onGw],
  );
  const cards = useMemo(() => screenCards(screen), [screen]);
  const step = (dir: -1 | 1) => {
    const cur = cards.findIndex((c) => c.seg.from === currentFrom);
    const next = Math.max(0, Math.min(cards.length - 1, (cur < 0 ? 0 : cur) + dir));
    goToGw(cards[next].seg.from);
  };

  // "Where you are" is the last card of this route that has scrolled up under the sticky bars. The observer fires
  // whenever a card crosses the visible area (at several steps), and we re-read the positions then.
  useEffect(() => {
    setCurrentFrom(screen.firstGw);
    const els = [...document.querySelectorAll<HTMLElement>(`[data-screen="${CSS.escape(screen.id)}"] [data-vt-card]`)];
    const update = () => {
      if (Date.now() < lockUntil.current) return;
      const line = 58 + (stickRef.current?.offsetHeight ?? 56) + 140;
      const passed = els.filter((c) => c.getBoundingClientRect().top <= line).at(-1) ?? els[0];
      if (passed) setCurrentFrom(Number(passed.dataset.vtCard));
    };
    const io = new IntersectionObserver(update, { rootMargin: `-${58 + (stickRef.current?.offsetHeight ?? 56)}px 0px 0px 0px`, threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] });
    els.forEach((c) => io.observe(c));
    update();
    return () => io.disconnect();
  }, [screen]);

  // arriving with &gw=N: land on that card (cards re-scale once the column width is measured and fonts arrive)
  const gwRef = useRef(gw);
  const goRef = useRef(goToGw);
  goRef.current = goToGw;
  useLayoutEffect(() => {
    const target = gwRef.current;
    if (target === null) return;
    const land = () => goRef.current(Math.min(target, data.latestGw), "auto");
    land();
    const timers = [120, 450, 1000].map((ms) => window.setTimeout(land, ms));
    return () => timers.forEach(window.clearTimeout);
  }, [data.latestGw]);

  const currentCard = cards.find((c) => c.seg.from === currentFrom) ?? cards[0];
  const activeGw = gw !== null && gw >= currentCard.seg.from && gw <= currentCard.seg.to ? gw : currentCard.seg.from;
  // a dot on the GWs where something changed (a connector sits before the card)
  const decisionGws = new Set(screen.blocks.flatMap((b) => (b.type === "bubble" ? [b.gw] : [])));
  const gws = Array.from({ length: data.latestGw }, (_, i) => i + 1);
  const pillsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = pillsRef.current?.querySelector<HTMLElement>(".is-on");
    const box = pillsRef.current;
    if (el && box) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [activeGw, screen.id]);

  const route = trail.at(-1) ?? null;
  const backName = trail.length > 1 ? routeShortName(trail[trail.length - 2].node) : "your season";

  return (
    <div className="vroot" ref={rootRef}>
      <ShirtDefs />
      <div className="vstick" ref={stickRef}>
        {route && (
          <div className={`vrbar vrbar--${route.node.deltaSeason < 0 ? "down" : route.node.deltaSeason > 0 ? "up" : "flat"}`}>
            <button type="button" className="vrbar__back" onClick={back}>
              <span aria-hidden>&larr;</span> Back to {backName}
            </button>
            {trail.length > 1 && (
              <button type="button" className="vrbar__home" onClick={home}>
                Back to your season
              </button>
            )}
          </div>
        )}
        <nav className="vnav" aria-label="Jump to a gameweek">
          <button type="button" className="vnav__step" onClick={() => step(-1)} aria-label="Previous gameweek">
            &lsaquo;
          </button>
          <div className="vnav__pills" ref={pillsRef} role="group" aria-label="Gameweeks">
            {gws.map((g) => {
              const inRoute = g >= screen.firstGw && g <= screen.lastGw;
              const inCurrent = currentCard.seg.from <= g && g <= currentCard.seg.to;
              return (
                <button
                  key={g}
                  type="button"
                  className={`vnav__pill${activeGw === g ? " is-on" : ""}${inCurrent && activeGw !== g ? " is-in" : ""}${decisionGws.has(g) ? " is-decision" : ""}${inRoute ? "" : " is-off"}`}
                  aria-pressed={activeGw === g}
                  aria-label={`Gameweek ${g}${decisionGws.has(g) ? ", something changed" : ""}${inRoute ? "" : g < screen.firstGw ? ", before this route" : ", after this route"}`}
                  onClick={() => goToGw(g)}
                >
                  {g}
                </button>
              );
            })}
          </div>
          <button type="button" className="vnav__step" onClick={() => step(1)} aria-label="Next gameweek">
            &rsaquo;
          </button>
          <button type="button" className="vnav__branches" onClick={() => setBranchesOpen(true)}>
            Branches
          </button>
        </nav>
      </div>

      <main className="vstage">
        {leaving && leavingScreen && (
          <div className={`vscreen vscreen--out-${leaving.to}`} style={{ top: leaving.top }} aria-hidden inert>
            <VerticalScreen screen={leavingScreen} ctx={ctx} />
          </div>
        )}
        <div key={screen.id} className={`vscreen${enter ? ` vscreen--in-${enter}` : ""}`} ref={colRef}>
          <VerticalScreen screen={screen} ctx={ctx} />
        </div>
      </main>

      {branchesOpen && (
        <BranchesDrawer nodes={roots} span={view.span} latestGw={data.latestGw} lensRoutes={view.lensRoutes} onLens={(id) => view.setLens(id === "captain" ? { ...view.lens, bestCaptain: !view.lens.bestCaptain } : { ...view.lens, best11: !view.lens.best11 })} open={NONE_OPEN} onPick={openFromList} onCollapseAll={() => undefined} onClose={() => setBranchesOpen(false)} />
      )}
    </div>
  );
}
