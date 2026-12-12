import type { ChipName, PlayerId } from "../../engine/types";
import type { TreeView } from "../hooks/useTreeView";
import { BASE_W } from "../lib/canvasLayout";
import type { ForkNode } from "../lib/forks";
import { fmtDelta, fmtNum, toneGlyph, toneOf } from "../lib/format";
import { indentFor, trunkCardId } from "../lib/verticalModel";
import type { VBlock, VBody, VBranch, VCard, VGroup } from "../lib/verticalModel";
import type { TreeData } from "../model";
import { PitchCard } from "./PitchCard";
import { Blocked, BubbleBody } from "./StoryBits";

/** Everything the phone timeline's parts need, passed down once. */
export interface VCtx {
  data: TreeData;
  view: TreeView;
  /** Width of the thread column, in px (cards scale to fit it). */
  width: number;
  actualSquadAt: ReadonlyMap<number, ReadonlySet<PlayerId>>;
  actualChipAt: ReadonlyMap<number, ChipName | null>;
  /** Open or close a branch in place (levels 1 and 2). */
  toggle: (node: ForkNode) => void;
  /** Open a branch as its own full-screen route view (level 3 and deeper). */
  openRoute: (node: ForkNode) => void;
}

/** Cards shrink a little per level of indent so they still fit the column. */
export const cardScale = (width: number, level: number): number => Math.max(0.55, Math.min(1, (width - indentFor(level)) / BASE_W));

function Card({ b, ctx, isFirst }: { b: VCard; ctx: VCtx; isFirst: boolean }) {
  const { data, view } = ctx;
  const trunk = b.routeId === "actual";
  const first = b.seg.gws[0];
  const squad = ctx.actualSquadAt.get(b.seg.from);
  const differs = trunk ? undefined : new Set(first.squad.filter((p) => !squad?.has(p)));
  const missed = trunk ? null : ctx.actualChipAt.get(b.seg.from);
  const detail = view.detail;
  const open = detail?.routeId === b.routeId && detail.gw >= b.seg.from && detail.gw <= b.seg.to;
  return (
    <div className={`vcard${trunk ? " vcard--trunk" : ""}`} id={trunk ? trunkCardId(b.seg) : undefined} data-vt-card={trunk ? b.seg.from : undefined}>
      <PitchCard
        flow
        data={data}
        seg={b.seg}
        scale={cardScale(ctx.width, b.level)}
        branch={!trunk}
        root={trunk && isFirst}
        differs={differs}
        missedChip={missed && !first.chip ? missed : null}
        isOpen={open}
        onOpen={() => view.openGw(b.routeId, b.seg.from)}
      />
    </div>
  );
}

/** A branch while it is closed: the question and where it would have ended. */
function Ghost({ item, ctx }: { item: VBranch; ctx: VCtx }) {
  const n = item.node;
  const tone = toneOf(n.deltaParent);
  const nested = item.level > 1;
  const open = () => (item.inline ? ctx.toggle(n) : ctx.openRoute(n));
  return (
    <button type="button" className={`gc gc--v gc--${tone}${nested ? " gc--nested" : ""}`} onClick={open} aria-expanded={item.inline ? false : undefined}>
      {n.from && <span className="gc__from">from: {n.from}</span>}
      <span className="gc__q">{n.label}</span>
      <span className="gc__delta">
        <i aria-hidden>{toneGlyph(tone)}</i>{" "}
        {nested ? (n.deltaParent === 0 ? "Same as this branch" : `${fmtDelta(n.deltaParent)} vs this branch`) : n.deltaParent === 0 ? "Same result" : `${fmtDelta(n.deltaParent)} pts`}
      </span>
      <span className="gc__sub">
        {nested ? (
          <>
            {fmtDelta(n.deltaSeason)} vs your season &middot; ends on {fmtNum(n.route.total)}
          </>
        ) : (
          <>
            ends on {fmtNum(n.route.total)} vs your {fmtNum(ctx.data.actual.total)}
          </>
        )}
      </span>
      <Blocked node={n} />
      <span className="gc__go">{item.inline ? "See the route \u203A" : "Open this route \u203A"}</span>
    </button>
  );
}

function End({ body, node, data }: { body: VBody; node: ForkNode; data: TreeData }) {
  const tone = toneOf(node.deltaParent);
  return (
    <footer className="vbr__end">
      {body.end.kind === "rejoin" ? (
        <span>
          &#8617; Rejoins {node.parentId ? "the branch it came from" : "your season"} at GW{body.end.gw}
        </span>
      ) : (
        <span>Ends GW{data.latestGw}</span>
      )}
      <b>{fmtNum(node.route.total)} pts</b>
      <em className={`delta delta--${tone}`}>
        {toneGlyph(tone)} {fmtDelta(node.deltaParent)}
        {node.parentId ? ` vs this branch \u00B7 ${fmtDelta(node.deltaSeason)} vs your season` : " vs your season"}
      </em>
    </footer>
  );
}

/** The header of an opened route: what it asks, what it did, and what it blocked. */
export function RouteHeader({ node, data, onCollapse, collapseLabel = "Collapse" }: { node: ForkNode; data: TreeData; onCollapse?: () => void; collapseLabel?: string }) {
  const tone = toneOf(node.deltaParent);
  const nested = node.depth > 0;
  return (
    <header className="vbr__head">
      {node.from && <span className="bl__from">from: {node.from}</span>}
      <h4>{node.label}</h4>
      <p className={`delta delta--${tone}`}>
        {toneGlyph(tone)} {nested ? `${fmtDelta(node.deltaParent)} vs this branch` : `${fmtDelta(node.deltaParent)} pts by GW${data.latestGw}`}
        {nested && <span className="vbr__season"> &middot; {fmtDelta(node.deltaSeason)} vs your season</span>}
      </p>
      <Blocked node={node} inline />
      {onCollapse && (
        <button type="button" className="vbr__collapse" onClick={onCollapse}>
          {collapseLabel} &times;
        </button>
      )}
    </header>
  );
}

/** An opened branch: its own thread, indented, with its cards stacked downward. */
function Branch({ item, ctx }: { item: VBranch; ctx: VCtx }) {
  const n = item.node;
  const tone = toneOf(n.deltaParent);
  return (
    <section className={`vbr vbr--${tone}`} id={`vb-${n.id}`} aria-label={n.label}>
      <RouteHeader node={n} data={ctx.data} onCollapse={() => ctx.toggle(n)} />
      <VBlocks blocks={item.body!.blocks} ctx={ctx} />
      <End body={item.body!} node={n} data={ctx.data} />
    </section>
  );
}

function Group({ g, ctx }: { g: VGroup; ctx: VCtx }) {
  return (
    <div className={`vgrp${g.swipe ? " vgrp--swipe" : ""}`}>
      {g.note && <p className="vgrp__note">{g.items.length} what-ifs from here overlap. Each one is a separate what-if, so don&rsquo;t add them up.</p>}
      <div className="vgrp__items">
        {g.items.map((item) => (
          <div key={item.node.id} className={`vgrp__item${item.expanded ? " is-open" : ""}`} id={`vg-${item.node.id}`}>
            {item.expanded && item.body ? <Branch item={item} ctx={ctx} /> : <Ghost item={item} ctx={ctx} />}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A run of cards, connector bubbles and branch groups, top to bottom. */
export function VBlocks({ blocks, ctx }: { blocks: VBlock[]; ctx: VCtx }) {
  return (
    <>
      {blocks.map((b, i) => {
        if (b.type === "card") return <Card key={b.key} b={b} ctx={ctx} isFirst={i === 0 && b.level === 0} />;
        if (b.type === "bubble") {
          return (
            <div key={b.key} className="sb vbub">
              <BubbleBody gw={b.gw} items={b.items} />
            </div>
          );
        }
        return <Group key={b.key} g={b} ctx={ctx} />;
      })}
    </>
  );
}

/** The route view's body (a level-3 route opened on its own page). */
export function RouteBody({ node, body, ctx }: { node: ForkNode; body: VBody; ctx: VCtx }) {
  return (
    <div className="vroute__body">
      <VBlocks blocks={body.blocks} ctx={ctx} />
      <End body={body} node={node} data={ctx.data} />
    </div>
  );
}
