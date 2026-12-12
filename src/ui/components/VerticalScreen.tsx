import { useState } from "react";
import type { ChipName, PlayerId } from "../../engine/types";
import type { TreeView } from "../hooks/useTreeView";
import { BASE_W } from "../lib/canvasLayout";
import type { ForkNode } from "../lib/forks";
import { fmtDelta, fmtNum, toneGlyph, toneOf } from "../lib/format";
import { arrowLabel, arrowSide, cardId, endId } from "../lib/verticalModel";
import type { ArrowSide, VBlock, VCard, VFan, VScreen } from "../lib/verticalModel";
import type { TreeData } from "../model";
import { PitchCard } from "./PitchCard";
import { Blocked, BubbleBody } from "./StoryBits";

/** Everything a screen's parts need, passed down once. */
export interface VCtx {
  data: TreeData;
  view: TreeView;
  /** Width of the screen's column, in px (cards scale to fit it). */
  width: number;
  actualSquadAt: ReadonlyMap<number, ReadonlySet<PlayerId>>;
  actualChipAt: ReadonlyMap<number, ChipName | null>;
  /** Tap on an arrow: open that route as its own screen, sliding in from `side`. */
  onOpen: (node: ForkNode, side: ArrowSide) => void;
}

export const cardScale = (width: number): number => Math.max(0.6, Math.min(1, width / BASE_W));

function Card({ b, ctx, screenId, isFirst }: { b: VCard; ctx: VCtx; screenId: string; isFirst: boolean }) {
  const { data, view } = ctx;
  const own = b.routeId === "actual";
  const first = b.seg.gws[0];
  const squad = ctx.actualSquadAt.get(b.seg.from);
  const differs = own ? undefined : new Set(first.squad.filter((p) => !squad?.has(p)));
  const missed = own ? null : ctx.actualChipAt.get(b.seg.from);
  const detail = view.detail;
  const open = detail?.routeId === b.routeId && detail.gw >= b.seg.from && detail.gw <= b.seg.to;
  return (
    <div className="vcard" id={cardId(screenId, b.seg)} data-vt-card={b.seg.from}>
      <PitchCard
        flow
        data={data}
        seg={b.seg}
        scale={cardScale(ctx.width)}
        branch={!own}
        root={own && isFirst}
        differs={differs}
        missedChip={missed && !first.chip ? missed : null}
        isOpen={open}
        onOpen={() => view.openGw(b.routeId, b.seg.from)}
      />
    </div>
  );
}

/** One arrow leaving the trunk: the change in points in big type, and the question at its tip. Tap to open the route. */
function Arrow({ node, side, ctx }: { node: ForkNode; side: ArrowSide; ctx: VCtx }) {
  const d = node.deltaParent;
  const tone = toneOf(d);
  const vs = node.depth > 0 ? "vs this branch" : "vs your season";
  return (
    <button
      type="button"
      className={`varrow varrow--${side} varrow--${tone}`}
      onClick={() => ctx.onOpen(node, side)}
      aria-label={`${arrowLabel(node)}: ${d === 0 ? "no difference" : `${fmtDelta(d)} points ${vs}`}. Open this route`}
    >
      <svg className="varrow__svg" viewBox="0 0 62 48" aria-hidden focusable="false">
        <path d="M62 4 L8 38" className="varrow__line" />
        <path d="M20 38.6 L6.5 40.6 L11.6 27.6" className="varrow__head" />
      </svg>
      <span className="varrow__delta">
        <i aria-hidden>{toneGlyph(tone)}</i>
        {fmtDelta(d)}
      </span>
      <span className="varrow__q">{arrowLabel(node)}</span>
    </button>
  );
}

/** The arrows at one Decision Point: minus points to the left, plus points to the right. */
function Fan({ fan, ctx }: { fan: VFan; ctx: VCtx }) {
  const [info, setInfo] = useState(false);
  return (
    <div className="vfan" id={`vfan-${fan.key}`}>
      <div className="vfan__side vfan__side--left">
        {fan.left.map((n) => (
          <Arrow key={n.id} node={n} side="left" ctx={ctx} />
        ))}
      </div>
      <div className="vfan__side vfan__side--right">
        {fan.right.map((n) => (
          <Arrow key={n.id} node={n} side={arrowSide(n.deltaParent)} ctx={ctx} />
        ))}
      </div>
      {fan.note && (
        <div className="vfan__foot">
          <button type="button" className="vfan__info" aria-expanded={info} aria-label="About these what-ifs" onClick={() => setInfo((v) => !v)}>
            i
          </button>
          {info && <p className="vfan__note">These overlap. Each one is a separate what-if, so don&rsquo;t add them up.</p>}
        </div>
      )}
    </div>
  );
}

function Blocks({ blocks, ctx, screenId }: { blocks: VBlock[]; ctx: VCtx; screenId: string }) {
  return (
    <>
      {blocks.map((b, i) => {
        if (b.type === "card") return <Card key={b.key} b={b} ctx={ctx} screenId={screenId} isFirst={i === 0} />;
        if (b.type === "bubble") {
          return (
            <div key={b.key} className="sb vbub">
              <BubbleBody gw={b.gw} items={b.items} />
            </div>
          );
        }
        return <Fan key={b.key} fan={b} ctx={ctx} />;
      })}
    </>
  );
}

/** Where a route starts: what it changes and what it blocked. */
function Intro({ node }: { node: ForkNode }) {
  const tone = toneOf(node.deltaSeason);
  return (
    <section className={`vintro vintro--${tone}`}>
      <span className="vintro__eyebrow">This route</span>
      <h3>{node.label}</h3>
      <p className={`delta delta--${tone}`}>
        {toneGlyph(tone)} {node.deltaSeason === 0 ? "Same as your season" : `${fmtDelta(node.deltaSeason)} vs your season`}
      </p>
      {node.depth > 0 && <p className="vintro__sub">{fmtDelta(node.deltaParent)} vs {node.from ? `the route where you ${node.from}` : "this branch"}</p>}
      <Blocked node={node} inline />
      <p className="vintro__sub">Same as your real season up to GW{node.startGw}. From here it is replayed with this change.</p>
    </section>
  );
}

function End({ screen, ctx }: { screen: VScreen; ctx: VCtx }) {
  const { data } = ctx;
  if (screen.end.kind === "result") {
    return (
      <section className="vresult" id={endId(screen.id)} aria-label="Where you ended">
        <span className="vresult__eyebrow">Where you ended</span>
        <b className="vresult__total">{fmtNum(data.actual.total)}</b>
        <span className="vresult__unit">points after GW{data.latestGw}</span>
      </section>
    );
  }
  const n = screen.node!;
  const tone = toneOf(n.deltaSeason);
  return (
    <section className={`vend vend--${tone}`} id={endId(screen.id)}>
      <span className="vend__eyebrow">{screen.end.kind === "rejoin" ? `Back on ${n.parentId ? "the route you came from" : "your season"} at GW${screen.end.gw}` : `Ends after GW${data.latestGw}`}</span>
      <b className="vend__total">{fmtNum(n.route.total)}</b>
      <span className="vend__unit">points on this route</span>
      <em className={`delta delta--${tone}`}>
        {toneGlyph(tone)} {n.deltaSeason === 0 ? "Same as your season" : `${fmtDelta(n.deltaSeason)} vs your ${fmtNum(data.actual.total)}`}
      </em>
    </section>
  );
}

/** One route as a column: a centred line with cards, connector bubbles and arrows, then where it ends. */
export function VerticalScreen({ screen, ctx }: { screen: VScreen; ctx: VCtx }) {
  return (
    <div className="vs" data-screen={screen.id}>
      {screen.node && <Intro node={screen.node} />}
      <div className="vs__col">
        <Blocks blocks={screen.blocks} ctx={ctx} screenId={screen.id} />
        <End screen={screen} ctx={ctx} />
      </div>
    </div>
  );
}
