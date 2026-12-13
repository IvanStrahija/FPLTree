import { useMemo, useState } from "react";
import type { PointerEvent } from "react";
import { curveMonotoneX, line } from "d3-shape";
import { scaleLinear } from "d3-scale";
import type { TreeView } from "../hooks/useTreeView";
import { useElementWidth } from "../hooks/useElementWidth";
import { SELECTION_COLORS, SELECTION_DASH } from "../lib/colors";
import { fmtDelta, fmtNum } from "../lib/format";
import { ACTUAL_ID } from "../lib/routes";
import { cumulativeSeries, deltaSeries } from "../lib/window";
import type { SeriesPoint } from "../lib/window";

interface Line {
  id: string;
  label: string;
  color: string;
  dash: string;
  ghost: boolean;
  series: SeriesPoint[];
}

const M_WIDE = { l: 46, r: 120, t: 16, b: 30 };
/** On a phone the line names move to a legend under the chart, so the plot gets the width. */
const M_NARROW = { l: 40, r: 44, t: 14, b: 28 };
const NARROW_BELOW = 560;
const H = 270;

export function CumulativeChart({ view }: { view: TreeView }) {
  const { ref, width } = useElementWidth<HTMLDivElement>(900);
  const [cursor, setCursor] = useState<number | null>(null);
  const { window: win, data, chartMode: mode } = view;
  const W = Math.max(280, width);
  const narrow = W < NARROW_BELOW;
  const M = narrow ? M_NARROW : M_WIDE;

  const lines = useMemo<Line[]>(() => {
    const make = (series: SeriesPoint[], base: Omit<Line, "series">): Line => ({ ...base, series });
    const out: Line[] = [
      make(mode === "points" ? cumulativeSeries(data.actual, win) : deltaSeries(data.actual, data.actual, win), {
        id: ACTUAL_ID,
        label: "Actual",
        color: "var(--chalk)",
        dash: "",
        ghost: false,
      }),
    ];
    const add = (id: string, color: string, dash: string, ghost: boolean) => {
      const b = view.branchById.get(id);
      if (!b) return;
      out.push(
        make(mode === "points" ? cumulativeSeries(b.route, win) : deltaSeries(b.route, data.actual, win), {
          id,
          label: b.short,
          color,
          dash,
          ghost,
        }),
      );
    };
    view.selected.forEach((id, i) => add(id, SELECTION_COLORS[i], SELECTION_DASH[i], false));
    if (view.hover && !view.selected.includes(view.hover)) add(view.hover, "var(--muted)", "3 3", true);
    if (view.selected.length === 0 && !view.hover) {
      const ranked = [...view.visibleRows].sort((a, b) => b.delta - a.delta);
      const best = ranked[0];
      const worst = ranked.at(-1);
      if (best && best.delta > 0) add(best.branch.id, "var(--up)", "4 3", true);
      if (worst && worst.delta < 0) add(worst.branch.id, "var(--down)", "4 3", true);
    }
    return out;
  }, [view.selected, view.hover, view.visibleRows, view.branchById, data.actual, win, mode]);

  const x = useMemo(
    () => scaleLinear().domain(win.from === win.to ? [win.from - 0.5, win.to + 0.5] : [win.from, win.to]).range([M.l, W - M.r]),
    [win, W, M],
  );
  const y = useMemo(() => {
    const vals = lines.flatMap((l) => l.series.map((p) => p.value));
    if (mode === "delta") vals.push(0);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    return scaleLinear()
      .domain([mode === "points" ? Math.max(0, lo - (hi - lo) * 0.08) : lo, hi + (hi - lo || 1) * 0.06])
      .nice(5)
      .range([H - M.b, M.t]);
  }, [lines, mode]);

  const path = line<SeriesPoint>()
    .x((p) => x(p.gw))
    .y((p) => y(p.value))
    .curve(curveMonotoneX);

  const gwTicks = Array.from({ length: win.to - win.from + 1 }, (_, i) => win.from + i);
  const stride = Math.ceil(gwTicks.length / Math.max(4, Math.floor((W - M.l - M.r) / (narrow ? 30 : 34))));

  const primary = view.selected.at(-1) ?? ACTUAL_ID;
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const gw = Math.round(x.invert(e.clientX - box.left + M.l));
    setCursor(Math.min(win.to, Math.max(win.from, gw)));
  };

  // Labels at the right edge, nudged apart so they never overlap.
  const ends = lines
    .map((l) => ({ l, y: l.series.length ? y(l.series.at(-1)!.value) : 0 }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);

  return (
    <section className="panel chart" aria-labelledby="chart-h">
      <header className="panel__head">
        <div>
          <h2 id="chart-h" className="panel__title">
            {mode === "points" ? "Points over the window" : "Gap to your actual route"}
          </h2>
          <p className="panel__sub">
            GW{win.from}&ndash;{win.to}, running total from the first gameweek in the window.
            {view.selected.length === 0 && " Select a branch to compare; best and worst are shown for now."}
          </p>
        </div>
        <div className="seg" role="group" aria-label="Chart type">
          <button type="button" className={`seg__btn${mode === "points" ? " is-on" : ""}`} aria-pressed={mode === "points"} onClick={() => view.setChartMode("points")}>
            Points
          </button>
          <button type="button" className={`seg__btn${mode === "delta" ? " is-on" : ""}`} aria-pressed={mode === "delta"} onClick={() => view.setChartMode("delta")}>
            &Delta; vs Actual
          </button>
        </div>
      </header>

      <div ref={ref} className="chart__body">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cumulative points chart">
          {y.ticks(5).map((t) => (
            <g key={t} className="chart__grid">
              <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} className={mode === "delta" && t === 0 ? "zero" : ""} />
              <text x={M.l - 8} y={y(t) + 3.5} textAnchor="end">
                {mode === "delta" ? fmtDelta(t) : fmtNum(t)}
              </text>
            </g>
          ))}
          {gwTicks.map((gw, i) =>
            i % stride === 0 || gw === win.to ? (
              <text key={gw} className="chart__x" x={x(gw)} y={H - 10} textAnchor="middle">
                {gw}
              </text>
            ) : null,
          )}
          {lines.map((l) => (
            <g key={l.id} className={l.ghost ? "line line--ghost" : "line"}>
              <path d={path(l.series) ?? ""} stroke={l.color} strokeDasharray={l.dash || undefined} className={l.id === ACTUAL_ID ? "line__actual" : ""} />
              {l.series.length <= 20 &&
                l.series.map((p) => <circle key={p.gw} cx={x(p.gw)} cy={y(p.value)} r={l.ghost ? 0 : 2.6} fill={l.color} />)}
            </g>
          ))}
          {ends.map(({ l, y: ly }) => {
            const last = l.series.at(-1);
            if (!last) return null;
            return (
              <text key={l.id} className="chart__end" x={x(last.gw) + 10} y={ly + 4} fill={l.color}>
                {mode === "points" ? fmtNum(last.value) : fmtDelta(last.value)}
                {!narrow && <tspan className="chart__endname"> {l.label.length > 14 ? `${l.label.slice(0, 13)}\u2026` : l.label}</tspan>}
              </text>
            );
          })}

          {cursor !== null && (
            <g className="chart__cursor" pointerEvents="none">
              <line x1={x(cursor)} x2={x(cursor)} y1={M.t} y2={H - M.b} />
              {lines.map((l) => {
                const p = l.series.find((s) => s.gw === cursor);
                return p ? <circle key={l.id} cx={x(cursor)} cy={y(p.value)} r="4.2" fill={l.color} stroke="var(--bg)" strokeWidth="1.5" /> : null;
              })}
            </g>
          )}
          <rect
            x={M.l}
            y={M.t}
            width={W - M.l - M.r}
            height={H - M.t - M.b}
            fill="transparent"
            className="chart__hit"
            onPointerMove={onMove}
            onPointerLeave={() => setCursor(null)}
            onClick={() => cursor !== null && view.openGw(primary, cursor)}
          />
        </svg>

        {narrow && (
          <ul className="chart__legend">
            {lines.map((l) => (
              <li key={l.id}>
                <i style={{ background: l.color }} />
                {l.label}
              </li>
            ))}
          </ul>
        )}

        {cursor !== null && (
          <div className="chart__tip" style={{ left: Math.max(0, Math.min(x(cursor) + 12, W - 190)), top: M.t }}>
            <b>GW{cursor}</b>
            {lines.map((l) => {
              const p = l.series.find((s) => s.gw === cursor);
              return p ? (
                <span key={l.id}>
                  <i style={{ background: l.color }} />
                  {mode === "points" ? fmtNum(p.value) : fmtDelta(p.value)} <em>{l.label}</em>
                </span>
              ) : null;
            })}
            <small>Click to open GW{cursor}</small>
          </div>
        )}
      </div>
    </section>
  );
}
