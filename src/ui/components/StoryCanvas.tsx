import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PlayerId } from "../../engine/types";
import { usePanZoom } from "../hooks/usePanZoom";
import type { TreeView } from "../hooks/useTreeView";
import { buildCanvas, columnIndexForGw, focusRectFor, TRUNK_H, TRUNK_W } from "../lib/canvasLayout";
import type { CardPos } from "../lib/canvasLayout";
import type { ForkNode } from "../lib/forks";
import { useForkTree } from "../hooks/useForkTree";
import { toneOf } from "../lib/format";
import { lensSummary } from "../lib/lensUi";
import { BranchesDrawer } from "./BranchesDrawer";
import { GwStrip } from "./GwStrip";
import { Minimap } from "./Minimap";
import { PitchCard } from "./PitchCard";
import { Shirt, ShirtDefs } from "./Shirt";
import { BranchLabel, EndTag, EndingsList, GhostCard, MergePill, OverlapNoteView, ResultCard, StoryBubble } from "./StoryBits";

interface Props {
  view: TreeView;
  /** Focused gameweek (from the URL), or null. */
  gw: number | null;
  onGw: (gw: number | null) => void;
}

export function StoryCanvas({ view, gw, onGw }: Props) {
  const { data } = view;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [hover, setHover] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [hint, setHint] = useState(true);
  /** On phones the zoom dock collapses to one small button so it never sits over a card. */
  const [dockOpen, setDockOpen] = useState(false);
  const pendingFocus = useRef<string | null>(null);
  const stepRef = useRef<(dir: -1 | 1) => void>(() => undefined);
  const { viewportRef, worldRef, view: viewRef, fitRect, zoomBy, subscribe, panToWorld, getSize } = usePanZoom({ onStep: (d) => stepRef.current(d) });
  const [branchesOpen, setBranchesOpen] = useState(false);
  const getView = useCallback(() => viewRef.current, [viewRef]);
  /** Space kept clear on the right for the zoom controls (they sit at the bottom instead on phones). */
  const safeRight = useCallback(() => ((viewportRef.current?.clientWidth ?? 1000) > 700 ? 84 : 0), [viewportRef]);
  /** The zoom dock is a bar along the bottom on phones; on desktop keep clear of the hint pill. */
  const safeBottom = useCallback(() => ((viewportRef.current?.clientWidth ?? 1000) > 700 ? 36 : 64), [viewportRef]);

  // Forks of an expanded branch are simulated lazily (engine simulate(), memoised) and cached per node.
  const { roots, childrenOf } = useForkTree(view);
  const layout = useMemo(() => buildCanvas(data, roots, expanded, childrenOf), [data, roots, expanded, childrenOf]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  // Let the GW detail panel know about the nested routes currently on the canvas.
  const { registerBranches } = view;
  useEffect(() => {
    const nested = layout.branches.filter((b) => b.depth > 0).map((b) => b.branch);
    if (nested.length > 0) registerBranches(nested);
  }, [layout, registerBranches]);

  const actualSquadAt = useMemo(() => {
    const m = new Map<number, Set<PlayerId>>();
    for (const g of data.actual.gameweeks) m.set(g.gameweek, new Set(g.squad));
    return m;
  }, [data.actual]);
  const actualChipAt = useMemo(() => new Map(data.actual.gameweeks.map((g) => [g.gameweek, g.chip])), [data.actual]);

  const start = useCallback(
    (animate: boolean) => {
      const narrow = (viewportRef.current?.clientWidth ?? 1000) < 600;
      fitRect(
        // (includes the "Your season" heading above the card, and stays below the GW strip and its lens note)
        { x: layoutRef.current.trunkCards[0].x, y: -TRUNK_H / 2 - 60, w: TRUNK_W, h: TRUNK_H + 60 },
        { pad: narrow ? 18 : 40, maxK: 1, align: "left", animate, safeRight: safeRight(), safeBottom: safeBottom(), safeTop: narrow ? 0 : 108 },
      );
    },
    [fitRect, viewportRef, safeRight, safeBottom],
  );

  /** Frame a gameweek: its trunk card, the previous card's edge, the connector and every branch forking there. */
  const focusGw = useCallback(
    (g: number, animate: boolean) => {
      const l = layoutRef.current;
      const idx = columnIndexForGw(l.columns.map((c) => c.seg), g);
      fitRect(focusRectFor(l, idx), { pad: 36, maxK: 1, minK: 0.42, anchorY: 0, animate, safeTop: (viewportRef.current?.clientWidth ?? 1000) > 700 ? 100 : 0, safeRight: safeRight(), safeBottom: safeBottom() });
    },
    [fitRect, safeRight, safeBottom],
  );

  // Initial view: a focused GW from the URL, otherwise the root card, readable.
  const started = useRef(false);
  useLayoutEffect(() => {
    if (started.current) return;
    started.current = true;
    if (gw !== null) focusGw(Math.min(gw, data.latestGw), false);
    else start(false);
  }, [gw, focusGw, start, data.latestGw]);

  // Later changes of the focused GW (strip, arrow keys, URL) animate there.
  useEffect(() => {
    if (gw !== null) setHint(false);
  }, [gw]);

  const lastGw = useRef(gw);
  useEffect(() => {
    if (lastGw.current === gw) return;
    lastGw.current = gw;
    if (gw !== null) focusGw(Math.min(gw, data.latestGw), true);
  }, [gw, focusGw, data.latestGw]);

  // Left/right arrows step from one gameweek (trunk card) to the next.
  stepRef.current = (dir) => {
    const l = layoutRef.current;
    const segs = l.columns.map((c) => c.seg);
    let cur: number;
    if (gw !== null) cur = columnIndexForGw(segs, gw);
    else {
      // no GW focused: step from the card being read, a third of the way across the screen
      const v = viewRef.current;
      const at = (getSize().w * 0.3 - v.x) / v.k;
      cur = l.columns.reduce((best, c, i) => (Math.abs(c.x + TRUNK_W / 2 - at) < Math.abs(l.columns[best].x + TRUNK_W / 2 - at) ? i : best), 0);
    }
    const next = Math.max(0, Math.min(segs.length - 1, cur + dir));
    onGw(segs[next].from);
  };

  const toggle = useCallback((id: string, focus: boolean) => {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else {
        next.add(id);
        if (focus) pendingFocus.current = id;
      }
      return next;
    });
    setActive(id);
  }, []);

  // After a branch expands, pan to its first cards.
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    pendingFocus.current = null;
    const b = layout.branches.find((x) => x.node.id === id);
    if (!b) return;
    const w = Math.min(b.bounds.w, TRUNK_W * 2 + 400);
    fitRect({ x: b.bounds.x, y: b.bounds.y, w, h: b.bounds.h }, { pad: 40, maxK: 1, minK: 0.5, align: "left", safeRight: safeRight(), safeBottom: safeBottom() });
  }, [layout, fitRect, safeRight, safeBottom]);

  const fitAll = () => {
    onGw(null);
    fitRect(layout.bounds, { pad: 40, maxK: 1, align: "center", safeRight: safeRight(), safeBottom: safeBottom() });
  };
  const pick = (id: string) => {
    setExpanded((cur) => new Set(cur).add(id));
    setActive(id);
    pendingFocus.current = id;
  };

  // The branch under the pointer (or the last one opened) and every ancestor up to the trunk stay lit; the rest fades.
  const focusId = hover ?? active;
  const chain = useMemo(() => {
    const ids = new Set<string>();
    const parent = new Map(layout.branches.map((b) => [b.node.id, b.parentId]));
    for (let id: string | null | undefined = focusId; id; id = parent.get(id)) ids.add(id);
    return ids;
  }, [layout, focusId]);
  const dim = (id: string) => focusId !== null && chain.size > 0 && !chain.has(id);

  const detail = view.detail;
  const isOpen = (c: CardPos) => detail?.routeId === c.routeId && detail.gw >= c.seg.from && detail.gw <= c.seg.to;
  const b = layout.bounds;
  const expandedBranches = layout.branches.filter((x) => x.expanded);
  const key = (bl: { node: ForkNode }) => bl.node.id;
  /** GWs where something happened (a transfer, a chip, or the return from a Free Hit): the dots in the strip. */
  const decisionGws = useMemo(() => new Set(layout.trunkBubbles.map((b) => b.gw)), [layout.trunkBubbles]);

  // (stable, so the 38 cards of a route don't re-render when something else on the canvas changes)
  const { openGw } = view;
  const openTrunkCard = useCallback((routeId: string, g: number) => openGw(routeId, g), [openGw]);
  const openBranchCard = useCallback(
    (routeId: string, g: number) => {
      setActive(routeId);
      openGw(routeId, g);
    },
    [openGw],
  );
  const branchCard = (c: CardPos) => {
    const missed = actualChipAt.get(c.seg.from);
    return (
      <PitchCard
        key={c.key}
        data={data}
        seg={c.seg}
        routeId={c.routeId}
        x={c.x}
        y={c.y}
        scale={c.scale}
        branch
        actualSquad={actualSquadAt.get(c.seg.from)}
        missedChip={missed && !c.seg.gws[0].chip ? missed : null}
        isOpen={isOpen(c)}
        onOpen={openBranchCard}
      />
    );
  };

  return (
    <div className="canvas">
      <ShirtDefs />
      <div
        ref={viewportRef}
        className="canvas__viewport"
        tabIndex={0}
        role="application"
        aria-label="Season canvas. Drag to pan, scroll to zoom, left and right arrows step between decision points."
        onPointerDown={() => setHint(false)}
        onWheel={() => setHint(false)}
      >
        <div ref={worldRef} className="canvas__world">
          <svg className="canvas__lines" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`} aria-hidden>
            {layout.branches.map((bl) => {
              const tone = toneOf(bl.delta);
              const lit = chain.has(bl.node.id);
              const ptone = bl.parentDelta === null ? "trunk" : toneOf(bl.parentDelta);
              return (
                <g key={key(bl)} data-side={bl.side} data-depth={bl.depth} data-label={bl.node.label} className={`ln-branch ln-branch--${tone}${lit ? " is-hover" : ""}${dim(bl.node.id) ? " is-dim" : ""}`}>
                  <path className="ln ln--fork" d={bl.forkPath} />
                  {bl.linePaths.map((d) => (
                    <path key={d} className="ln ln--row" d={d} />
                  ))}
                  {bl.mergePath && <path className="ln ln--row" d={bl.mergePath} />}
                  <circle className={`ln__junction ln__junction--${ptone}`} cx={bl.fork.x} cy={bl.fork.y0} r="8" />
                </g>
              );
            })}
            <path className="ln ln--trunk" d={layout.trunkPath} />
            {layout.arrows.map((a) => (
              <path key={a.x} className="ln__arrow" d={`M${a.x - 22} -17 L${a.x + 4} 0 L${a.x - 22} 17 Z`} />
            ))}
            <circle className="ln__root" cx={layout.startX} cy="0" r="11" />
          </svg>

          <p className="trunk-tag" style={{ left: 0, top: -TRUNK_H / 2 - 44 }}>
            <i /> Your season <span>the path you actually took</span>
          </p>

          {layout.trunkBubbles.map((bub) => (
            <StoryBubble key={bub.key} bubble={bub} />
          ))}
          {layout.trunkCards.map((c, i) => (
            <PitchCard
              key={c.key}
              data={data}
              seg={c.seg}
              routeId={c.routeId}
              x={c.x}
              y={c.y}
              scale={c.scale}
              root={i === 0}
              isOpen={isOpen(c)}
              onOpen={openTrunkCard}
            />
          ))}
          <ResultCard data={data} layout={layout} lens={view.lens} realTotal={view.realData.actual.total} />

          {layout.notes.map((n) => (
            <OverlapNoteView key={n.key} x={n.x} y={n.y} count={n.count} />
          ))}
          {layout.branches.map((bl) =>
            bl.expanded ? null : (
              <GhostCard
                key={key(bl)}
                b={bl}
                data={data}
                hovered={hover === key(bl)}
                dim={dim(bl.node.id)}
                onToggle={() => toggle(key(bl), true)}
                onPick={() => view.openPicker(bl.node.startGw)}
                onHover={(on) => setHover(on ? key(bl) : null)}
              />
            ),
          )}
          {expandedBranches.map((bl) => (
            <div key={key(bl)} className={`canvas__row${dim(bl.node.id) ? " is-dim" : ""}${chain.has(bl.node.id) && focusId !== null ? " is-lit" : ""}`}>
              <BranchLabel b={bl} data={data} dim={false} onPick={() => view.openPicker(bl.node.startGw)} onToggle={() => toggle(key(bl), false)} onHover={(on) => setHover(on ? key(bl) : null)} />
              {bl.bubbles.map((bub) => (
                <StoryBubble key={bub.key} bubble={bub} branch />
              ))}
              {bl.cards.map((c) => branchCard(c))}
              {bl.mergePill && <MergePill x={bl.mergePill.x} y={bl.mergePill.y} gw={bl.mergePill.gw} tone={toneOf(bl.delta)} />}
              {bl.endTag && <EndTag x={bl.endTag.x} y={bl.endTag.y} b={bl} data={data} />}
            </div>
          ))}
          <EndingsList data={data} layout={layout} hover={hover} onHover={setHover} onPick={pick} />
        </div>
      </div>

      <GwStrip
        latestGw={data.latestGw}
        decisionGws={decisionGws}
        active={gw}
        onPick={(g) => onGw(g)}
        onStep={(d) => stepRef.current(d)}
        onBranches={() => setBranchesOpen(true)}
        span={view.span}
        onSpan={view.setSpan}
        lens={view.lens}
        onLens={view.setLens}
        lensNote={lensSummary(view.lens, view.lensGain)}
      />
      <Minimap layout={layout} subscribe={subscribe} getView={getView} getSize={getSize} onCenter={(w) => panToWorld(w, false)} />
      {branchesOpen && (
        <BranchesDrawer
          nodes={roots}
          span={view.span}
          latestGw={data.latestGw}
          lensRoutes={view.lensRoutes}
          onLens={(id) => view.setLens(id === "captain" ? { ...view.lens, bestCaptain: !view.lens.bestCaptain } : { ...view.lens, best11: !view.lens.best11 })}
          open={expanded}
          onPick={pick}
          onCollapseAll={() => {
            setExpanded(new Set());
            setActive(null);
          }}
          onClose={() => setBranchesOpen(false)}
        />
      )}

      <div className={`canvas__hint${hint ? "" : " is-gone"}`} aria-hidden={!hint}>
        <Shirt club={undefined} position="MID" size={22} />
        <span className="hint__long">
          Drag to look around &middot; scroll or pinch to zoom &middot; <b>click a branch</b> to see how that route played out
        </span>
        <span className="hint__short">
          Drag to explore &middot; pinch to zoom &middot; <b>tap a branch</b>
        </span>
      </div>

      <div className={`canvas__zoom${dockOpen ? " is-open" : ""}`} role="group" aria-label="Zoom">
        <button
          type="button"
          className="canvas__zoomtoggle"
          aria-expanded={dockOpen}
          aria-label={dockOpen ? "Hide zoom controls" : "Show zoom controls"}
          onClick={() => setDockOpen((o) => !o)}
        >
          {dockOpen ? "\u00D7" : "\u2922"}
        </button>
        <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={() => zoomBy(0.8)} aria-label="Zoom out">
          &minus;
        </button>
        <button type="button" className="canvas__fit" onClick={fitAll} title="Fit the whole season">
          Fit
        </button>
        <button
          type="button"
          className="canvas__fit"
          onClick={() => {
            onGw(null);
            start(true);
          }}
          title="Back to your first squad"
        >
          Start
        </button>
      </div>
      {expanded.size > 0 && (
        <button
          type="button"
          className="canvas__collapse"
          onClick={() => {
            setExpanded(new Set());
            setActive(null);
          }}
        >
          Collapse all branches
        </button>
      )}
    </div>
  );
}
