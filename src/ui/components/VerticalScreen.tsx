import { useId, useState } from "react";
import { useElementWidth } from "../hooks/useElementWidth";
import { branchOutline } from "../lib/arrowShape";
import type { ChipName, PlayerId } from "../../engine/types";
import type { TreeView } from "../hooks/useTreeView";
import { BASE_W } from "../lib/canvasLayout";
import type { ForkNode } from "../lib/forks";
import { fmtDelta, fmtNum, toneGlyph, toneOf } from "../lib/format";
import { spanBaseName } from "../lib/spanText";
import { lensPhrase } from "../lib/lensUi";
import { arrowLabel, arrowSide, cardId, endId } from "../lib/verticalModel";
import type { ArrowSide, VBlock, VCard, VFan, VScreen } from "../lib/verticalModel";
import type { TreeData } from "../model";
import { PitchCard } from "./PitchCard";
import { Blocked, BubbleBody, PlanNote } from "./StoryBits";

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
        routeId={b.routeId}
        actualSquad={own ? undefined : ctx.actualSquadAt.get(b.seg.from)}
        missedChip={missed && !first.chip ? missed : null}
        isOpen={open}
        onOpen={view.openGw}
      />
    </div>
  );
}

/** One arrow leaving the trunk: a long shaft down to the screen edge, with the change in points and the question under its tip. Tap to open the route. */
/** Height of the sweep, px (the label sits under it; keep in step with --rise in phone.css). */
const ARROW_RISE = 54;

function Arrow({ node, side, ctx, variant }: { node: ForkNode; side: ArrowSide; ctx: VCtx; variant: number }) {
  const d = node.deltaParent;
  const tone = toneOf(d);
  const vs = node.depth > 0 ? "vs this branch" : `vs ${spanBaseName(node.span, node.startGw)}`;
  const gid = useId();
  // The branch grows out of the trunk as thick as the trunk (same white) and tapers toward the arrowhead. It is a filled
  // shape drawn in real px: leave the trunk going down, then sweep out in a gentle S. Drawn for the left; mirrored for the right.
  const { ref, width } = useElementWidth<HTMLButtonElement>(340);
  const w = Math.max(60, width / 2 - 3);
  const mirror = side === "right";
  const head = side === "left" ? "M12 1.5 L2 11 L12 20.5" : "M12 1.5 L22 11 L12 20.5";
  return (
    <button
      type="button"
      ref={ref}
      className={`varrow varrow--${side} varrow--${tone}`}
      onClick={() => ctx.onOpen(node, side)}
      aria-label={`${arrowLabel(node)}: ${d === 0 ? "no difference" : `${fmtDelta(d)} points ${vs}`}. Open this route`}
    >
      <svg className="varrow__shaft" width={w + 6} height={ARROW_RISE} viewBox={`0 0 ${w + 6} ${ARROW_RISE}`} aria-hidden focusable="false">
        <defs>
          {/* white at the trunk, out to the branch colour at the arrowhead (in the svg's own coordinates, so it works both ways) */}
          <linearGradient id={`${gid}-g`} gradientUnits="userSpaceOnUse" x1={w} y1="0" x2="0" y2="0">
            <stop offset="0" style={{ stopColor: "var(--trunk, #f6fbe9)" }} />
            <stop offset="0.8" style={{ stopColor: "var(--c)" }} />
          </linearGradient>
        </defs>
        <path d={branchOutline(w, ARROW_RISE, variant)} transform={mirror ? `translate(${w + 6} 0) scale(-1 1)` : undefined} fill={`url(#${gid}-g)`} />
      </svg>
      <svg className="varrow__head" viewBox="0 0 24 22" aria-hidden focusable="false">
        <path d={head} />
      </svg>
      <span className="varrow__label">
        <span className="varrow__delta">
          <i aria-hidden>{toneGlyph(tone)}</i>
          {fmtDelta(d)}
          <small> pts</small>
        </span>
        <span className="varrow__q">{arrowLabel(node)}</span>
      </span>
    </button>
  );
}

/** The arrows at one Decision Point: minus points down-left, plus points down-right, one under the other. */
function Fan({ fan, ctx }: { fan: VFan; ctx: VCtx }) {
  const [info, setInfo] = useState(false);
  return (
    <div className="vfan" id={`vfan-${fan.key}`}>
      {fan.left.map((n, i) => (
        <Arrow key={n.id} node={n} side="left" ctx={ctx} variant={i} />
      ))}
      {fan.right.map((n, i) => (
        <Arrow key={n.id} node={n} side={arrowSide(n.deltaParent)} ctx={ctx} variant={i} />
      ))}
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
function Intro({ node, view }: { node: ForkNode; view: TreeView }) {
  const tone = toneOf(node.deltaSeason);
  const base = spanBaseName(node.span, node.startGw);
  return (
    <section className={`vintro vintro--${tone}`}>
      <span className="vintro__eyebrow">This route</span>
      <h3>{node.label}</h3>
      <p className={`delta delta--${tone}`}>
        {toneGlyph(tone)} {node.deltaSeason === 0 ? `Same as ${base}` : `${fmtDelta(node.deltaSeason)} vs ${base}`}
      </p>
      {node.depth > 0 && <p className="vintro__sub">{fmtDelta(node.deltaParent)} vs {node.from ? `the route where you ${node.from}` : "this branch"}</p>}
      {node.plan && <PlanNote plan={node.plan} inline stack onPick={() => view.openPicker(node.startGw)} />}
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
        <span className="vresult__eyebrow">{lensPhrase(ctx.view.lens) ? "Where you'd have ended" : "Where you ended"}</span>
        <b className="vresult__total">{fmtNum(data.actual.total)}</b>
        <span className="vresult__unit">points after GW{data.latestGw}</span>
        {lensPhrase(ctx.view.lens) && (
          <span className="vresult__lens">
            If you&rsquo;d picked {lensPhrase(ctx.view.lens)} every week. You actually scored <b>{fmtNum(ctx.view.realData.actual.total)}</b>.
          </span>
        )}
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
        {toneGlyph(tone)}{" "}
        {n.span === "gw"
          ? n.deltaSeason === 0
            ? `Same as your GW${n.startGw}`
            : `${fmtDelta(n.deltaSeason)} in GW${n.startGw}`
          : n.deltaSeason === 0
            ? "Same as your season"
            : `${fmtDelta(n.deltaSeason)} vs your ${fmtNum(data.actual.total)}`}
      </em>
    </section>
  );
}

/** One route as a column: a centred line with cards, connector bubbles and arrows, then where it ends. */
export function VerticalScreen({ screen, ctx }: { screen: VScreen; ctx: VCtx }) {
  return (
    <div className="vs" data-screen={screen.id}>
      {screen.node && <Intro node={screen.node} view={ctx.view} />}
      <div className="vs__col">
        <Blocks blocks={screen.blocks} ctx={ctx} screenId={screen.id} />
        <End screen={screen} ctx={ctx} />
      </div>
    </div>
  );
}
