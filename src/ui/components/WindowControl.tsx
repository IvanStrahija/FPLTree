import type { ComparisonWindow } from "../../engine/types";
import type { Span } from "../lib/window";

interface Props {
  window: ComparisonWindow;
  latestGw: number;
  onChange: (w: ComparisonWindow) => void;
  /** "gw": the window only picks which changes to list (each is counted in its own gameweek). */
  span?: Span;
}

/** Comparison Window: two overlapping range inputs (from / to) plus quick presets. */
export function WindowControl({ window: w, latestGw, onChange, span = "season" }: Props) {
  const max = latestGw;
  const pct = (gw: number) => (max <= 1 ? 0 : ((gw - 1) / (max - 1)) * 100);
  const presets: { label: string; w: ComparisonWindow }[] = [
    { label: "Season", w: { from: 1, to: max } },
    ...(max > 5 ? [{ label: "Last 5", w: { from: max - 4, to: max } }] : []),
    ...(max > 3 ? [{ label: "Last 3", w: { from: max - 2, to: max } }] : []),
  ];
  const isPreset = (p: ComparisonWindow) => p.from === w.from && p.to === w.to;

  return (
    <div className="window">
      <div className="window__head">
        <span className="ctl__label" id="window-label">
          {span === "gw" ? "Changes made in" : "Comparison window"}
        </span>
        <output className="window__value">
          GW{w.from}
          {w.to !== w.from && <> &ndash; GW{w.to}</>}
          <span className="muted"> &middot; {w.to - w.from + 1} GW</span>
        </output>
      </div>

      <div className="range" style={{ ["--from" as string]: `${pct(w.from)}%`, ["--to" as string]: `${pct(w.to)}%` }}>
        <div className="range__track" />
        <div className="range__fill" />
        <input
          type="range"
          min={1}
          max={max}
          step={1}
          value={w.from}
          aria-label="Window start gameweek"
          onChange={(e) => onChange({ from: Math.min(Number(e.target.value), w.to), to: w.to })}
        />
        <input
          type="range"
          min={1}
          max={max}
          step={1}
          value={w.to}
          aria-label="Window end gameweek"
          onChange={(e) => onChange({ from: w.from, to: Math.max(Number(e.target.value), w.from) })}
        />
        <div className="range__ticks" aria-hidden>
          {Array.from({ length: max }, (_, i) => (
            <span key={i} style={{ left: `${pct(i + 1)}%` }}>
              {(i + 1) % 2 === 1 || max < 10 ? i + 1 : ""}
            </span>
          ))}
        </div>
      </div>

      <div className="window__presets" role="group" aria-labelledby="window-label">
        {presets.map((p) => (
          <button key={p.label} type="button" className={`chip${isPreset(p.w) ? " is-on" : ""}`} onClick={() => onChange(p.w)}>
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}
