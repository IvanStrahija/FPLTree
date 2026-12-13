interface Props {
  latestGw: number;
  /** GWs where something changed (a transfer, a chip, the return from a Free Hit): they get a dot. */
  decisionGws: ReadonlySet<number>;
  /** The GW currently focused (null = none). */
  active: number | null;
  onPick: (gw: number) => void;
  /** Step to the previous / next gameweek. */
  onStep: (dir: -1 | 1) => void;
  onBranches: () => void;
}

/** Jump to any gameweek: previous/next gameweek buttons, a pill per GW (a dropdown on narrow screens) and the branches list. */
export function GwStrip({ latestGw, decisionGws, active, onPick, onStep, onBranches }: Props) {
  const gws = Array.from({ length: latestGw }, (_, i) => i + 1);
  return (
    <nav className="gwnav" aria-label="Jump to a gameweek">
      <button type="button" className="gwnav__step" onClick={() => onStep(-1)} aria-label="Previous gameweek" title="Previous gameweek (left arrow)">
        &lsaquo;
      </button>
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
      <button type="button" className="gwnav__step" onClick={() => onStep(1)} aria-label="Next gameweek" title="Next gameweek (right arrow)">
        &rsaquo;
      </button>
      <button type="button" className="gwnav__branches" onClick={onBranches}>
        Branches
      </button>
    </nav>
  );
}
