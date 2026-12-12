import { memo } from "react";
import type { KeyboardEvent } from "react";
import type { ChipName, PlayerId, Position, ScoredPick } from "../../engine/types";
import type { TreeData } from "../model";
import { CHIP_LABEL, fmtNum } from "../lib/format";
import { segmentHits, segmentPoints } from "../lib/segments";
import type { Segment } from "../lib/segments";
import { BASE_H, BASE_W } from "../lib/canvasLayout";
import { Shirt } from "./Shirt";

const ROWS: Position[] = ["GKP", "DEF", "MID", "FWD"];

interface Props {
  data: TreeData;
  seg: Segment;
  /** Players that differ from what the Manager actually owned (highlighted on branches). */
  differs?: ReadonlySet<PlayerId>;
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
  onOpen: () => void;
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
export const PitchCard = memo(function PitchCard({ data, seg, differs, missedChip, isOpen, root, scale, dim, branch, x, y, flow, onOpen }: Props) {
  const first = seg.gws[0];
  const single = seg.gws.length === 1;
  const sorted = [...first.lineup].sort((a, b) => a.chosenSlot - b.chosenSlot);
  const xi = sorted.filter((p) => p.chosenSlot <= 11);
  const bench = sorted.filter((p) => p.chosenSlot > 11);
  const pointsOf = (id: PlayerId) => seg.gws.reduce((s, g) => s + (g.lineup.find((p) => p.player === id)?.points ?? 0), 0);
  const total = segmentPoints(seg);
  const hits = segmentHits(seg);
  const gwLabel = single ? `GW${seg.from}` : `GW${seg.from}\u2013GW${seg.to}`;

  const tile = (p: ScoredPick) => (
    <Tile
      key={p.player}
      pick={p}
      data={data}
      points={pointsOf(p.player)}
      mult={single ? p.multiplier : 1}
      captain={first.captain === p.player}
      vice={first.viceCaptain === p.player}
      isNew={differs?.has(p.player) ?? false}
    />
  );

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen();
    }
  };

  return (
    <article
      className={`pc${flow ? " pc--flow" : ""}${isOpen ? " is-open" : ""}${root ? " pc--root" : ""}${branch ? " pc--branch" : " pc--trunk"}${dim ? " is-dim" : ""}`}
      style={{ ...(flow ? {} : { left: x, top: y }), width: BASE_W * scale, height: BASE_H * scale, ["--s" as string]: scale }}
      role="button"
      tabIndex={0}
      aria-label={`${gwLabel} squad, ${total} points. Open details`}
      onClick={onOpen}
      onKeyDown={onKey}
    >
      <div className="pc__in">
      <header className="pc__head">
        <div className="pc__title">
          <h3>
            {gwLabel}
            {single && <span> squad</span>}
          </h3>
          <p>
            {single ? (root ? "Your starting squad" : "points this week") : `kept for ${seg.gws.length} gameweeks`}
            {hits > 0 && <em> &middot; incl. &minus;{hits} hit</em>}
          </p>
        </div>
        <div className="pc__total">
          <b>{fmtNum(total)}</b>
          <span>{single ? "pts" : `pts in ${seg.gws.length} GWs`}</span>
        </div>
      </header>
      <div className="pc__chips">
        {first.chip && <span className="pc__chip">{CHIP_LABEL[first.chip]}</span>}
        {!first.chip && missedChip && <span className="pc__chip pc__chip--ghost">no {CHIP_LABEL[missedChip]}</span>}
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
});
