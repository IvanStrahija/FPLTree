import { useMemo } from "react";
import type { TreeView } from "../hooks/useTreeView";
import { fmtDelta, fmtMoney, toneGlyph, toneOf } from "../lib/format";
import { playerName } from "../lib/routes";
import { gwWindow, windowDelta } from "../lib/window";
import { skipReasonText, wildcardPlanOf } from "../lib/wildcard";
import { defaultWcGw } from "../lib/wildcardPick";
import { Modal } from "./Modal";

/**
 * "Choose your transfers": which of the Wildcard's net transfers you'd still have made. Every toggle re-simulates the
 * route (the same on-demand simulation the canvas uses for forks) and the shown "No Wildcard" branch follows.
 * Transfers beyond your free transfers cost a −4 each. The choice lives in the URL (&wc=).
 */
export function WildcardPicker({ view }: { view: TreeView }) {
  const gw = view.picker;
  const { data, realData } = view;
  const model = useMemo(() => {
    if (gw === null) return null;
    const def = realData.branches.find((r) => defaultWcGw(r) === gw);
    const ranked = def ? (wildcardPlanOf(def, gw)?.ranked ?? []) : [];
    const defaultIds = ranked.filter((x) => x.picked).map((x) => x.transfer.playerIn);
    const route = data.branches.find((r) => defaultWcGw(r) === gw);
    return { ranked, defaultIds, route, plan: route ? wildcardPlanOf(route, gw) : null };
  }, [gw, realData, data]);
  if (gw === null || !model || !model.route || !model.plan) return null;

  const { ranked, defaultIds, route, plan } = model;
  const custom = view.wcPicks[gw] !== undefined;
  const chosen = new Set(custom ? view.wcPicks[gw] : defaultIds);
  const ft = plan.freeTransfers;
  const extra = plan.hits; // (illegal picks are skipped, so they cost nothing)
  const made = plan.kept.length;
  const delta = windowDelta(route, data.actual, view.span === "gw" ? gwWindow(gw) : { from: 1, to: data.latestGw });
  const tone = toneOf(delta);
  const skipped = new Map(plan.skipped.map((s) => [s.transfer.playerIn, s.reason]));
  const toggle = (id: number) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    // keep rank order in the URL-independent state; the key sorts them anyway
    view.setWcPick(gw, [...next]);
  };
  const freeText = `${ft} free transfer${ft === 1 ? "" : "s"}`;

  return (
    <Modal title="Choose your transfers" titleId="wc-title" onClose={() => view.openPicker(null)} side>
      <p className="muted wcp__intro">
        Your GW{gw} Wildcard made {ranked.length} net transfer{ranked.length === 1 ? "" : "s"}. Tick the ones you&rsquo;d still have made. You had {freeText}; each transfer beyond {ft === 1 ? "that" : "those"} costs &minus;{data.hitCost}.
      </p>
      <div className="wcp__sum" aria-live="polite">
        <span>
          {extra > 0 ? `${freeText} \u00B7 ${extra} extra = \u2212${extra * data.hitCost}` : `${made} of ${freeText} \u00B7 no hit`}
        </span>
        <b className={`delta delta--${tone}`}>
          {toneGlyph(tone)} {fmtDelta(delta)} pts vs your {view.span === "gw" ? `GW${gw}` : "season"}
        </b>
      </div>
      <ul className="wcp__list">
        {ranked.map((r) => {
          const id = r.transfer.playerIn;
          const on = chosen.has(id);
          const why = on ? skipped.get(id) : undefined;
          const info = data.players[id];
          return (
            <li key={id}>
              <label className={`wcp__row${on ? " is-on" : ""}${why ? " is-skipped" : ""}`}>
                <input type="checkbox" checked={on} onChange={() => toggle(id)} />
                <span className="wcp__main">
                  <span className="wcp__names">
                    <s>{playerName(data, r.transfer.playerOut)}</s> &rarr; <b>{playerName(data, id)}</b>
                  </span>
                  <small>
                    {info?.position ?? ""} &middot; {fmtMoney(r.transfer.priceIn)} &middot; {r.stillOwned ? "still in your squad" : `kept ${r.heldGws} GW${r.heldGws === 1 ? "" : "s"}`}
                  </small>
                  {why && <small className="wcp__why">Skipped: {skipReasonText(why, data)}</small>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="wcp__actions">
        <span className={`wcp__live delta delta--${tone}`} aria-live="polite">
          {fmtDelta(delta)} pts{extra > 0 ? ` \u00B7 ${extra} hit${extra === 1 ? "" : "s"} (\u2212${extra * data.hitCost})` : ""}
        </span>
        <button type="button" className="btn btn--ghost" onClick={() => view.setWcPick(gw, null)} disabled={!custom}>
          Reset to default
        </button>
        <button type="button" className="btn btn--primary" onClick={() => view.openPicker(null)}>
          Done
        </button>
      </div>
    </Modal>
  );
}

/** The "Choose your transfers" action shown wherever a No Wildcard plan is explained. */
export function PickButton({ onPick, stop }: { onPick: () => void; stop?: boolean }) {
  return (
    <span
      role="button"
      tabIndex={0}
      className="wcp__open"
      onClick={(e) => {
        if (stop) e.stopPropagation();
        onPick();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onPick();
        }
      }}
    >
      Choose your transfers
    </span>
  );
}
