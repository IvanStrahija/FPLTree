import { useEffect, useMemo, useState } from "react";
import type { PlayerId, Position, ScoredPick } from "../../engine/types";
import type { TreeView } from "../hooks/useTreeView";
import type { TreeData } from "../model";
import { CHIP_LABEL, CHIP_SHORT, SKIP_TEXT, fmtDelta, fmtMoney, fmtNum, toneGlyph, toneOf } from "../lib/format";
import { ACTUAL_ID, branchSubtitle, playerName } from "../lib/routes";
import { PickButton } from "./WildcardPicker";
import { branchQuestion } from "../lib/story";
import { isWildcardDecision, planText, wildcardQuestion } from "../lib/wildcard";

type LineupView = "chosen" | "final";
const ROWS: Position[] = ["FWD", "MID", "DEF", "GKP"];

interface TileProps {
  pick: ScoredPick;
  data: TreeData;
  captain: PlayerId | null;
  vice: PlayerId | null;
  effective: PlayerId | null;
  /** Name of the player the Actual Route has in this slot, when it differs. */
  instead: string | null;
  sub: "in" | "out" | null;
  benchCounts: boolean;
}

function Tile({ pick, data, captain, vice, effective, instead, sub, benchCounts }: TileProps) {
  const info = data.players[pick.player];
  const club = info ? data.clubs[info.club]?.shortName : "";
  const armband = pick.player === effective && pick.multiplier > 1;
  const counted = pick.multiplier > 0;
  const total = pick.points * pick.multiplier;
  return (
    <li
      className={[
        "tile",
        instead ? "tile--differs" : "",
        sub ? `tile--sub-${sub}` : "",
        !counted && !benchCounts ? "tile--idle" : "",
        armband ? "tile--armband" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span className="tile__name">{info?.webName ?? `#${pick.player}`}</span>
      <span className="tile__club">{club}</span>
      <span className="tile__pts">
        {fmtNum(pick.points)}
        {pick.multiplier > 1 && <small>&times;{pick.multiplier}</small>}
      </span>
      {pick.multiplier > 1 && <span className="tile__total">{fmtNum(total)}</span>}
      <span className="tile__badges">
        {pick.player === captain && <b className="badge badge--c" title="Captain">C</b>}
        {pick.player === vice && <b className="badge badge--v" title="Vice-captain">V</b>}
        {sub === "in" && <b className="badge badge--in" title="Auto-subbed on">&uarr;</b>}
        {sub === "out" && <b className="badge badge--out" title="Auto-subbed off">&darr;</b>}
      </span>
      {instead && <span className="tile__instead">not {instead}</span>}
    </li>
  );
}

export function GwDetail({ view }: { view: TreeView }) {
  const { detail, data } = view;
  const [lineup, setLineup] = useState<LineupView>("final");
  const close = () => view.setDetail(null);

  useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && view.setDetail(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detail, view]);

  const route = detail ? view.routes.get(detail.routeId) : undefined;
  const branch = detail ? view.branchById.get(detail.routeId) : undefined;
  const rg = route?.gameweeks.find((g) => g.gameweek === detail?.gw);
  const arg = data.actual.gameweeks.find((g) => g.gameweek === detail?.gw);

  const realRg = useMemo(
    () => (rg?.lensApplied && detail ? view.realRoute(detail.routeId)?.gameweeks.find((g) => g.gameweek === detail.gw) : undefined),
    [rg, detail, view],
  );

  const diff = useMemo(() => {
    if (!rg || !arg || detail?.routeId === ACTUAL_ID) return null;
    const actualSquad = new Set(arg.squad);
    const routeSquad = new Set(rg.squad);
    const insteadBySlot = new Map<number, string>();
    for (const p of rg.lineup) {
      const a = arg.lineup.find((x) => x.chosenSlot === p.chosenSlot);
      if (a && a.player !== p.player && !actualSquad.has(p.player)) insteadBySlot.set(p.chosenSlot, playerName(data, a.player));
    }
    return {
      routeOnly: rg.squad.filter((p) => !actualSquad.has(p)),
      actualOnly: arg.squad.filter((p) => !routeSquad.has(p)),
      insteadBySlot,
    };
  }, [rg, arg, detail?.routeId, data]);

  if (!detail || !route || !rg || !arg) return null;

  const isActual = detail.routeId === ACTUAL_ID;
  const bboost = rg.chip === "bboost";
  const vice = !rg.lensApplied || rg.lensApplied === "xi" ? rg.viceCaptain : null;
  const delta = rg.netPoints - arg.netPoints;
  const revertedHere = (branch?.decisions ?? []).filter((d) => d.gameweek === rg.gameweek);

  const chosen = lineup === "chosen";
  const slotOf = (p: ScoredPick) => (chosen ? p.chosenSlot : p.slot);
  const xi = rg.lineup.filter((p) => slotOf(p) <= 11);
  const bench = rg.lineup.filter((p) => slotOf(p) > 11).sort((a, b) => slotOf(a) - slotOf(b));
  const subOf = (p: ScoredPick): "in" | "out" | null => (p.autoSubbedIn ? "in" : p.autoSubbedOut ? "out" : null);
  const tile = (p: ScoredPick, benchRow = false) => (
    <Tile
      key={p.player}
      pick={p}
      data={data}
      captain={rg.lensApplied ? rg.effectiveCaptain : rg.captain}
      vice={vice}
      effective={rg.effectiveCaptain}
      instead={diff?.insteadBySlot.get(p.chosenSlot) ?? null}
      sub={subOf(p)}
      benchCounts={bboost && benchRow}
    />
  );

  const captainNote =
    !rg.lensApplied && rg.captain !== null && rg.effectiveCaptain !== rg.captain
      ? rg.effectiveCaptain === null
        ? `${playerName(data, rg.captain)} didn't play and neither did the vice-captain: no captain points.`
        : `${playerName(data, rg.captain)} didn't play, so ${playerName(data, rg.effectiveCaptain)} took the armband.`
      : null;

  const step = (n: number) => view.setDetail({ routeId: detail.routeId, gw: detail.gw + n });
  const first = route.gameweeks[0].gameweek;
  const last = route.gameweeks.at(-1)!.gameweek;
  const nTransfers = rg.transfersApplied.length;
  // a reverted Wildcard reads as the question it asks, not as "If you hadn't: No Wildcard"
  const wcQuestion = branch && isWildcardDecision(branch.decisions[0]) && branch.policy === "follow-slot" ? branchQuestion(branch, data) : null;
  const plan = rg.wildcardPlan ? planText(rg.wildcardPlan, data, route.key.wildcardPick !== undefined) : null;

  return (
    <>
      <div className="gw__backdrop" onClick={close} aria-hidden />
      <aside className="gw" aria-label={`Gameweek ${rg.gameweek} detail`}>
        <header className="gw__head">
          <div className="gw__nav">
            <button type="button" className="iconbtn" onClick={() => step(-1)} disabled={detail.gw <= first} aria-label="Previous gameweek">
              &lsaquo;
            </button>
            <h2 className="gw__title">GW{rg.gameweek}</h2>
            <button type="button" className="iconbtn" onClick={() => step(1)} disabled={detail.gw >= last} aria-label="Next gameweek">
              &rsaquo;
            </button>
          </div>
          <button type="button" className="iconbtn gw__close" onClick={close} aria-label="Close detail">
            &times;
          </button>
        </header>

        <p className="gw__route">
          {isActual ? (
            <>
              <b>Actual Route</b> <span className="muted">what you played</span>
            </>
          ) : (
            <>
              <b>{wcQuestion ?? `If you hadn\u2019t: ${branch?.title}`}</b> <span className="muted">{branch ? branchSubtitle(branch) : ""}</span>
            </>
          )}
        </p>
        {!isActual && (
          <button type="button" className="gw__switch" onClick={() => view.setDetail({ routeId: ACTUAL_ID, gw: detail.gw })}>
            Show the Actual Route for GW{rg.gameweek}
          </button>
        )}

        <div className="gw__score">
          <div>
            <span className="gw__big">{rg.netPoints}</span>
            <span className="muted"> pts</span>
          </div>
          <dl>
            <div>
              <dt>Gross</dt>
              <dd>{rg.grossPoints}</dd>
            </div>
            <div>
              <dt>Hit</dt>
              <dd>{rg.hitPoints > 0 ? `\u2212${rg.hitPoints}` : "0"}</dd>
            </div>
            {!isActual && (
              <div>
                <dt>vs Actual</dt>
                <dd className={`delta delta--${toneOf(delta)}`}>
                  {toneGlyph(toneOf(delta))} {fmtDelta(delta)}
                </dd>
              </div>
            )}
          </dl>
        </div>

        <div className="gw__tags">
          {rg.lensApplied && (
            <span className="pill pill--lens" title="Re-scored with hindsight picks">
              {rg.lensApplied === "captain" ? "Best Captain view" : rg.lensApplied === "xi" ? "Best 11 view" : "Best Captain + Best 11 view"}
              {realRg && realRg.netPoints !== rg.netPoints && <> &middot; you scored {realRg.netPoints}</>}
            </span>
          )}
          {rg.chip && <span className="pill pill--chip">{CHIP_LABEL[rg.chip]}</span>}
          {rg.chip !== arg.chip && arg.chip && !isActual && <span className="pill pill--ghost">Actual played {CHIP_LABEL[arg.chip]}</span>}
          {rg.converged && !isActual && <span className="pill pill--ok">Same squad as Actual</span>}
          {rg.hitPoints > 0 && <span className="pill pill--down">{`\u2212${rg.hitPoints} hit`}</span>}
        </div>

        <div className="gw__lineuphead">
          <h3>Lineup</h3>
          <div className="seg seg--sm" role="group" aria-label="Lineup version">
            <button type="button" className={`seg__btn${chosen ? " is-on" : ""}`} aria-pressed={chosen} onClick={() => setLineup("chosen")}>
              Chosen
            </button>
            <button type="button" className={`seg__btn${!chosen ? " is-on" : ""}`} aria-pressed={!chosen} onClick={() => setLineup("final")}>
              After auto-subs
            </button>
          </div>
        </div>

        <div className="pitch">
          {ROWS.map((pos) => {
            const picks = xi.filter((p) => data.players[p.player]?.position === pos).sort((a, b) => slotOf(a) - slotOf(b));
            return (
              <ul key={pos} className="pitch__row">
                {picks.map((p) => tile(p))}
              </ul>
            );
          })}
        </div>
        <div className="bench">
          <span className="bench__label">{bboost ? "Bench (all count: Bench Boost)" : "Bench"}</span>
          <ul className="bench__row">{bench.map((p) => tile(p, true))}</ul>
        </div>

        <ul className="gw__legend" aria-label="Legend">
          <li><b className="badge badge--c">C</b> captain</li>
          <li><b className="badge badge--v">V</b> vice</li>
          <li><b className="badge badge--in">&uarr;</b> on</li>
          <li><b className="badge badge--out">&darr;</b> off</li>
          {!isActual && <li><i className="swatch swatch--differs" /> differs from Actual</li>}
        </ul>

        <section className="gw__sec">
          <h3>Captaincy</h3>
          <p>
            <b>C</b> {(rg.lensApplied ? rg.effectiveCaptain : rg.captain) !== null ? playerName(data, (rg.lensApplied ? rg.effectiveCaptain : rg.captain)!) : "none"}
            {rg.lensApplied && rg.captain !== null && rg.captain !== rg.effectiveCaptain && <span className="muted"> (you picked {playerName(data, rg.captain)})</span>}
            {vice !== null && (
              <>
                {" \u00B7 "}
                <b>V</b> {playerName(data, vice)}
              </>
            )}
            {rg.effectiveCaptain !== null && (
              <>
                {" \u00B7 scored "}
                <b>{playerName(data, rg.effectiveCaptain)}</b> &times;{rg.chip === "3xc" ? 3 : 2}
              </>
            )}
          </p>
          {captainNote && <p className="gw__note">{captainNote}</p>}
          {rg.captainMovedToVice && (
            <p className="gw__note">Armband moved to your vice-captain. You wouldn&apos;t have captained a player you almost sold.</p>
          )}
          {rg.chip && <p className="muted">{CHIP_SHORT[rg.chip]}: {CHIP_LABEL[rg.chip]} played this week.</p>}
        </section>

        {diff && (diff.routeOnly.length > 0 || diff.actualOnly.length > 0) && (
          <section className="gw__sec">
            <h3>Different from the Actual Route</h3>
            <ul className="gw__list">
              {diff.routeOnly.map((p, i) => (
                <li key={p}>
                  <span className="hl">{playerName(data, p)}</span> instead of {diff.actualOnly[i] !== undefined ? <b>{playerName(data, diff.actualOnly[i])}</b> : "\u2013"}
                </li>
              ))}
            </ul>
          </section>
        )}

        {rg.wildcardPlan && (
          <section className="gw__sec">
            <h3>Instead of the Wildcard</h3>
            <p>
              {wildcardQuestion(rg.wildcardPlan, { custom: route.key.wildcardPick !== undefined })}. The transfers below are the ones you&rsquo;d have made, on the Wildcard signings {route.key.wildcardPick !== undefined ? "you picked" : "you held longest"}.
            </p>
            <PickButton onPick={() => view.openPicker(rg.gameweek)} />
            <ul className="gw__list">
              {plan && plan.notMade > 0 && <li>Not made: {plan.notMade} more of the Wildcard&rsquo;s transfers</li>}
            </ul>
          </section>
        )}

        <section className="gw__sec">
          <h3>
            Transfers <span className="muted">{rg.gameweek === 1 ? "squad selection" : `${rg.freeTransfers} free before this GW`}</span>
          </h3>
          {nTransfers === 0 && rg.transfersSkipped.length === 0 && revertedHere.length === 0 && <p className="muted">No transfers.</p>}
          <ul className="gw__list">
            {rg.transfersApplied.map((t) => (
              <li key={`${t.playerOut}>${t.playerIn}`}>
                <span className="tr tr--out">{playerName(data, t.playerOut)}</span> &rarr; <span className="tr tr--in">{playerName(data, t.playerIn)}</span>
                <small>
                  {fmtMoney(t.priceOut)} &rarr; {fmtMoney(t.priceIn)}
                </small>
              </li>
            ))}
            {revertedHere.map((d) => (
              <li key={d.id} className="is-reverted">
                <span>Not made on this route:</span> {d.kind === "transfer" ? `${playerName(data, d.transfer.playerOut)} \u2192 ${playerName(data, d.transfer.playerIn)}` : d.kind === "chip" ? CHIP_LABEL[d.chip] : `${d.transfers.length} transfers`}
              </li>
            ))}
            {rg.transfersSkipped.map(({ transfer: t, reason }) => (
              <li key={`s${t.playerOut}>${t.playerIn}`} className="is-skipped">
                <b className="skip">Skipped</b> {playerName(data, t.playerOut)} &rarr; {playerName(data, t.playerIn)}
                <small>{SKIP_TEXT[reason]}</small>
              </li>
            ))}
          </ul>
          {rg.hitPoints > 0 && (
            <p className="gw__note">
              {nTransfers} transfers with {rg.freeTransfers} free: {nTransfers - rg.freeTransfers} extra &times; {data.hitCost} = &minus;{rg.hitPoints}.
            </p>
          )}
          <p className="muted">Bank {fmtMoney(rg.bank)}</p>
        </section>
      </aside>
    </>
  );
}
