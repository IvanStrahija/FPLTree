import type { LensChoice } from "../lib/lens";

/**
 * Two independent hindsight toggles: re-score every route (yours included) with the best captain, and/or the best
 * valid 11 each week. They sit next to the Season / GW switch.
 */
export function LensToggles({ lens, onChange }: { lens: LensChoice; onChange: (l: LensChoice) => void }) {
  return (
    <div className="lenses" role="group" aria-label="Hindsight lenses">
      <button
        type="button"
        className={`lensbtn${lens.bestCaptain ? " is-on" : ""}`}
        aria-pressed={lens.bestCaptain}
        onClick={() => onChange({ ...lens, bestCaptain: !lens.bestCaptain })}
        title="Score every week with the best captain in your squad"
      >
        <i aria-hidden />
        Best Captain
      </button>
      <button
        type="button"
        className={`lensbtn${lens.best11 ? " is-on" : ""}`}
        aria-pressed={lens.best11}
        onClick={() => onChange({ ...lens, best11: !lens.best11 })}
        title="Score every week with the best valid 11 from your squad"
      >
        <i aria-hidden />
        Best 11
      </button>
    </div>
  );
}

/** "+23 pts left on the table": what the lens adds to your real season. Nothing when no lens is on. */
export function LensNote({ text }: { text: string }) {
  return (
    <p className="lensnote" aria-live="polite">
      {text}
    </p>
  );
}
