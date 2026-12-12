import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PlayerId } from "../../engine/types";
import { useElementWidth } from "../hooks/useElementWidth";
import { useForkTree } from "../hooks/useForkTree";
import type { TreeView } from "../hooks/useTreeView";
import type { ForkNode } from "../lib/forks";
import { fmtNum } from "../lib/format";
import { buildRouteView, buildVertical, collectBranches, trunkCardForGw, trunkCardId } from "../lib/verticalModel";
import type { VBlock } from "../lib/verticalModel";
import { BranchesDrawer } from "./BranchesDrawer";
import { ShirtDefs } from "./Shirt";
import { RouteBody, RouteHeader, VBlocks } from "./VerticalParts";
import type { VCtx } from "./VerticalParts";

/** After a programmatic scroll, ignore the observer for a moment so the bar doesn't flicker through every card. */
const SCROLL_LOCK_MS = 900;

interface Props {
  view: TreeView;
  gw: number | null;
  onGw: (gw: number | null) => void;
}

/** The phone Story: one thick trunk running down the page, branches as indented threads, normal page scrolling. */
export function VerticalStory({ view, gw, onGw }: Props) {
  const { data } = view;
  const { roots, childrenOf } = useForkTree(view);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [routes, setRoutes] = useState<ForkNode[]>([]);
  const [branchesOpen, setBranchesOpen] = useState(false);
  const [currentFrom, setCurrentFrom] = useState(1);
  const lockUntil = useRef(0);
  const { ref: colRef, width } = useElementWidth<HTMLDivElement>(340);

  const model = useMemo(() => buildVertical(data, roots, expanded, childrenOf), [data, roots, expanded, childrenOf]);
  const routeNode = routes.at(-1) ?? null;
  const routeBody = useMemo(() => (routeNode ? buildRouteView(data, routeNode, expanded, childrenOf) : null), [data, routeNode, expanded, childrenOf]);

  // The GW detail sheet needs to know the branches on screen (the page and the open route view).
  const { registerBranches } = view;
  useEffect(() => {
    const items = [...collectBranches(model.blocks), ...(routeBody ? collectBranches(routeBody.blocks) : [])];
    const nodes = [...items.map((b) => b.node), ...(routeNode ? [routeNode] : [])].filter((n) => n.depth > 0).map((n) => n.branch);
    if (nodes.length > 0) registerBranches(nodes);
  }, [model, routeBody, routeNode, registerBranches]);

  const actualSquadAt = useMemo(() => {
    const m = new Map<number, Set<PlayerId>>();
    for (const g of data.actual.gameweeks) m.set(g.gameweek, new Set(g.squad));
    return m;
  }, [data.actual]);
  const actualChipAt = useMemo(() => new Map(data.actual.gameweeks.map((g) => [g.gameweek, g.chip])), [data.actual]);

  const scrollToId = useCallback((id: string, behavior: ScrollBehavior = "smooth") => {
    lockUntil.current = Date.now() + SCROLL_LOCK_MS;
    document.getElementById(id)?.scrollIntoView({ behavior, block: "start" });
  }, []);

  const toggle = useCallback(
    (node: ForkNode) => {
      const wasOpen = expanded.has(node.id);
      setExpanded((cur) => {
        const next = new Set(cur);
        if (wasOpen) next.delete(node.id);
        else next.add(node.id);
        return next;
      });
      // Opening: show the top of the thread. Closing: back to where the branch sat.
      requestAnimationFrame(() => requestAnimationFrame(() => scrollToId(wasOpen ? `vg-${node.id}` : `vb-${node.id}`)));
    },
    [expanded, scrollToId],
  );
  const openRoute = useCallback((node: ForkNode) => setRoutes((r) => [...r, node]), []);

  const ctx: VCtx = { data, view, width: Math.max(220, width), actualSquadAt, actualChipAt, toggle, openRoute };

  // --- GW navigation: the bar highlights the card in view (IntersectionObserver) and scrolls to a tapped GW ---
  const segs = model.segments;
  useEffect(() => {
    const cards = [...document.querySelectorAll<HTMLElement>("[data-vt-card]")];
    // "Where you are" is the last trunk card that has scrolled up under the sticky bars. The observer fires whenever a
    // card crosses the visible area (at several steps), and we re-read the positions then.
    const update = () => {
      if (Date.now() < lockUntil.current) return;
      const passed = cards.filter((c) => c.getBoundingClientRect().top <= 230).at(-1) ?? cards[0];
      if (passed) setCurrentFrom(Number(passed.dataset.vtCard));
    };
    const io = new IntersectionObserver(update, { rootMargin: "-112px 0px 0px 0px", threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] });
    cards.forEach((c) => io.observe(c));
    update();
    return () => io.disconnect();
  }, [model]);

  const goToGw = useCallback(
    (g: number, behavior: ScrollBehavior = "smooth") => {
      const card = trunkCardForGw(model, g);
      setCurrentFrom(card.seg.from);
      scrollToId(trunkCardId(card.seg), behavior);
      onGw(g);
    },
    [model, scrollToId, onGw],
  );
  const step = (dir: -1 | 1) => {
    const cur = segs.findIndex((s) => s.from === currentFrom);
    const next = Math.max(0, Math.min(segs.length - 1, (cur < 0 ? 0 : cur) + dir));
    goToGw(segs[next].from);
  };

  // arriving with &gw=N: jump to that card (cards re-scale once the column width is measured and fonts arrive,
  // so land again a couple of times)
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

  const currentSeg = segs.find((s) => s.from === currentFrom) ?? segs[0];
  const activeGw = gw !== null && gw >= currentSeg.from && gw <= currentSeg.to ? gw : currentSeg.from;

  // --- the bar: previous/next decision, a pill per GW, the branches list ---
  const pillsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = pillsRef.current?.querySelector<HTMLElement>(".is-on");
    const box = pillsRef.current;
    if (el && box) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [activeGw]);
  const decisionGws = new Set(segs.map((s) => s.from));
  const gws = Array.from({ length: data.latestGw }, (_, i) => i + 1);

  // --- route view (level 3 and deeper) ---
  const opener = useRef<HTMLElement | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!routeNode) return;
    opener.current = (document.activeElement as HTMLElement) ?? null;
    document.documentElement.classList.add("has-modal");
    back.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setRoutes((r) => r.slice(0, -1));
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("has-modal");
    };
  }, [routeNode]);

  const pickFromList = (id: string) => {
    const node = roots.find((r) => r.id === id);
    if (!node) return;
    setRoutes([]);
    setExpanded((cur) => new Set(cur).add(id));
    requestAnimationFrame(() => requestAnimationFrame(() => scrollToId(`vb-${id}`)));
  };
  const trunkBlocks: VBlock[] = model.blocks;

  return (
    <>
      <ShirtDefs />
      <nav className="vnav" aria-label="Jump to a gameweek">
        <button type="button" className="vnav__step" onClick={() => step(-1)} aria-label="Previous decision">
          &lsaquo;
        </button>
        <div className="vnav__pills" ref={pillsRef} role="group" aria-label="Gameweeks">
          {gws.map((g) => (
            <button
              key={g}
              type="button"
              className={`vnav__pill${activeGw === g ? " is-on" : ""}${currentSeg.from <= g && g <= currentSeg.to && activeGw !== g ? " is-in" : ""}${decisionGws.has(g) ? " is-decision" : ""}`}
              aria-pressed={activeGw === g}
              aria-label={`Gameweek ${g}${decisionGws.has(g) ? ", you changed something" : ""}`}
              onClick={() => goToGw(g)}
            >
              {g}
            </button>
          ))}
        </div>
        <button type="button" className="vnav__step" onClick={() => step(1)} aria-label="Next decision">
          &rsaquo;
        </button>
        <button type="button" className="vnav__branches" onClick={() => setBranchesOpen(true)}>
          Branches
        </button>
      </nav>

      <main className="vt">
        <p className="vt__tag">
          <i /> Your season <span>the path you actually took</span>
        </p>
        <div className="vt__col" ref={colRef}>
          <VBlocks blocks={trunkBlocks} ctx={ctx} />
          <section className="vresult" aria-label="Where you ended">
            <span className="vresult__eyebrow">Where you ended</span>
            <b className="vresult__total">{fmtNum(data.actual.total)}</b>
            <span className="vresult__unit">points after GW{data.latestGw}</span>
            {roots.length > 0 && (
              <button type="button" className="btn vresult__all" onClick={() => setBranchesOpen(true)}>
                See every what-if
              </button>
            )}
          </section>
        </div>
      </main>

      {routeNode && routeBody && (
        <div className="vroute" role="dialog" aria-modal="true" aria-label={routeNode.label}>
          <header className="vroute__bar">
            <button ref={back} type="button" className="vroute__back" onClick={() => setRoutes((r) => r.slice(0, -1))}>
              &larr; Back
            </button>
            <span className="vroute__crumb">{routes.length > 1 ? `Route ${routes.length}` : "Route"}</span>
          </header>
          <div className="vroute__scroll">
            <RouteHeader node={routeNode} data={data} />
            <RouteBody node={routeNode} body={routeBody} ctx={{ ...ctx, width: Math.max(220, ctx.width + 24) }} />
          </div>
        </div>
      )}

      {branchesOpen && (
        <BranchesDrawer
          nodes={roots}
          open={expanded}
          onPick={pickFromList}
          onCollapseAll={() => setExpanded(new Set())}
          onClose={() => setBranchesOpen(false)}
        />
      )}
    </>
  );
}
