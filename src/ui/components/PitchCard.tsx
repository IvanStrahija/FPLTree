import { memo } from "react";
import type { KeyboardEvent } from "react";
import type { ChipName, PlayerId, Position, ScoredPick } from "../../engine/types";
import type { TreeData } from "../model";
import { CHIP_LABEL, fmtNum } from "../lib/format";
import type { Segment } from "../lib/segments";
import { BASE_H, BASE_W } from "../lib/canvasLayout";
import { Shirt } from "./Shirt";

const ROWS: Position[] = ["GKP", "DEF", "MID", "FWD"];

interface Props {
  data: TreeData;
  seg: Segment;
  /** The squad the Manager actually owned this GW: players of a branch that aren't in it are highlighted. */
  actualSquad?: ReadonlySet<PlayerId>;
  /** Which route the card is on (passed back to onOpen, so one stable callback serves every card). */
  routeId: string;
  /** The Actual Route played this chip here but this route didn't. */
  missedChip?: ChipName | null;
  isOpen: boolean;
  root?: boolean;
  /** 1.2 on the trunk (the path you took), 0.9 on branches. */
  scale: number;
  /** Not on the highlighted path: faded. */
  dim?: boolean;
  branch?: boolean;
  x?: number;
  y?: number;
  /** Sits in the page flow (the phone layout) instead of being placed on the canvas. */
  flow?: boolean;
  onOpen: (routeId: string, gw: number) => void;
}

function Tile({ pick, data, points, mult, captain, vice, isNew }: { pick: ScoredPick; data: TreeData; points: number; mult: number; captain: boolean; vice: boolean; isNew: boolean }) {
  const info = data.players[pick.player];
  const club = info ? data.clubs[info.club]?.shortName : undefined;
  return (
    <li className={`pt${isNew ? " pt--new" : ""}`} title={`${info?.webName ?? ""}${club ? ` (${club})` : ""}`}>
      <span className="pt__shirt">
        <Shirt club={club} position={info?.position ?? "MID"} />
        {(captain || vice) && <b className={`pt__badge ${captain ? "pt__badge--c" : "pt__badge--v"}`}>{captain ? "C" : "V"}</b>}
      </span>
      <span className="pt__name">{info?.webName ?? `#${pick.player}`}</span>
      <span className="pt__pts">
        {fmtNum(points)}
        {mult > 1 && <small>&times;{mult}</small>}
      </span>
    </li>
  );
}

/** An FPL-style pitch: GK at the top, then DEF, MID, FWD, with the bench underneath. */
function sameProps(a: Props, b: Props): boolean {
  // The segment object is rebuilt whenever the layout is, but its gameweek is the same data: compare that instead.
  const keys = Object.keys(a) as (keyof Props)[];
  return a.seg.gws[0] === b.seg.gws[0] && keys.every((k) => k === "seg" || a[k] === b[k]);
}

export const PitchCard = memo(function PitchCard({ data, seg, actualSquad, routeId, missedChip, isOpen, root, scale, dim, branch, x, y, flow, onOpen }: Props) {
  // one card is one gameweek: its own points, the running total after it, and its own captain and vice-captain
  const first = seg.gws[0];
  const sorted = [...first.lineup].sort((a, b) => a.chosenSlot - b.chosenSlot);
  const xi = sorted.filter((p) => p.chosenSlot <= 11);
  const bench = sorted.filter((p) => p.chosenSlot > 11);
  const total = first.netPoints;
  const hits = first.hitPoints;
  const gwLabel = `GW${seg.from}`;

  const tile = (p: ScoredPick) => (
    <Tile
      key={p.player}
      pick={p}
      data={data}
      points={p.points}
      mult={p.multiplier}
      captain={(first.lensApplied ? first.effectiveCaptain : first.captain) === p.player}
      // under a lens the vice means nothing, except Best 11 alone where the real C/V rule still applies
      vice={(!first.lensApplied || first.lensApplied === "xi") && first.viceCaptain === p.player}
      isNew={actualSquad ? !actualSquad.has(p.player) && first.squad.includes(p.player) : false}
    />
  );

  const open = () => onOpen(routeId, seg.from);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open();
    }
  };

  return (
    <article
      className={`pc${flow ? " pc--flow" : ""}${isOpen ? " is-open" : ""}${root ? " pc--root" : ""}${branch ? " pc--branch" : " pc--trunk"}${dim ? " is-dim" : ""}`}
      style={{ ...(flow ? {} : { left: x, top: y }), width: BASE_W * scale, height: BASE_H * scale, ["--s" as string]: scale }}
      role="button"
      tabIndex={0}
      aria-label={`${gwLabel} squad, ${total} points. Open details`}
      onClick={open}
      onKeyDown={onKey}
    >
      <div className="pc__in">
      <header className="pc__head">
        <div className="pc__title">
          <h3>
            {gwLabel}
            <span> squad</span>
          </h3>
          <p>
            {root ? "Your starting squad" : "points this week"}
            {hits > 0 && <em> &middot; incl. &minus;{hits} hit</em>}
          </p>
        </div>
        <div className="pc__total">
          <b>{fmtNum(total)}</b>
          <span>pts</span>
        </div>
      </header>
      <div className="pc__chips">
        {first.chip && <span className="pc__chip">{CHIP_LABEL[first.chip]}</span>}
        {!first.chip && missedChip && <span className="pc__chip pc__chip--ghost">no {CHIP_LABEL[missedChip]}</span>}
        <span className="pc__run">
          Total <b>{fmtNum(first.cumulativePoints)}</b>
        </span>
      </div>
      <div className="pc__pitch">
        {ROWS.map((pos) => (
          <ul key={pos} className="pc__row">
            {xi.filter((p) => data.players[p.player]?.position === pos).map(tile)}
          </ul>
        ))}
      </div>
      <div className="pc__bench">
        <span>Bench</span>
        <ul className="pc__row">{bench.map(tile)}</ul>
      </div>
      </div>
    </article>
  );
}, sameProps);
