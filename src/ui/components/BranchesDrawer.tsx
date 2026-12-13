import { useMemo } from "react";
import type { ForkNode } from "../lib/forks";
import { fmtDelta, toneGlyph, toneOf } from "../lib/format";
import { hasKnockOns } from "../lib/knockons";
import type { Span } from "../lib/window";
import { Modal } from "./Modal";

interface Props {
  nodes: ForkNode[];
  /** Ids of the branches that are open right now. */
  span: Span;
  latestGw: number;
  open: ReadonlySet<string>;
  onPick: (id: string) => void;
  onCollapseAll: () => void;
  onClose: () => void;
}

/** Every branch of the season in one list: pick one and the view opens it and goes there. */
export function BranchesDrawer({ nodes, span, latestGw, open, onPick, onCollapseAll, onClose }: Props) {
  const sections = useMemo(() => {
    const byDelta = [...nodes].sort((a, b) => b.deltaSeason - a.deltaSeason);
    return [
      { title: "Would have scored more", hint: "What you'd have gained by doing it differently", rows: byDelta.filter((n) => n.deltaSeason > 0) },
      { title: "Same points", hint: "", rows: byDelta.filter((n) => n.deltaSeason === 0) },
      { title: "Your calls that paid off", hint: "What you'd have lost by not doing it", rows: byDelta.filter((n) => n.deltaSeason < 0).reverse() },
    ].filter((s) => s.rows.length > 0);
  }, [nodes]);

  return (
    <Modal title="Branches" titleId="branches-title" onClose={onClose} side>
      <p className="muted bd__intro">
        Every decision you made, undone and replayed. Each is a separate what-if, so don&rsquo;t add them up. Pick one to open it.
      </p>
      <p className="bd__span">
        {span === "gw" ? (
          <>
            Showing <b>GW only</b>: each number is the gameweek the change was made in.
          </>
        ) : (
          <>
            Showing <b>Season</b>: each number runs from the change to GW{latestGw}.
          </>
        )}
      </p>
      {open.size > 0 && (
        <button type="button" className="btn btn--ghost bd__collapse" onClick={() => (onCollapseAll(), onClose())}>
          Collapse all open branches
        </button>
      )}
      {sections.map((s) => (
        <section key={s.title} className="bd__section">
          <h3>{s.title}</h3>
          <ul className="bd__list">
            {s.rows.map((n) => {
              const tone = toneOf(n.deltaSeason);
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    className={`bd__item${open.has(n.id) ? " is-open" : ""}`}
                    onClick={() => {
                      onPick(n.id);
                      onClose();
                    }}
                  >
                    <span className={`delta delta--${tone}`}>
                      {toneGlyph(tone)} {fmtDelta(n.deltaSeason)}
                    </span>
                    <span className="bd__label">
                      {n.label}
                      {hasKnockOns(n.blocked) && <small>also blocks {n.blocked.atFork.length + n.blocked.later.length} other transfer{n.blocked.atFork.length + n.blocked.later.length === 1 ? "" : "s"}</small>}
                    </span>
                    <span className="bd__gw">GW{n.startGw}</span>
                    {open.has(n.id) && <span className="bd__open">open</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </Modal>
  );
}
