import { useId, useState } from "react";
import type { FormEvent } from "react";
import { parseTeamId } from "../hooks/useTeamParam";
import { BrandMark } from "./BrandMark";
import { HeroTree } from "./HeroTree";
import { useInfo } from "./InfoModals";
import { SiteNav } from "./SiteNav";
import { FEEDBACK_URL } from "../lib/siteInfo";

interface Props {
  initial?: string;
  /** Error from a previous attempt, e.g. an unknown ID. */
  notice?: string | null;
  onSubmit: (team: string) => void;
}

export function Landing({ initial = "", notice = null, onSubmit }: Props) {
  const [value, setValue] = useState(initial);
  const [touched, setTouched] = useState(false);
  const info = useInfo();
  const inputId = useId();
  const hintId = useId();
  const id = parseTeamId(value);
  const error =
    touched && value.trim() !== "" && id === null
      ? "A team ID is a whole number, like 1234567."
      : touched && value.trim() === ""
        ? "Enter your team ID to grow your tree."
        : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (id !== null) onSubmit(String(id));
  };

  return (
    <div className="landing">
      <header className="landing__top">
        <BrandMark />
        <div className="landing__nav">
          {/* phones: this link moves into the "···" menu and "How to use" takes its place */}
          <a className="landing__link landing__demo" href="?demo=1">
            See a demo season
          </a>
          <SiteNav demoLink />
        </div>
      </header>

      <main className="landing__main">
        <section className="landing__copy">
          <p className="eyebrow">Fantasy Premier League, in hindsight</p>
          <h1 className="landing__title">
            Your season, <em>as a tree.</em>
          </h1>
          <p className="landing__lede">
            The trunk is what you actually did. Every transfer and chip sprouts a branch: <strong>what if I
            hadn&rsquo;t?</strong> Each branch is replayed to the latest finished gameweek, so you can see which decisions won
            or lost you points.
          </p>

          <form className="idform" onSubmit={submit} noValidate>
            <label className="idform__label" htmlFor={inputId}>
              Your FPL team ID
            </label>
            <div className={`idform__row${error ? " is-invalid" : ""}`}>
              <input
                id={inputId}
                className="idform__input"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                placeholder="1234567"
                value={value}
                aria-invalid={error ? true : undefined}
                aria-describedby={hintId}
                onChange={(e) => setValue(e.target.value.replace(/\s/g, ""))}
                onBlur={() => value && setTouched(true)}
              />
              <button className="btn btn--primary idform__go" type="submit">
                Grow my tree <span aria-hidden>&rarr;</span>
              </button>
            </div>
            <p id={hintId} className={`idform__msg${error || notice ? " is-error" : ""}`} role={error || notice ? "alert" : undefined}>
              {error ?? notice ?? "We only read public FPL data. No login, no password."}
            </p>
            <p className="idform__beta">Beta: this season only, finished gameweeks only. The first load collects your season from FPL and takes 1–3 minutes.</p>
            <p className="idform__how">
              <button type="button" className="linklike" onClick={() => info("how")}>
                How it works
              </button>
            </p>
          </form>

          <details className="whereid">
            <summary>Where do I find my team ID?</summary>
            <p>
              Open the <strong>Points</strong> page of your team on the FPL website. The ID is the number in the address:
            </p>
            <code className="whereid__url">
              fantasy.premierleague.com/entry/<mark>1234567</mark>/event/12
            </code>
          </details>
        </section>

        <aside className="landing__art" aria-hidden>
          <HeroTree />
        </aside>
      </main>

      <section className="landing__steps" aria-label="What you will see">
        <article>
          <span className="step__n">1</span>
          <h2>The trunk</h2>
          <p>Your real season, gameweek by gameweek, with chips and transfer points marked.</p>
        </article>
        <article>
          <span className="step__n">2</span>
          <h2>The branches</h2>
          <p>
            Undo one transfer or chip and replay the rest of your season with real FPL points.
          </p>
        </article>
        <article>
          <span className="step__n">3</span>
          <h2>The verdict</h2>
          <p>Every branch ends with its total and its gap to your actual points. Pick any window of gameweeks.</p>
        </article>
      </section>

      <footer className="landing__foot">
        <button type="button" className="linklike" onClick={() => info("privacy")}>
          Privacy
        </button>
        <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer">
          Feedback
        </a>
      </footer>
    </div>
  );
}
