import { usePhone } from "../hooks/useMediaQuery";
import { useTreeView } from "../hooks/useTreeView";
import type { TreeData } from "../model";
import { BrandMark } from "./BrandMark";
import { GwDetail } from "./GwDetail";
import { NoDecisions } from "./States";
import { StoryCanvas } from "./StoryCanvas";
import { VerticalStory } from "./VerticalStory";
import { spanCaption } from "../lib/spanText";
import { WildcardPicker } from "./WildcardPicker";
import { ShareButton } from "./ShareButton";
import { LensNote, LensToggles } from "./LensToggles";
import { SpanFloat } from "./SpanFloat";
import { lensSummary } from "../lib/lensUi";
import { SiteNav } from "./SiteNav";
import { ViewToggle } from "./ViewToggle";
import type { AppView } from "./ViewToggle";

/** The default screen: a calm canvas that starts with your GW1 squad and branches from there. */
export function StoryScreen({ data, gw, onGw, onHome, onView }: { data: TreeData; gw: number | null; onGw: (gw: number | null) => void; onHome: () => void; onView: (v: AppView) => void }) {
  const view = useTreeView(data);
  const phone = usePhone();
  const { manager } = data;
  const lensNote = lensSummary(view.lens, view.lensGain);
  return (
    <div className={`story${phone ? " story--phone" : ""}`}>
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
        <SiteNav onChangeTeam={onHome} />
        {!phone && <ViewToggle view="story" onChange={onView} />}
        {!phone && (
          <button type="button" className="btn btn--ghost story__change" onClick={onHome}>
            Change team
          </button>
        )}
      </header>
      {phone && (
        <div className="story__sub">
          <div className="story__sub-who">
            <strong>{manager.teamName}</strong>
            <span className="muted">
              {data.season} &middot; through GW{data.latestGw}
            </span>
          </div>
          <ViewToggle view="story" onChange={onView} />
          {/* the mode switches: Season / GW now; the Best captain and Best 11 lenses join them in this row */}
          <div className="story__modes">
            <p className="story__modes-note" aria-live="polite">
              {spanCaption(view.span, data.latestGw)}
            </p>
            <div className="story__lenses">
              <LensToggles lens={view.lens} onChange={view.setLens} />
              {lensNote && <LensNote text={lensNote} />}
            </div>
          </div>
        </div>
      )}
      {phone ? <VerticalStory view={view} gw={gw} onGw={onGw} /> : <StoryCanvas view={view} gw={gw} onGw={onGw} />}
      {data.decisions.length === 0 && (
        <div className="story__empty">
          <NoDecisions />
        </div>
      )}
      {phone && <SpanFloat span={view.span} latestGw={data.latestGw} onChange={view.setSpan} />}
      <GwDetail view={view} />
      <WildcardPicker view={view} />
    </div>
  );
}
