// UI-side data model. Everything here is derived from src/engine/types.ts (type-only imports, so the
// engine's runtime stubs are never touched). A TreeData is what the UI needs to render one Manager.

import type {
  ClubId,
  ClubInfo,
  Decision,
  GameweekId,
  GameweekInfo,
  PlayerId,
  PlayerInfo,
  Route,
  Snapshot,
} from "../engine/types";

export interface TreeData {
  /** The full Snapshot, so the canvas can simulate nested forks lazily with the engine's pure simulate(). */
  snapshot: Snapshot;
  season: string;
  /** Only what the UI shows: the FPL team name. The manager's real name is never kept here. */
  manager: Pick<Snapshot["manager"], "id" | "teamName">;
  gameweeks: GameweekInfo[];
  /** Last finished GW: the right edge of every Route. */
  latestGw: GameweekId;
  hitCost: number;
  players: Record<PlayerId, PlayerInfo>;
  clubs: Record<ClubId, ClubInfo>;
  decisions: Decision[];
  actual: Route;
  branches: Route[];
  /** True when the data is generated, not the Manager's real season. */
  isDemo: boolean;
}

/** Turn a Snapshot + the engine's buildTree()/listDecisions() output into TreeData. */
export function toTreeData(
  snapshot: Snapshot,
  tree: { actual: Route; branches: Route[] },
  decisions: Decision[],
  isDemo = false,
): TreeData {
  const finished = snapshot.gameweeks.filter((g) => g.finished).map((g) => g.id);
  const latestGw = finished.length > 0 ? Math.max(...finished) : (tree.actual.gameweeks.at(-1)?.gameweek ?? 1);
  return {
    // the real name is blanked: nothing in the UI may show it, and the engine never reads it
    snapshot: { ...snapshot, manager: { ...snapshot.manager, playerName: "" } },
    season: snapshot.season,
    manager: { id: snapshot.manager.id, teamName: snapshot.manager.teamName },
    gameweeks: snapshot.gameweeks,
    latestGw,
    hitCost: snapshot.rules.hitCost,
    players: snapshot.players,
    clubs: snapshot.clubs,
    decisions,
    actual: tree.actual,
    branches: tree.branches,
    isDemo,
  };
}
