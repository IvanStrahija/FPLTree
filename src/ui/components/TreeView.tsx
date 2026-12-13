import { useMemo, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import type { ChipName, GameweekId } from "../../engine/types";
import type { TreeView as TreeViewState } from "../hooks/useTreeView";
import { useElementWidth } from "../hooks/useElementWidth";
import { CHIP_SHORT, fmtDelta, fmtNum, toneOf } from "../lib/format";
import { ACTUAL_ID, branchSubtitle } from "../lib/routes";
import { SELECTION_COLORS } from "../lib/colors";
import { LANE_H, PAD_L, PAD_T, layoutTree } from "../lib/treeLayout";
import type { PlacedBranch } from "../lib/treeLayout";

const additive = (e: MouseEvent | KeyboardEvent) => e.shiftKey || e.metaKey || e.ctrlKey;

export function TreeView({ view }: { view: TreeViewState }) {
  const { data, window: win, selected, hover } = view;
  const { ref, width } = useElementWidth<HTMLDivElement>(960);
  /** The chart scrolls sideways inside its card; a fade on the right edge says there is more until you reach the end. */
  const [atEnd, setAtEnd] = useState(false);

  const layout = useMemo(
    () => layoutTree(view.visibleRows, { width, latestGw: data.latestGw, collapsed: view.collapsed, selected }),
    [view.visibleRows, width, data.latestGw, view.collapsed, selected],
  );

  const points = useMemo(() => {
    const m = new Map<GameweekId, { chip: ChipName | null; transfers: number }>();
    for (const d of data.decisions) {
      const cur = m.get(d.gameweek) ?? { chip: null, transfers: 0 };
      if (d.kind === "chip") cur.chip = d.chip;
      else if (d.kind === "transfer") cur.transfers += 1;
      m.set(d.gameweek, cur);
    }
    return m;
  }, [data.decisions]);

  const { trunkY, x, jx, colW, labelX } = layout;
  const gws = Array.from({ length: data.latestGw }, (_, i) => i + 1);
  const focusing = hover !== null || selected.length > 0;
  const hiddenByFilters = view.rows.length - view.visibleRows.length;
  const collapsedHidden = view.visibleRows.length - layout.placed.length;

  // Draw highlighted branches last so they sit on top.
  const ordered = [...layout.placed].sort((a, b) => rank(a) - rank(b));
  function rank(p: PlacedBranch): number {
    const id = p.row.branch.id;
    return (selected.includes(id) ? 2 : 0) + (hover === id ? 1 : 0);
  }

  return (
    <div className="tree" ref={ref}>
      <div className={`tree__frame${atEnd ? " is-end" : ""}`}>
      <div
        className="tree__scroll"
        onScroll={(e) => {
          const el = e.currentTarget;
          setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
        }}
      >
        <svg
          className={`tree__svg${focusing ? " has-focus" : ""}`}
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="group"
          aria-label="Route tree: the Actual Route as a trunk with a branch for each decision"
        >
          {/* gameweek columns, dimmed outside the Comparison Window */}
          <g className="tree__cols">
            {gws.map((gw) => {
              const inside = gw >= win.from && gw <= win.to;
              return (
                <g key={gw}>
                  <rect
                    className={inside ? "col col--in" : "col col--out"}
                    x={x(gw) - colW / 2}
                    y={PAD_T - 22}
                    width={colW}
                    height={layout.height - PAD_T + 22}
                    data-odd={gw % 2 === 1 ? "" : undefined}
                  />
                  <text className={inside ? "axis" : "axis axis--out"} x={x(gw)} y={PAD_T - 28} textAnchor="middle">
                    {gw}
                  </text>
                </g>
              );
            })}
            <text className="axis axis--title" x={PAD_L - colW / 2 - 4} y={PAD_T - 28} textAnchor="end">
              GW
            </text>
          </g>

          {/* branches */}
          <g className="tree__branches">
            {ordered.map((p) => (
              <BranchShape key={p.row.branch.id} p={p} layout={layout} view={view} />
            ))}
          </g>

          {/* trunk */}
          <g className="trunk">
            <path className="trunk__line" d={`M${jx(1) - 14} ${trunkY} H${x(data.latestGw) + colW * 0.4}`} />
            <circle className="trunk__root" cx={jx(1) - 14} cy={trunkY} r="6" />
            {data.actual.gameweeks.map((g) => (
              <g
                key={g.gameweek}
                className="trunk__node"
                role="button"
                tabIndex={0}
                aria-label={`Actual Route, gameweek ${g.gameweek}: ${g.netPoints} points. Open details`}
                onClick={() => view.openGw(ACTUAL_ID, g.gameweek)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), view.openGw(ACTUAL_ID, g.gameweek))}
              >
                <title>{`GW${g.gameweek}: ${g.netPoints} pts${g.hitPoints ? ` (after \u2212${g.hitPoints} hit)` : ""}`}</title>
                <circle
                  className={`trunk__dot${view.detail?.routeId === ACTUAL_ID && view.detail.gw === g.gameweek ? " is-open" : ""}`}
                  cx={x(g.gameweek)}
                  cy={trunkY}
                  r="11.5"
                />
                <text x={x(g.gameweek)} y={trunkY + 3.5} textAnchor="middle" className="trunk__pts">
                  {g.netPoints}
                </text>
              </g>
            ))}
          </g>

          {/* decision points on the trunk */}
          <g className="points">
            {[...points.entries()].map(([gw, p]) => {
              const group = layout.groups.find((g) => g.gw === gw);
              const tag = [p.chip ? CHIP_SHORT[p.chip] : null, p.transfers > 0 ? `\u2194${p.transfers}` : null]
                .filter(Boolean)
                .join(" ");
              const w = Math.max(24, tag.length * 6.4 + 12);
              return (
                <g key={gw}>
                  <path className="fork" d={`M${jx(gw)} ${trunkY - 6} l5 6 l-5 6 l-5 -6 z`} />
                  <g className="tag" transform={`translate(${x(gw) - w / 2} ${trunkY - 38})`}>
                    <rect width={w} height="16" rx="8" />
                    <text x={w / 2} y="11.5" textAnchor="middle">{tag}</text>
                  </g>
                  {group && (group.count > 1 || group.collapsed) && (
                    <g
                      className={`toggle${group.collapsed ? " is-collapsed" : ""}`}
                      transform={`translate(${x(gw) - 18} ${trunkY + 17})`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${group.collapsed ? "Expand" : "Collapse"} ${group.count} branches at gameweek ${gw}`}
                      aria-expanded={!group.collapsed}
                      onClick={() => view.toggleCollapsed(gw)}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), view.toggleCollapsed(gw))}
                    >
                      <rect width="36" height="15" rx="7.5" />
                      <text x="18" y="11" textAnchor="middle">{`${group.collapsed ? "\u25B8" : "\u25BE"} ${group.count}`}</text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          <text className="trunk__title" x={labelX} y={trunkY - 2}>
            Actual
          </text>
          <text className="trunk__total" x={labelX} y={trunkY + 15}>
            {view.span === "gw" ? "per GW" : view.actualTotal}
            {view.span === "season" && <tspan className="muted"> pts</tspan>}
          </text>
        </svg>
      </div>
      </div>
      <div className="tree__foot">
        {view.rows.length > 0 && <Legend />}
        {view.rows.length > 0 && (
          <span className="muted">
            {layout.placed.length} of {view.rows.length} branches drawn
            {hiddenByFilters > 0 && ` \u00B7 ${hiddenByFilters} hidden by filters/window`}
            {collapsedHidden > 0 && ` \u00B7 ${collapsedHidden} collapsed`}
          </span>
        )}
      </div>
      <p className="tree__swipe">Swipe the chart sideways to see the whole tree.</p>
      {view.visibleRows.length === 0 && view.rows.length > 0 && (
        <div className="tree__none">
          <strong>No branches match.</strong> Loosen the filters or widen the Comparison Window.
        </div>
      )}
    </div>
  );
}

function BranchShape({ p, layout, view }: { p: PlacedBranch; layout: ReturnType<typeof layoutTree>; view: TreeViewState }) {
  const { branch: b, delta, total } = p.row;
  const tone = toneOf(delta);
  const sel = view.selected.indexOf(b.id);
  const isSel = sel >= 0;
  const isHover = view.hover === b.id;
  const { x, labelX } = layout;
  const gws = b.route.gameweeks.filter((g) => g.gameweek >= p.firstGw && g.gameweek <= p.lastGw);
  const showNodes = isSel || isHover;
  const cls = [
    "branch",
    `branch--${tone}`,
    b.policy === "freeze" ? "branch--freeze" : "",
    isSel ? "is-selected" : "",
    isHover ? "is-hover" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      view.select(b.id, additive(e));
    }
  };

  return (
    <g
      className={cls}
      role="button"
      tabIndex={0}
      aria-pressed={isSel}
      aria-label={`${b.title}, ${branchSubtitle(b)}: ${total} points${view.span === "gw" ? ` in GW${b.startGw}` : ""}, ${fmtDelta(delta)} versus actual`}
      onPointerEnter={() => view.setHover(b.id)}
      onPointerLeave={() => view.setHover(null)}
      onFocus={() => view.setHover(b.id)}
      onBlur={() => view.setHover(null)}
      onClick={(e) => view.select(b.id, additive(e))}
      onKeyDown={onKey}
    >
      {isSel && <path className="branch__halo" d={p.d} style={{ stroke: SELECTION_COLORS[sel] }} />}
      <path className="branch__hit" d={p.d} />
      <path className="branch__line" d={p.d} />
      {p.runEndX < labelX - 24 && (
        <path className="branch__leader" d={`M${p.runEndX} ${p.y} H${labelX - 8}`} />
      )}
      {gws.map((g) => (
        <g
          key={g.gameweek}
          className={`branch__node${showNodes ? " is-shown" : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            view.openGw(b.id, g.gameweek, additive(e));
          }}
        >
          <title>{`${b.short} \u00B7 GW${g.gameweek}: ${g.netPoints} pts`}</title>
          <circle className="branch__hitdot" cx={x(g.gameweek)} cy={p.y} r="9" />
          <circle className="branch__dot" cx={x(g.gameweek)} cy={p.y} r={showNodes ? 4 : 2.6} />
        </g>
      ))}
      <text className="branch__name" x={x(p.firstGw) + 8} y={p.y - 5.5}>
        {b.short}
      </text>
      <g className="branch__end" transform={`translate(${labelX} ${p.y})`}>
        <rect className="branch__pill" x="-4" y={-LANE_H / 2 + 4} width="104" height={LANE_H - 8} rx="6" />
        <text className="branch__delta" x="2" y="4">
          {tone === "up" ? "\u25B2" : tone === "down" ? "\u25BC" : "\u25CF"} {fmtDelta(delta)}
        </text>
        <text className="branch__total" x="94" y="4" textAnchor="end">
          {fmtNum(total)}
        </text>
      </g>
    </g>
  );
}

function Legend() {
  return (
    <ul className="legend" aria-label="Legend">
      <li>
        <i className="legend__swatch legend__swatch--up" /> <b>&#9650; +</b> this route beats your actual
      </li>
      <li>
        <i className="legend__swatch legend__swatch--down" /> <b>&#9660; &minus;</b> your actual beat it
      </li>
      <li>
        <i className="legend__swatch legend__swatch--freeze" /> dashed = Freeze
      </li>
    </ul>
  );
}
