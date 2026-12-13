import type { KeyboardEvent } from "react";
import type { TreeData } from "../model";
import { fmtDelta, fmtNum, toneGlyph, toneOf } from "../lib/format";
import { hasKnockOns, laterSummary } from "../lib/knockons";
import { spanBaseName, spanTail } from "../lib/spanText";
import { lensPhrase } from "../lib/lensUi";
import type { LensChoice } from "../lib/lens";
import type { StoryItem } from "../lib/story";
import type { Bubble, BranchLayout, CanvasLayout } from "../lib/canvasLayout";
import type { ForkNode } from "../lib/forks";
import type { PlanText } from "../lib/wildcard";
import { PickButton } from "./WildcardPicker";

const activate = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fn();
  }
};

function Item({ item }: { item: StoryItem }) {
  switch (item.kind) {
    case "move":
      return (
        <li className="sb__move">
          <span className="sb__out">{item.out}</span>
          <i aria-label="out, in">&rarr;</i>
          <span className="sb__in">{item.in}</span>
        </li>
      );
    case "chip":
      return (
        <li className="sb__chip">
          <b>{item.title}</b> {item.detail}
        </li>
      );
    case "skip":
      return (
        <li className="sb__skip">
          <span>
            Skipped: {item.out} &rarr; {item.in}
          </span>
          <small>{item.why}</small>
        </li>
      );
    case "hit":
      return <li className="sb__hit">&minus;{item.points} pts hit</li>;
    default:
      return <li className="sb__note">{item.text}</li>;
  }
}

/** The words of a connector bubble: what happened at that gameweek. */
export function BubbleBody({ gw, items }: { gw: number; items: StoryItem[] }) {
  return (
    <>
      <h4>GW{gw}</h4>
      <ul>
        {items.map((it, i) => (
          <Item key={i} item={it} />
        ))}
      </ul>
    </>
  );
}

/** The words on a connector: what happened at that gameweek. */
export function StoryBubble({ bubble, branch }: { bubble: Bubble; branch?: boolean }) {
  return (
    <div className={`sb${branch ? " sb--branch" : ""}`} style={{ left: bubble.cx - bubble.w / 2, top: bubble.cy - bubble.h / 2, width: bubble.w, minHeight: bubble.h }}>
      <BubbleBody gw={bubble.gw} items={bubble.items} />
    </div>
  );
}

/** "Also blocked: ..." lines, in plain words. `short` leaves the later ones as a count. */
export function Blocked({ node, inline }: { node: ForkNode; inline?: boolean }) {
  const k = node.blocked;
  if (!hasKnockOns(k)) return null;
  const later = laterSummary(k);
  if (inline) {
    return (
      <span className="bl__blocked">
        <b>Also blocked:</b> {k.atFork.map((x) => x.text).join(" \u00B7 ")}
        {k.atFork.length > 0 && later ? " \u00B7 " : ""}
        {later}
      </span>
    );
  }
  return (
    <span className="gc__blocked">
      {k.atFork.length > 0 && <b>Also blocked</b>}
      {k.atFork.slice(0, 3).map((x) => (
        <span key={`${x.gw}${x.out}${x.in}`} className="gc__skip" title={x.text}>
          {x.out} &rarr; {x.in} <i>{x.why}</i>
        </span>
      ))}
      {later && <em>{later}</em>}
    </span>
  );
}

/** What a reverted Wildcard became: the free transfers made instead, and what was left out. */
export function PlanNote({ plan, inline, stack, onPick }: { plan: PlanText; inline?: boolean; stack?: boolean; onPick?: () => void }) {
  return (
    <>
    <span className={inline ? "bl__plan" : "gc__plan"}>
      <span>
        {plan.custom ? (
          <>
            <b>Your pick</b>: {plan.kept.length > 0 ? plan.kept.join(", ") : "none"}
            {plan.hits > 0 && ` \u00B7 ${plan.hits} hit${plan.hits === 1 ? "" : "s"} (\u2212${plan.hits * 4})`}
          </>
        ) : (
          <>
            <b>Kept</b> (players you held longest): {plan.kept.length > 0 ? plan.kept.join(", ") : "none"}
          </>
        )}
      </span>
      {!plan.custom && plan.notMade > 0 && (
        <span>
          {inline && !stack && " \u00B7 "}
          <b>Not made</b>: {plan.notMade} more
        </span>
      )}
      {plan.skipped.length > 0 && (
        <span>
          {inline && !stack && " \u00B7 "}
          <b>Skipped</b>: {plan.skipped.map((s) => `${s.name} (${s.why})`).join(", ")}
        </span>
      )}
    </span>
    {onPick && <PickButton onPick={onPick} stop />}
    </>
  );
}

/** A collapsed branch: its question and where it would have ended, by the latest GW. */
export function GhostCard({ b, data, hovered, dim, onToggle, onHover, onPick }: { b: BranchLayout; data: TreeData; hovered: boolean; dim: boolean; onToggle: () => void; onHover: (on: boolean) => void; onPick?: () => void }) {
  const tone = toneOf(b.delta);
  const { x, y, w, h } = b.ghost;
  const gwOnly = b.node.span === "gw";
  const inGw = gwOnly ? ` in GW${b.node.startGw}` : "";
  return (
    <button
      type="button"
      className={`gc gc--${tone}${b.depth > 0 ? " gc--nested" : ""}${hovered ? " is-hover" : ""}${dim ? " is-dim" : ""}`}
      style={{ left: x, top: y, width: w, height: h }}
      onClick={onToggle}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      aria-label={`${b.node.label}: ${fmtDelta(b.delta)} points ${b.depth > 0 ? `vs this branch${inGw}` : spanTail(b.node.span, b.node.startGw, data.latestGw)}. Show the route`}
    >
      {b.node.from && <span className="gc__from">from: {b.node.from}</span>}
      <span className="gc__q">{b.node.label}</span>
      <span className="gc__delta">
        <i aria-hidden>{toneGlyph(tone)}</i>{" "}
        {b.depth > 0
          ? b.delta === 0
            ? `Same as this branch${inGw}`
            : `${fmtDelta(b.delta)} vs this branch${inGw}`
          : b.delta === 0
            ? `Same result${inGw}`
            : `${fmtDelta(b.delta)} pts${inGw}`}
      </span>
      <span className="gc__sub">
        {gwOnly ? (
          b.depth > 0 ? (
            <>
              {fmtDelta(b.deltaSeason)} vs your GW{b.node.startGw} &middot; scores {fmtNum(b.node.spanTotal)}
            </>
          ) : (
            <>
              GW{b.node.startGw}: {fmtNum(b.node.spanTotal)} vs your {fmtNum(b.node.spanBase)}
            </>
          )
        ) : b.depth > 0 ? (
          <>
            {fmtDelta(b.deltaSeason)} vs your season &middot; ends on {fmtNum(b.total)}
          </>
        ) : (
          <>
            ends on {fmtNum(b.total)} vs your {fmtNum(data.actual.total)}
          </>
        )}
      </span>
      {b.node.plan && <PlanNote plan={b.node.plan} onPick={onPick} />}
      <Blocked node={b.node} />
      <span className="gc__go" aria-hidden>
        See the route &rsaquo;
      </span>
    </button>
  );
}

/** Title strip above an expanded branch row. */
export function BranchLabel({ b, data, dim, onToggle, onHover, onPick }: { b: BranchLayout; data: TreeData; dim: boolean; onToggle: () => void; onHover: (on: boolean) => void; onPick?: () => void }) {
  const tone = toneOf(b.delta);
  return (
    <div
      className={`bl bl--${tone}${dim ? " is-dim" : ""}`}
      style={{ left: b.label.x, top: b.label.y, height: b.label.h }}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
    >
      <div className="bl__top">
        {b.node.from && <span className="bl__from">from: {b.node.from}</span>}
        <b>{b.node.label}</b>
        <span className={`delta delta--${tone}`}>
          {toneGlyph(tone)}{" "}
          {b.depth > 0
            ? `${fmtDelta(b.delta)} vs this branch${b.node.span === "gw" ? ` in GW${b.node.startGw}` : ""}`
            : `${fmtDelta(b.delta)} pts ${spanTail(b.node.span, b.node.startGw, data.latestGw)}`}
        </span>
        {b.depth > 0 && <small className="bl__season">{fmtDelta(b.deltaSeason)} vs {spanBaseName(b.node.span, b.node.startGw)}</small>}
        <button type="button" onClick={onToggle} aria-label="Collapse this branch">
          Collapse &times;
        </button>
      </div>
      {b.node.plan && <PlanNote plan={b.node.plan} inline onPick={onPick} />}
      <Blocked node={b.node} inline />
    </div>
  );
}

export function OverlapNoteView({ x, y, count }: { x: number; y: number; count: number }) {
  return (
    <p className="on" style={{ left: x, top: y }}>
      {count} what-ifs from here overlap. Each one is a separate what-if, so don&rsquo;t add them up.
    </p>
  );
}

export function MergePill({ x, y, gw, tone, dim }: { x: number; y: number; gw: number; tone: string; dim?: boolean }) {
  return (
    <div className={`mp mp--${tone}${dim ? " is-dim" : ""}`} style={{ left: x, top: y }}>
      GW{gw} &middot; back on your squad
    </div>
  );
}

export function EndTag({ x, y, b, data, dim }: { x: number; y: number; b: BranchLayout; data: TreeData; dim?: boolean }) {
  const tone = toneOf(b.delta);
  const rejoin = b.endTag?.rejoinGw;
  return (
    <div className={`et et--${tone}${dim ? " is-dim" : ""}`} style={{ left: x, top: y }}>
      <span>{rejoin ? `back on ${b.depth > 0 ? "its parent" : "your squad"} at GW${rejoin}` : `ends GW${data.latestGw}`}</span>
      <b>{fmtNum(b.total)} pts</b>
      <em className={`delta delta--${tone}`}>
        {toneGlyph(tone)} {fmtDelta(b.delta)}
        {b.node.span === "gw" && ` in GW${b.node.startGw}`}
      </em>
    </div>
  );
}

export function ResultCard({ data, layout, lens, realTotal }: { data: TreeData; layout: CanvasLayout; lens: LensChoice; realTotal: number }) {
  const r = layout.result;
  const phrase = lensPhrase(lens);
  return (
    <section className={`rc${phrase ? " rc--lens" : ""}`} style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
      <span className="rc__eyebrow">{phrase ? "Where you'd have ended" : "Where you ended"}</span>
      <b className="rc__total">{fmtNum(data.actual.total)}</b>
      <span className="rc__unit">points after GW{data.latestGw}</span>
      {phrase ? (
        <p>
          If you&rsquo;d picked {phrase} every week. You actually scored <b>{fmtNum(realTotal)}</b>. The branches on the right show where each
          &ldquo;what if&rdquo; would have left you with the same hindsight picks.
        </p>
      ) : (
        <p>
          This is what you actually scored, after hits. The branches on the right show where each &ldquo;what if&rdquo; would have
          left you.
        </p>
      )}
    </section>
  );
}

export function EndingsList({
  data,
  layout,
  hover,
  onHover,
  onPick,
}: {
  data: TreeData;
  layout: CanvasLayout;
  hover: string | null;
  onHover: (id: string | null) => void;
  onPick: (id: string) => void;
}) {
  const rows = layout.branches.filter((b) => b.depth === 0).sort((a, b) => b.delta - a.delta);
  const l = layout.list;
  return (
    <section className="el" style={{ left: l.x, top: l.y, width: l.w, minHeight: l.h }}>
      <h3>If you&rsquo;d done it differently</h3>
      <p>
        {layout.branches[0]?.node.span === "gw"
          ? "How each change did in the gameweek it was made. Pick one to follow it."
          : `How each route ended, by GW${data.latestGw}. Pick one to follow it.`}
      </p>
      <ul>
        {rows.map((b) => {
          const tone = toneOf(b.delta);
          return (
            <li key={b.branch.id}>
              <button
                type="button"
                className={hover === b.branch.id ? "is-hover" : ""}
                onClick={() => onPick(b.branch.id)}
                onPointerEnter={() => onHover(b.branch.id)}
                onPointerLeave={() => onHover(null)}
                onKeyDown={activate(() => onPick(b.branch.id))}
              >
                <span className={`delta delta--${tone}`}>
                  {toneGlyph(tone)} {fmtDelta(b.delta)}
                </span>
                <span className="el__q">{b.node.label}</span>
                <small>GW{b.branch.startGw}</small>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
