import { useEffect, useMemo, useRef } from "react";
import type { PointerEvent } from "react";
import type { ViewState } from "../hooks/usePanZoom";
import { BR_H, BR_W, TRUNK_H, TRUNK_W } from "../lib/canvasLayout";
import type { CanvasLayout } from "../lib/canvasLayout";
import { toneOf } from "../lib/format";
import { clampToBounds, fitMinimap, minimapToWorld, visibleWorld } from "../lib/minimap";

export const MINIMAP_W = 224;
export const MINIMAP_H = 124;

interface Props {
  layout: CanvasLayout;
  subscribe: (fn: (v: ViewState) => void) => () => void;
  getView: () => ViewState;
  getSize: () => { w: number; h: number };
  /** Move the view so this world point is in the middle. */
  onCenter: (world: { x: number; y: number }) => void;
}

/** A small overview of the whole tree with a rectangle for what the screen shows. Click or drag to move. */
export function Minimap({ layout, subscribe, getView, getSize, onCenter }: Props) {
  const fit = useMemo(() => fitMinimap(layout.bounds, { w: MINIMAP_W, h: MINIMAP_H }), [layout.bounds]);
  const rect = useRef<SVGRectElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);

  // The rectangle follows the view by touching the DOM directly, so panning never re-renders the canvas.
  useEffect(() => {
    const draw = (v: ViewState) => {
      const el = rect.current;
      if (!el) return;
      const w = visibleWorld(v, getSize());
      el.setAttribute("x", String(w.x));
      el.setAttribute("y", String(w.y));
      el.setAttribute("width", String(w.w));
      el.setAttribute("height", String(w.h));
    };
    draw(getView());
    return subscribe(draw);
  }, [subscribe, getView, getSize]);

  const move = (e: PointerEvent) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return;
    onCenter(clampToBounds(minimapToWorld(e.clientX - box.left, e.clientY - box.top, fit), layout.bounds));
  };

  return (
    <div className="mm" role="group" aria-label="Overview of the whole tree">
      <svg
        ref={svg}
        width={MINIMAP_W}
        height={MINIMAP_H}
        viewBox={`0 0 ${MINIMAP_W} ${MINIMAP_H}`}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={(e) => dragging.current && move(e)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        role="application"
        tabIndex={0}
        aria-label="Overview map. Click or drag to move the view, or use the arrow keys."
        onKeyDown={(e) => {
          const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
          const d = dirs[e.key];
          if (!d) return;
          e.preventDefault();
          const w = visibleWorld(getView(), getSize());
          onCenter(clampToBounds({ x: w.x + w.w / 2 + d[0] * w.w * 0.25, y: w.y + w.h / 2 + d[1] * w.h * 0.25 }, layout.bounds));
        }}
      >
        <g transform={`translate(${fit.ox} ${fit.oy}) scale(${fit.k})`}>
          <path d={layout.trunkPath} className="mm__trunk" strokeWidth={Math.max(2, 3 / fit.k)} />
          {layout.trunkCards.map((c) => (
            <rect key={c.key} className="mm__card" x={c.x} y={c.y} width={TRUNK_W} height={TRUNK_H} rx={24} />
          ))}
          <rect className="mm__card mm__card--result" x={layout.result.x} y={layout.result.y} width={layout.result.w} height={layout.result.h} rx={24} />
          {layout.branches.map((b) => {
            const tone = toneOf(b.delta);
            return b.expanded ? (
              b.cards.map((c) => <rect key={c.key} className={`mm__branch mm__branch--${tone}`} x={c.x} y={c.y} width={BR_W} height={BR_H} rx={20} />)
            ) : (
              <rect key={b.node.id} className={`mm__ghost mm__ghost--${tone}`} x={b.ghost.x} y={b.ghost.y} width={b.ghost.w} height={b.ghost.h} rx={20} />
            );
          })}
          <rect ref={rect} className="mm__view" strokeWidth={Math.max(1.5, 2 / fit.k)} />
        </g>
      </svg>
    </div>
  );
}
