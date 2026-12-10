import { curveBumpX, line } from "d3-shape";
import type { GameweekId } from "../../engine/types";
import type { BranchRow } from "../hooks/useTreeView";

export const PAD_L = 66;
export const PAD_R = 150;
export const PAD_T = 44;
export const PAD_B = 28;
export const LANE_H = 25;
export const TRUNK_GAP = 38;
export const MIN_WIDTH = 760;

export interface PlacedBranch {
  row: BranchRow;
  y: number;
  side: "up" | "down";
  /** SVG path of the fork, run and (if it rejoins) the merge. */
  d: string;
  /** Last GW the branch is drawn on its own lane. */
  lastGw: GameweekId;
  /** First GW node (where the branch label starts). */
  firstGw: GameweekId;
  /** x where the drawn run ends. */
  runEndX: number;
}

export interface Group {
  gw: GameweekId;
  count: number;
  collapsed: boolean;
}

export interface TreeLayout {
  width: number;
  height: number;
  trunkY: number;
  colW: number;
  labelX: number;
  x: (gw: GameweekId) => number;
  /** Fork/merge junction on the trunk, half a column before a GW node. */
  jx: (gw: GameweekId) => number;
  placed: PlacedBranch[];
  groups: Group[];
}

const bump = line<[number, number]>().curve(curveBumpX);

export function layoutTree(
  rows: BranchRow[],
  opts: { width: number; latestGw: GameweekId; collapsed: ReadonlySet<GameweekId>; selected: readonly string[] },
): TreeLayout {
  const { latestGw } = opts;
  const width = Math.max(MIN_WIDTH, opts.width);
  const colW = (width - PAD_L - PAD_R) / Math.max(1, latestGw - 1 + 0.4);
  const x = (gw: GameweekId) => PAD_L + (gw - 1) * colW;
  const jx = (gw: GameweekId) => x(gw) - colW / 2;

  const groupCounts = new Map<GameweekId, number>();
  for (const r of rows) groupCounts.set(r.branch.startGw, (groupCounts.get(r.branch.startGw) ?? 0) + 1);
  const groups: Group[] = [...groupCounts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([gw, count]) => ({ gw, count, collapsed: opts.collapsed.has(gw) }));

  const shown = rows.filter((r) => !opts.collapsed.has(r.branch.startGw) || opts.selected.includes(r.branch.id));
  const up = shown.filter((r) => r.delta > 0).sort((a, b) => b.delta - a.delta);
  const down = shown.filter((r) => r.delta <= 0).sort((a, b) => b.delta - a.delta);

  const trunkY = PAD_T + up.length * LANE_H + TRUNK_GAP;
  const laneY = (side: "up" | "down", i: number) =>
    side === "up" ? PAD_T + i * LANE_H + LANE_H / 2 : trunkY + TRUNK_GAP + i * LANE_H + LANE_H / 2 - 4;

  const place = (r: BranchRow, side: "up" | "down", i: number): PlacedBranch => {
    const b = r.branch;
    const y = laneY(side, i);
    const lastGw = b.mergeGw ? b.mergeGw - 1 : latestGw;
    const pts: [number, number][] = [
      [jx(b.startGw), trunkY],
      [x(b.startGw), y],
      [x(lastGw), y],
    ];
    if (b.mergeGw) pts.push([jx(b.mergeGw), trunkY]);
    return { row: r, y, side, d: bump(pts) ?? "", lastGw, firstGw: b.startGw, runEndX: x(lastGw) };
  };

  const placed = [...up.map((r, i) => place(r, "up", i)), ...down.map((r, i) => place(r, "down", i))];
  const height = (down.length > 0 ? laneY("down", down.length - 1) + LANE_H / 2 : trunkY + TRUNK_GAP) + PAD_B;

  return { width, height, trunkY, colW, labelX: x(latestGw) + colW * 0.4 + 14, x, jx, placed, groups };
}
