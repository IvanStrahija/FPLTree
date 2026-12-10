import { useTreeView } from "../hooks/useTreeView";
import type { TreeData } from "../model";
import { BrandMark } from "./BrandMark";
import { GwDetail } from "./GwDetail";
import { NoDecisions } from "./States";
import { StoryCanvas } from "./StoryCanvas";
import { ShareButton } from "./ShareButton";
import { SiteNav } from "./SiteNav";
import { ViewToggle } from "./ViewToggle";
import type { AppView } from "./ViewToggle";

/** The default screen: a calm canvas that starts with your GW1 squad and branches from there. */
export function StoryScreen({ data, gw, onGw, onHome, onView }: { data: TreeData; gw: number | null; onGw: (gw: number | null) => void; onHome: () => void; onView: (v: AppView) => void }) {
  const view = useTreeView(data);
  const { manager } = data;
  return (
    <div className="story">
      <header className="story__bar">
        <BrandMark onClick={onHome} />
        <div className="story__who">
          <strong>{manager.teamName}</strong>
          <span className="muted">
            {data.season} &middot; through GW{data.latestGw}
          </span>
        </div>
        {data.isDemo && <span className="pill pill--demo" title="Real 2026/27 data for an anonymised team">Demo team</span>}
        <ShareButton data={data} />
        <SiteNav />
        <ViewToggle view="story" onChange={onView} />
        <button type="button" className="btn btn--ghost story__change" onClick={onHome}>
          Change team
        </button>
      </header>
      <StoryCanvas view={view} gw={gw} onGw={onGw} />
      {data.decisions.length === 0 && (
        <div className="story__empty">
          <NoDecisions />
        </div>
      )}
      <GwDetail view={view} />
    </div>
  );
}
