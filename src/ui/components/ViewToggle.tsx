export type AppView = "story" | "analyst";

/** Switch between the simple canvas and the data-heavy analyst dashboard. */
export function ViewToggle({ view, onChange }: { view: AppView; onChange: (v: AppView) => void }) {
  return (
    <div className="seg viewtoggle" role="group" aria-label="View">
      <button type="button" className={`seg__btn${view === "story" ? " is-on" : ""}`} aria-pressed={view === "story"} onClick={() => onChange("story")}>
        Story
      </button>
      <button type="button" className={`seg__btn${view === "analyst" ? " is-on" : ""}`} aria-pressed={view === "analyst"} onClick={() => onChange("analyst")} title="Tables, filters and charts">
        Analyst
      </button>
    </div>
  );
}
