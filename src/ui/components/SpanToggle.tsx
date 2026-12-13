import type { Span } from "../lib/window";

/**
 * Season / GW: does a branch's +/- count from its change to the latest gameweek, or only the gameweek it was made in?
 * (The "Best captain" and "Best 11" lens toggles go next to this, in the same `.modes` row.)
 */
export function SpanToggle({ span, onChange }: { span: Span; onChange: (s: Span) => void }) {
  return (
    <div className="seg spantoggle" role="group" aria-label="Count points over">
      <button
        type="button"
        className={`seg__btn${span === "season" ? " is-on" : ""}`}
        aria-pressed={span === "season"}
        onClick={() => onChange("season")}
        title="Count from each change to the latest gameweek"
      >
        Season
      </button>
      <button
        type="button"
        className={`seg__btn${span === "gw" ? " is-on" : ""}`}
        aria-pressed={span === "gw"}
        onClick={() => onChange("gw")}
        title="Count only the gameweek each change was made in"
      >
        GW
      </button>
    </div>
  );
}
