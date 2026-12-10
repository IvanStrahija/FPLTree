import { useMemo } from "react";
import type { Segment } from "../lib/segments";

interface Props {
  latestGw: number;
  segments: Segment[];
  /** The GW currently focused (null = none). */
  active: number | null;
  onPick: (gw: number) => void;
}

/** Jump to any gameweek: a pill per GW on desktop, a dropdown on phones. A dot marks a Decision Point. */
export function GwStrip({ latestGw, segments, active, onPick }: Props) {
  const decisionGws = useMemo(() => new Set(segments.map((s) => s.from)), [segments]);
  const gws = Array.from({ length: latestGw }, (_, i) => i + 1);
  return (
    <nav className="gwnav" aria-label="Jump to a gameweek">
      <span className="gwnav__label">Go to</span>
      <div className="gwnav__pills" role="group">
        {gws.map((gw) => (
          <button
            key={gw}
            type="button"
            className={`gwnav__pill${active === gw ? " is-on" : ""}${decisionGws.has(gw) ? " is-decision" : ""}`}
            aria-pressed={active === gw}
            title={decisionGws.has(gw) ? `GW${gw}: you changed something` : `GW${gw}`}
            onClick={() => onPick(gw)}
          >
            {gw}
          </button>
        ))}
      </div>
      <select className="gwnav__select" aria-label="Jump to a gameweek" value={active ?? ""} onChange={(e) => e.target.value && onPick(Number(e.target.value))}>
        <option value="">Go to GW&hellip;</option>
        {gws.map((gw) => (
          <option key={gw} value={gw}>
            GW{gw}
            {decisionGws.has(gw) ? " \u2022" : ""}
          </option>
        ))}
      </select>
    </nav>
  );
}
