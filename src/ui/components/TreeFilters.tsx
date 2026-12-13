import type { ReplayPolicy } from "../../engine/types";
import { TOP_N_OPTIONS } from "../hooks/useTreeView";
import type { TreeView } from "../hooks/useTreeView";
import { POLICY_LABEL } from "../lib/format";
import type { BranchKind } from "../lib/routes";

const KIND_LABEL: Record<BranchKind, string> = {
  transfer: "Single transfers",
  "transfer-set": "Transfer sets",
  chip: "Chips",
};

export function TreeFilters({ view }: { view: TreeView }) {
  const policies = Object.keys(POLICY_LABEL) as ReplayPolicy[];
  const kinds = Object.keys(KIND_LABEL) as BranchKind[];
  const allCollapsed = view.collapsed.size > 0;

  return (
    <div className="filters">
      <div className="ctl">
        <span className="ctl__label">Replay policy</span>
        <div className="seg" role="group" aria-label="Replay policy">
          {policies.map((p) => (
            <button
              key={p}
              type="button"
              className={`seg__btn${view.policies[p] ? " is-on" : ""}`}
              aria-pressed={view.policies[p]}
              onClick={() => view.setPolicies({ ...view.policies, [p]: !view.policies[p] })}
              title={
                p === "follow-slot"
                  ? "Later transfers are re-mapped through the player you kept"
                  : "No transfers after the reverted decision"
              }
            >
              {p === "freeze" && <span className="seg__dash" aria-hidden />}
              {POLICY_LABEL[p]}
            </button>
          ))}
        </div>
      </div>

      <div className="ctl">
        <span className="ctl__label">Decision type</span>
        <div className="seg" role="group" aria-label="Decision type">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              className={`seg__btn${view.kinds[k] ? " is-on" : ""}`}
              aria-pressed={view.kinds[k]}
              onClick={() => view.setKinds({ ...view.kinds, [k]: !view.kinds[k] })}
            >
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
      </div>

      <div className="ctl">
        <span className="ctl__label">Show</span>
        <div className="seg" role="group" aria-label="Top branches by absolute delta">
          {TOP_N_OPTIONS.map((n) => (
            <button
              key={String(n)}
              type="button"
              className={`seg__btn${view.topN === n ? " is-on" : ""}`}
              aria-pressed={view.topN === n}
              onClick={() => view.setTopN(n)}
            >
              {n === null ? "All" : `Top ${n}`}
            </button>
          ))}
        </div>
      </div>

      <div className="ctl ctl--end">
        {view.span === "season" && (
          <label className="check" title="Branches that split before the window still change the points inside it">
            <input type="checkbox" checked={view.includeEarlier} onChange={(e) => view.setIncludeEarlier(e.target.checked)} />
            <span>Include routes from before the window</span>
          </label>
        )}
        <button type="button" className="btn btn--ghost" onClick={allCollapsed ? view.expandAll : view.collapseAll}>
          {allCollapsed ? "Expand all" : "Collapse all"}
        </button>
      </div>
    </div>
  );
}
