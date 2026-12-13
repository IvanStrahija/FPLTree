import { useMemo } from "react";
import type { TreeView } from "../hooks/useTreeView";
import { fmtDelta, toneGlyph, toneOf } from "../lib/format";
import { POLICY_LABEL } from "../lib/format";
import { isSingleDecision } from "../lib/routes";
import { lensName } from "../lib/lensUi";

/** Four headline numbers for the current Comparison Window. */
export function SummaryStrip({ view }: { view: TreeView }) {
  const { rows, window: w } = view;
  const gwOnly = view.span === "gw";
  const stats = useMemo(() => {
    const inWin = rows.filter((r) => r.branch.startGw >= w.from && r.branch.startGw <= w.to);
    const single = inWin.filter((r) => isSingleDecision(r.branch.route) && r.branch.policy === "follow-slot");
    const best = [...inWin].sort((a, b) => b.delta - a.delta)[0];
    const worst = [...inWin].sort((a, b) => a.delta - b.delta)[0];
    // Decisions that cost you the most: skipping them would have scored more (Route Delta > 0).
    const costliest = [...single].sort((a, b) => b.delta - a.delta)[0];
    const bestCall = [...single].sort((a, b) => a.delta - b.delta)[0];
    return { best, worst, costliest, bestCall };
  }, [rows, w]);

  const card = (label: string, row: typeof stats.best | undefined, note: (r: NonNullable<typeof row>) => string, cond: (d: number) => boolean) => {
    const ok = row && cond(row.delta);
    return (
      <div className="stat">
        <span className="stat__label">{label}</span>
        {ok ? (
          <>
            <span className={`stat__num delta delta--${toneOf(row.delta)}`}>
              {toneGlyph(toneOf(row.delta))} {fmtDelta(row.delta)}
            </span>
            <button type="button" className="stat__link" onClick={() => view.select(row.branch.id, false)}>
              {row.branch.title}
            </button>
            <span className="stat__note">{note(row)}</span>
          </>
        ) : (
          <span className="stat__none">None in this window</span>
        )}
      </div>
    );
  };

  return (
    <div className="summary">
      <div className="stat stat--actual">
        <span className="stat__label">{view.lensGain !== 0 || view.lens.bestCaptain || view.lens.best11 ? `Your points \u00B7 ${lensName(view.lens)}` : "Your actual points"}</span>
        <span className="stat__num stat__num--big">{view.actualTotal}</span>
        <span className="stat__note">
          GW{w.from}&ndash;{w.to}, after hits{view.lensGain !== 0 && ` \u00B7 real ${view.realData.actual.gameweeks.filter((g) => g.gameweek >= w.from && g.gameweek <= w.to).reduce((a, g) => a + g.netPoints, 0)}`}
        </span>
      </div>
      {rows.length > 0 && (
        <>
          {card("Costliest decision", stats.costliest, (r) => `Skipping it would have scored ${r.delta} more \u00B7 ${gwOnly ? "in " : ""}GW${r.branch.startGw}`, (d) => d > 0)}
          {card("Best decision", stats.bestCall, (r) => `Skipping it would have cost ${Math.abs(r.delta)} \u00B7 ${gwOnly ? "in " : ""}GW${r.branch.startGw}`, (d) => d < 0)}
          {card(
            "Best alternative route",
            stats.best,
            (r) => `${POLICY_LABEL[r.branch.policy]} \u00B7 ${gwOnly ? `${r.total} pts in GW${r.branch.startGw}` : `ends on ${r.total}`}`,
            (d) => d > 0,
          )}
        </>
      )}
    </div>
  );
}
