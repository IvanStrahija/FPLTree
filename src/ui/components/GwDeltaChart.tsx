import { useMemo } from "react";
import { scaleLinear } from "d3-scale";
import type { TreeView } from "../hooks/useTreeView";
import { useElementWidth } from "../hooks/useElementWidth";
import { SELECTION_COLORS } from "../lib/colors";
import { fmtDelta, toneOf } from "../lib/format";

const H = 250;
const M = { l: 46, r: 16, t: 16, b: 30 };

/**
 * The chart of GW mode: one dot per decision, standing at the gameweek it was made, as high as the points it won or lost
 * in that gameweek (nothing runs on afterwards, so there is no line to draw).
 */
export function GwDeltaChart({ view }: { view: TreeView }) {
  const { ref, width } = useElementWidth<HTMLDivElement>(900);
  const { window: win, visibleRows } = view;
  const W = Math.max(280, width);
  const span = win.to - win.from + 1;

  const x = useMemo(() => scaleLinear().domain([win.from - 0.5, win.to + 0.5]).range([M.l, W - M.r]), [win, W]);
  const y = useMemo(() => {
    const vals = [0, ...visibleRows.map((r) => r.delta)];
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    return scaleLinear()
      .domain([lo - 1, hi + 1])
      .nice(5)
      .range([H - M.b, M.t]);
  }, [visibleRows]);

  // several decisions in one GW sit side by side inside that GW's column
  const dots = useMemo(() => {
    const byGw = new Map<number, typeof visibleRows>();
    for (const r of visibleRows) byGw.set(r.branch.startGw, [...(byGw.get(r.branch.startGw) ?? []), r]);
    const colW = (W - M.l - M.r) / span;
    return [...byGw.entries()].flatMap(([gw, list]) => {
      const step = Math.min(14, (colW * 0.8) / Math.max(1, list.length));
      return list.map((r, i) => ({ r, cx: x(gw) + (i - (list.length - 1) / 2) * step, cy: y(r.delta) }));
    });
  }, [visibleRows, W, span, x, y]);

  const ticks = Array.from({ length: span }, (_, i) => win.from + i);
  const stride = Math.ceil(ticks.length / Math.max(4, Math.floor((W - M.l - M.r) / 30)));

  return (
    <section className="panel chart" aria-labelledby="gwchart-h">
      <header className="panel__head">
        <div>
          <h2 id="gwchart-h" className="panel__title">
            Gain or loss in each gameweek
          </h2>
          <p className="panel__sub">
            One dot per decision, at the gameweek you made it. Height is the points it won or lost in that gameweek only. Pick a dot to select it.
          </p>
        </div>
      </header>
      <div ref={ref} className="chart__body">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Decisions by gameweek">
          {y.ticks(5).map((t) => (
            <g key={t} className="chart__grid">
              <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} className={t === 0 ? "zero" : ""} />
              <text x={M.l - 8} y={y(t) + 3.5} textAnchor="end">
                {fmtDelta(t)}
              </text>
            </g>
          ))}
          {ticks.map((gw, i) =>
            i % stride === 0 || gw === win.to ? (
              <text key={gw} className="chart__x" x={x(gw)} y={H - 10} textAnchor="middle">
                {gw}
              </text>
            ) : null,
          )}
          {dots.map(({ r, cx, cy }) => {
            const tone = toneOf(r.delta);
            const sel = view.selected.indexOf(r.branch.id);
            const hot = sel >= 0 || view.hover === r.branch.id;
            return (
              <g
                key={r.branch.id}
                className={`gwdot gwdot--${tone}${hot ? " is-hot" : ""}`}
                role="button"
                tabIndex={0}
                aria-pressed={sel >= 0}
                aria-label={`${r.branch.title}, GW${r.branch.startGw}: ${fmtDelta(r.delta)} in that gameweek`}
                onPointerEnter={() => view.setHover(r.branch.id)}
                onPointerLeave={() => view.setHover(null)}
                onClick={(e) => view.select(r.branch.id, e.shiftKey || e.metaKey || e.ctrlKey)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), view.select(r.branch.id, false))}
              >
                <title>{`${r.branch.short} \u00B7 GW${r.branch.startGw}: ${fmtDelta(r.delta)}`}</title>
                <line x1={cx} x2={cx} y1={y(0)} y2={cy} className="gwdot__stem" />
                <circle cx={cx} cy={cy} r={hot ? 7 : 5.5} className="gwdot__dot" style={sel >= 0 ? { stroke: SELECTION_COLORS[sel], strokeWidth: 3 } : undefined} />
                <circle cx={cx} cy={cy} r="13" fill="transparent" />
              </g>
            );
          })}
        </svg>
        {dots.length === 0 && <p className="muted">No decisions in this window.</p>}
      </div>
    </section>
  );
}
