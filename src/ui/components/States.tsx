import { useEffect, useState } from "react";
import type { TreeErrorCode, LoadPhase } from "../source/TreeSource";
import { isAtCapacity } from "../lib/siteInfo";
import { BrandMark } from "./BrandMark";
import { SiteNav } from "./SiteNav";

function Shell({ children, onHome }: { children: React.ReactNode; onHome: () => void }) {
  return (
    <div className="state">
      <header className="state__top">
        <BrandMark onClick={onHome} />
        <div className="state__nav">
          <SiteNav />
        </div>
      </header>
      <main className="state__main">{children}</main>
    </div>
  );
}

// Shown under the progress bar while a season is collected. The real progress counts stored FPL files,
// not gameweeks, so it's a bar plus a rotating FPL moment instead of a misleading "GW x / y".
const FPL_QUIPS = [
  "Who got the assist?",
  "Subbed off in the 59th minute…",
  "Waiting for bonus points to land",
  "VAR is checking a possible penalty",
  "Clean sheet gone in the 89th minute",
  "Counting defensive contributions",
  "Was that −4 worth it?",
  "Rotation roulette in progress",
  "Price rise overnight",
  "Did the triple captain blank?",
  "Own goal. Ouch.",
  "Penalty saved!",
  "Deflected… does it count as an assist?",
  "Late team news: benched",
  "Bench Boost… bench scored 2",
  "Wildcard now or hold?",
  "Template captain or differential?",
  "Red card in the 12th minute",
  "Asking the BPS who really deserved it",
  "Haul on your bench. Classic.",
  "Auto-sub to the rescue",
  "Your vice-captain finally gets the armband",
];

function FplQuip() {
  const [order] = useState(() => [...FPL_QUIPS].sort(() => Math.random() - 0.5));
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % order.length), 2200);
    return () => clearInterval(t);
  }, [order.length]);
  return <>{order[i]}</>;
}

export function LoadingScreen({ teamId, phase, onHome }: { teamId: number; phase: LoadPhase; onHome: () => void }) {
  const collecting = phase.phase === "collecting";
  const pct = phase.phase === "collecting" && phase.total > 0 ? Math.round((phase.done / phase.total) * 100) : 0;
  return (
    <Shell onHome={onHome}>
      <div className="state__card" role="status" aria-live="polite">
        <svg className="state__sprout" viewBox="0 0 120 60" aria-hidden>
          <path d="M6 40 H114" className="sprout__trunk" pathLength={1} />
          <path d="M40 40 C 52 40, 52 16, 68 16 H100" className="sprout__b sprout__b--up" pathLength={1} />
          <path d="M60 40 C 72 40, 72 52, 86 52 H108" className="sprout__b sprout__b--down" pathLength={1} />
        </svg>
        <h1 className="state__title">
          {collecting ? "Collecting your season" : phase.phase === "simulating" ? "Replaying every route" : "Looking up your team"}
        </h1>
        <p className="state__text">
          {collecting
            ? `Team ${teamId} is new to us, so we're gathering its gameweeks from FPL. This only happens once and can take a minute.`
            : phase.phase === "simulating"
              ? "Re-running each transfer and chip, with and without it."
              : `Checking team ${teamId} on FPL.`}
        </p>
        {phase.phase === "collecting" && (
          <div className="progress" aria-label={`Collecting your season, ${pct}% done`}>
            <div className="progress__bar" style={{ width: `${pct}%` }} />
            <span className="progress__label" aria-hidden>
              <FplQuip />
            </span>
          </div>
        )}
      </div>
    </Shell>
  );
}

const ERROR_COPY: Record<TreeErrorCode, { title: string; text: string; retry: boolean }> = {
  "invalid-id": { title: "That doesn't look like a team ID", text: "Team IDs are whole numbers, like 1234567.", retry: false },
  "not-found": {
    title: "We couldn't find that team",
    text: "FPL has no team with this ID. Check the number in the address of your Points page and try again.",
    retry: false,
  },
  network: { title: "Can't reach the server", text: "Check your connection and try again.", retry: true },
  server: { title: "Something went wrong on our side", text: "Your team is fine. Give it a moment and try again.", retry: true },
  busy: {
    title: "FPLTree is busy right now",
    text: "Lots of people are loading their trees, or today's capacity for new teams is used up. Try again in a few minutes, or tomorrow.",
    retry: true,
  },
  "still-collecting": {
    title: "Still collecting your season",
    text: "FPL is slow right now. We keep collecting in the background, so check back in a few minutes.",
    retry: true,
  },
};

export function ErrorScreen({
  code,
  message = "",
  teamId,
  onRetry,
  onHome,
}: {
  code: TreeErrorCode;
  /** The server's message; "capacity" in it marks the daily new-team limit. */
  message?: string;
  teamId: number;
  onRetry: () => void;
  onHome: () => void;
}) {
  const copy = ERROR_COPY[code];
  const capacity = isAtCapacity(code, message);
  return (
    <Shell onHome={onHome}>
      <div className="state__card state__card--error" role="alert">
        <div className="state__code" aria-hidden>
          {code === "not-found" ? "404" : "!"}
        </div>
        <h1 className="state__title">{copy.title}</h1>
        <p className="state__text">
          {copy.text} <span className="muted">(Team {teamId})</span>
        </p>
        {capacity && (
          <p className="state__text state__note">
            To stay free, FPLTree collects a limited number of new teams each day. Teams already loaded always work. Meanwhile, try the demo season.
          </p>
        )}
        <div className="state__actions">
          {capacity && (
            <a className="btn btn--primary" href="?demo=1">
              See the demo season
            </a>
          )}
          {copy.retry && (
            <button className={`btn${capacity ? "" : " btn--primary"}`} onClick={onRetry}>
              Try again
            </button>
          )}
          <button className="btn" onClick={onHome}>
            Enter another ID
          </button>
        </div>
      </div>
    </Shell>
  );
}

export function NoDecisions() {
  return (
    <div className="empty">
      <svg viewBox="0 0 120 30" width="120" height="30" aria-hidden>
        <path d="M4 15 H116" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      </svg>
      <h2>A trunk with no branches</h2>
      <p>
        This team has no transfers or chips in the finished gameweeks, so there is nothing to ask &ldquo;what if I
        hadn&rsquo;t?&rdquo; about. Branches will appear after the first transfer or chip.
      </p>
    </div>
  );
}
