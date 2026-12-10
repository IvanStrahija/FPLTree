import type { TreeView } from "../hooks/useTreeView";
import { MAX_SELECTED } from "../hooks/useTreeView";
import { SELECTION_COLORS } from "../lib/colors";
import { fmtDelta, toneOf, toneGlyph } from "../lib/format";
import { ACTUAL_ID, branchSubtitle } from "../lib/routes";

export function SelectionTray({ view }: { view: TreeView }) {
  const primaryId = view.selected.at(-1) ?? ACTUAL_ID;
  const primary = view.routes.get(primaryId)!;
  const primaryBranch = view.branchById.get(primaryId);

  return (
    <div className="tray">
      <div className="tray__row">
        {view.selected.length === 0 ? (
          <p className="tray__hint">
            <b>Click a branch</b> to select it. <span className="muted">Shift-click to compare up to {MAX_SELECTED}.</span>
          </p>
        ) : (
          <ul className="tray__chips">
            {view.selected.map((id, i) => {
              const r = view.rowById.get(id);
              if (!r) return null;
              const tone = toneOf(r.delta);
              return (
                <li key={id} className="selchip" style={{ ["--sel" as string]: SELECTION_COLORS[i] }}>
                  <i className="selchip__dot" />
                  <button type="button" className="selchip__name" onClick={() => view.openGw(id, r.branch.startGw)} title="Open the first gameweek where it differs">
                    {r.branch.title}
                    <small>{branchSubtitle(r.branch)}</small>
                  </button>
                  <span className={`delta delta--${tone}`}>
                    {toneGlyph(tone)} {fmtDelta(r.delta)}
                  </span>
                  <button type="button" className="selchip__x" aria-label={`Remove ${r.branch.title}`} onClick={() => view.deselect(id)}>
                    &times;
                  </button>
                </li>
              );
            })}
            <li>
              <button type="button" className="btn btn--ghost" onClick={view.clearSelection}>
                Clear
              </button>
            </li>
          </ul>
        )}
      </div>

      <div className="tray__gws" role="group" aria-label="Open a gameweek">
        <span className="tray__label">{primaryBranch ? `Open a GW on \u201C${primaryBranch.short}\u201D` : "Open a GW on the Actual Route"}</span>
        <div className="gwstrip">
          {primary.gameweeks.map((g) => {
            const a = view.data.actual.gameweeks[g.gameweek - 1];
            const differs = primaryId !== ACTUAL_ID && (!g.converged || g.netPoints !== a.netPoints);
            const open = view.detail?.routeId === primaryId && view.detail.gw === g.gameweek;
            return (
              <button
                key={g.gameweek}
                type="button"
                className={`gwbtn${differs ? " is-diff" : ""}${open ? " is-open" : ""}`}
                onClick={() => view.openGw(primaryId, g.gameweek)}
                title={differs ? "Differs from the Actual Route" : undefined}
              >
                {g.gameweek}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
