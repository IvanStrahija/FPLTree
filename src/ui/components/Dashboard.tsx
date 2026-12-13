import { useState } from "react";
import { usePhone } from "../hooks/useMediaQuery";
import { filterSummary } from "../lib/filterSummary";
import { useTreeView } from "../hooks/useTreeView";
import type { TreeData } from "../model";
import { BrandMark } from "./BrandMark";
import { CumulativeChart } from "./CumulativeChart";
import { DecisionList } from "./DecisionList";
import { GwDeltaChart } from "./GwDeltaChart";
import { GwDetail } from "./GwDetail";
import { SelectionTray } from "./SelectionTray";
import { NoDecisions } from "./States";
import { SummaryStrip } from "./SummaryStrip";
import { TreeFilters } from "./TreeFilters";
import { TreeView } from "./TreeView";
import { ShareButton } from "./ShareButton";
import { SiteNav } from "./SiteNav";
import { LensNote, LensToggles } from "./LensToggles";
import { SpanFloat } from "./SpanFloat";
import { SpanToggle } from "./SpanToggle";
import { lensSummary } from "../lib/lensUi";
import { ViewToggle } from "./ViewToggle";
import type { AppView } from "./ViewToggle";
import { WindowControl } from "./WindowControl";

export function Dashboard({ data, onHome, onView }: { data: TreeData; onHome: () => void; onView: (v: AppView) => void }) {
  const view = useTreeView(data);
  const empty = data.decisions.length === 0;
  const lensNote = lensSummary(view.lens, view.lensGain);
  const { manager } = data;
  const phone = usePhone();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const controls = (
    <>
      <WindowControl window={view.window} latestGw={data.latestGw} onChange={view.setWindow} span={view.span} />
      {!empty && <TreeFilters view={view} />}
    </>
  );

  return (
    <div className="app">
      <header className="topbar">
        <BrandMark onClick={onHome} />
        <div className="topbar__who">
          <strong>{manager.teamName}</strong>
          <span className="muted">
            {data.season} &middot; through GW{data.latestGw}
          </span>
        </div>
        {data.isDemo && <span className="pill pill--demo" title="Real 2026/27 data for an anonymised team">Demo team</span>}
        <ShareButton data={data} />
        <SiteNav onChangeTeam={onHome} />
        <ViewToggle view="analyst" onChange={onView} />
        <button type="button" className="btn btn--ghost topbar__change" onClick={onHome}>
          Change team
        </button>
      </header>

      <div className={`layout${view.detail ? " has-detail" : ""}`}>
        <main className="layout__main">
          {/* the mode switches: Season / GW now; the Best captain and Best 11 lenses join them in this row */}
          <div className="modes">
            {!phone && <SpanToggle span={view.span} onChange={view.setSpan} />}
            <LensToggles lens={view.lens} onChange={view.setLens} />
            <p className="modes__note" aria-live="polite">
              {view.span === "gw"
                ? "Each branch counts only the gameweek of its change. The window below just picks which changes to list."
                : `Each branch counts from its change to the end of the window (GW${view.window.to}).`}
            </p>
          </div>

          {lensNote && <LensNote text={lensNote} />}

          <SummaryStrip view={view} />

          <section className={`panel controls${phone ? " controls--fold" : ""}`} aria-label="Comparison window and filters">
            {phone ? (
              <>
                <button type="button" className="fold" aria-expanded={filtersOpen} aria-controls="filters-body" onClick={() => setFiltersOpen((o) => !o)}>
                  <span className="fold__text">
                    <b>Filters</b>
                    <small>{filterSummary({ window: view.window, latestGw: data.latestGw, policies: view.policies, kinds: view.kinds, topN: view.topN })}</small>
                  </span>
                  <span className="fold__chev" aria-hidden />
                </button>
                {filtersOpen && (
                  <div id="filters-body" className="fold__body">
                    {controls}
                  </div>
                )}
              </>
            ) : (
              controls
            )}
          </section>

          <section className="panel treepanel" aria-labelledby="tree-h">
            <header className="panel__head">
              <div>
                <h2 id="tree-h" className="panel__title">
                  Route tree
                </h2>
                <p className="panel__sub">
                  {view.span === "gw"
                    ? "The trunk is your season. Each branch is a decision undone and replayed, counting only the gameweek you made it in. Numbers on the trunk are GW points."
                    : `The trunk is your season. Each branch is a decision undone and replayed to GW${data.latestGw}. Numbers on the trunk are GW points.`}
                </p>
              </div>
            </header>
            <TreeView view={view} />
            {empty ? <NoDecisions /> : <SelectionTray view={view} />}
          </section>

          {!empty && (view.span === "gw" ? <GwDeltaChart view={view} /> : <CumulativeChart view={view} />)}
          {!empty && <DecisionList view={view} />}

          <footer className="foot">
            Branches are simulated: later decisions are assumed unchanged, and Free Hit squads are not re-optimised. Points come
            from FPL.
          </footer>
        </main>
        <GwDetail view={view} />
      </div>
      {phone && <SpanFloat span={view.span} latestGw={data.latestGw} onChange={view.setSpan} />}
    </div>
  );
}
