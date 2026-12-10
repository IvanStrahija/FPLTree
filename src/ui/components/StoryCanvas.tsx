import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PlayerId } from "../../engine/types";
import { usePanZoom } from "../hooks/usePanZoom";
import type { TreeView } from "../hooks/useTreeView";
import { buildCanvas, CARD_H, CARD_W } from "../lib/canvasLayout";
import type { CardPos } from "../lib/canvasLayout";
import { childForks, rootNodes } from "../lib/forks";
import type { ForkNode } from "../lib/forks";
import { toneOf } from "../lib/format";
import { PitchCard } from "./PitchCard";
import { Shirt, ShirtDefs } from "./Shirt";
import { BranchLabel, EndTag, EndingsList, GhostCard, MergePill, ResultCard, StoryBubble } from "./StoryBits";

export function StoryCanvas({ view }: { view: TreeView }) {
  const { data } = view;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [hover, setHover] = useState<string | null>(null);
  const [hint, setHint] = useState(true);
  const pendingFocus = useRef<string | null>(null);
  const { viewportRef, worldRef, fitRect, zoomBy } = usePanZoom();
  /** Space kept clear on the right for the zoom controls (they sit at the bottom instead on phones). */
  const safeRight = useCallback(() => ((viewportRef.current?.clientWidth ?? 1000) > 700 ? 84 : 0), [viewportRef]);

  const roots = useMemo(() => rootNodes(data, view.branches), [data, view.branches]);
  // Forks of an expanded branch are simulated lazily (engine simulate(), memoised) and cached per node.
  const childCache = useMemo(() => new Map<string, ForkNode[]>(), []);
  const childrenOf = useCallback(
    (n: ForkNode) => {
      let kids = childCache.get(n.id);
      if (!kids) childCache.set(n.id, (kids = childForks(data, n)));
      return kids;
    },
    [data, childCache],
  );
  const layout = useMemo(() => buildCanvas(data, roots, expanded, childrenOf), [data, roots, expanded, childrenOf]);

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
      const vp = viewportRef.current;
      const narrow = (vp?.clientWidth ?? 1000) < 600;
      fitRect({ x: layout.trunkCards[0].x, y: -CARD_H / 2, w: CARD_W, h: CARD_H }, { pad: narrow ? 18 : 64, maxK: 1, align: "left", animate, safeRight: safeRight() });
    },
    [fitRect, layout.trunkCards, viewportRef],
  );

  // Initial view: the root card, readable.
  const started = useRef(false);
  useLayoutEffect(() => {
    if (started.current) return;
    started.current = true;
    start(false);
  }, [start]);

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
  }, []);

  // After a branch expands, pan to its first cards.
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    pendingFocus.current = null;
    const b = layout.branches.find((x) => x.node.id === id);
    if (!b) return;
    const w = Math.min(b.bounds.w, CARD_W * 2 + 360);
    fitRect({ x: b.bounds.x, y: b.bounds.y, w, h: b.bounds.h }, { pad: 40, maxK: 1, minK: 0.5, align: "left", safeRight: safeRight() });
  }, [layout, fitRect, safeRight]);

  const fitAll = () => fitRect(layout.bounds, { pad: 40, maxK: 1, align: "center", safeRight: safeRight() });
  const pick = (id: string) => {
    setExpanded((cur) => new Set(cur).add(id));
    pendingFocus.current = id;
  };
  const key = (bl: { node: ForkNode }) => bl.node.id;

  const detail = view.detail;
  const isOpen = (c: CardPos) => detail?.routeId === c.routeId && detail.gw >= c.seg.from && detail.gw <= c.seg.to;
  const b = layout.bounds;
  const expandedBranches = layout.branches.filter((x) => x.expanded);

  const branchCard = (c: CardPos) => {
    const squad = actualSquadAt.get(c.seg.from);
    const first = c.seg.gws[0];
    const differs = new Set(first.squad.filter((p) => !squad?.has(p)));
    const missed = actualChipAt.get(c.seg.from);
    return (
      <PitchCard
        key={c.key}
        data={data}
        seg={c.seg}
        x={c.x}
        y={c.y}
        differs={differs}
        missedChip={missed && !first.chip ? missed : null}
        isOpen={isOpen(c)}
        onOpen={() => view.openGw(c.routeId, c.seg.from)}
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
        aria-label="Season canvas. Drag to pan, scroll to zoom, arrow keys also pan."
        onPointerDown={() => setHint(false)}
        onWheel={() => setHint(false)}
      >
        <div ref={worldRef} className="canvas__world">
          <svg className="canvas__lines" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`} aria-hidden>
            <path className="ln ln--trunk" d={layout.trunkPath} />
            {layout.arrows.map((a) => (
              <path key={a.x} className="ln__arrow" d={`M${a.x - 12} -8 L${a.x} 0 L${a.x - 12} 8 Z`} />
            ))}
            <circle className="ln__root" cx={layout.startX} cy="0" r="7" />
            {layout.branches.map((bl) => {
              const tone = toneOf(bl.delta);
              const hot = hover === key(bl);
              return (
                <g key={key(bl)} className={`ln-branch ln-branch--${tone}${hot ? " is-hover" : ""}${hover && !hot ? " is-dim" : ""}`}>
                  <path className="ln ln--fork" d={bl.forkPath} />
                  {bl.linePaths.map((d) => (
                    <path key={d} className="ln ln--row" d={d} />
                  ))}
                  {bl.mergePath && <path className="ln ln--row" d={bl.mergePath} />}
                </g>
              );
            })}
          </svg>

          {layout.trunkBubbles.map((bub) => (
            <StoryBubble key={bub.key} bubble={bub} />
          ))}
          {layout.trunkCards.map((c, i) => (
            <PitchCard
              key={c.key}
              data={data}
              seg={c.seg}
              x={c.x}
              y={c.y}
              root={i === 0}
              isOpen={isOpen(c)}
              onOpen={() => view.openGw(c.routeId, c.seg.from)}
            />
          ))}
          <ResultCard data={data} layout={layout} />

          {layout.branches.map((bl) =>
            bl.expanded ? null : (
              <GhostCard key={key(bl)} b={bl} data={data} hovered={hover === key(bl)} onToggle={() => toggle(key(bl), true)} onHover={(on) => setHover(on ? key(bl) : null)} />
            ),
          )}
          {expandedBranches.map((bl) => (
            <div key={key(bl)} className="canvas__row">
              <BranchLabel b={bl} data={data} onToggle={() => toggle(key(bl), false)} onHover={(on) => setHover(on ? key(bl) : null)} />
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

      <div className={`canvas__hint${hint ? "" : " is-gone"}`} aria-hidden={!hint}>
        <Shirt club={undefined} position="MID" size={22} />
        <span>
          <span className="hint__long">Drag to look around &middot; scroll or pinch to zoom &middot; <b>click a branch</b> to see how that route played out</span>
          <span className="hint__short">Drag to explore &middot; pinch to zoom &middot; <b>tap a branch</b></span>
        </span>
      </div>

      <div className="canvas__zoom" role="group" aria-label="Zoom">
        <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={() => zoomBy(0.8)} aria-label="Zoom out">
          &minus;
        </button>
        <button type="button" className="canvas__fit" onClick={fitAll} title="Fit the whole season">
          Fit
        </button>
        <button type="button" className="canvas__fit" onClick={() => start(true)} title="Back to your first squad">
          Start
        </button>
      </div>
      {expanded.size > 0 && (
        <button type="button" className="canvas__collapse" onClick={() => setExpanded(new Set())}>
          Collapse all branches
        </button>
      )}
    </div>
  );
}
