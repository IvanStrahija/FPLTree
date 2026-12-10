// Synthetic Snapshot builder for unit tests (no I/O).
//
// Default squad (ids): GKP 1,2 | DEF 3-7 | MID 8-12 | FWD 13-15; extra pool: MID 101-110, DEF 111-115,
// FWD 116-120, GKP 121-122. Every player is on its own club unless `clubs` says otherwise, costs 50,
// scores 0 and plays 90 minutes unless overridden.

import type {
  ChipName,
  ManagerGameweek,
  Money,
  Pick,
  PlayerGameweek,
  PlayerId,
  PlayerInfo,
  Position,
  SeasonRules,
  Snapshot,
  Transfer,
} from "./types";

export const DEFAULT_LINEUP = [1, 3, 4, 5, 6, 8, 9, 10, 11, 13, 14, 2, 7, 12, 15];

export const RULES: SeasonRules = {
  season: "test",
  squadSize: 15,
  startingSize: 11,
  clubLimit: 3,
  hitCost: 4,
  maxFreeTransfers: 5,
  sellOnFee: 0.5,
  formation: {
    GKP: { min: 1, max: 1 },
    DEF: { min: 3, max: 5 },
    MID: { min: 2, max: 5 },
    FWD: { min: 1, max: 3 },
  },
  squadComposition: { GKP: 2, DEF: 5, MID: 5, FWD: 3 },
  freeTransferTopUps: [],
};

export interface TransferSpec {
  out: PlayerId;
  in: PlayerId;
  priceOut?: Money;
  priceIn?: Money;
}

export interface GwSpec {
  gw: number;
  /** 15 player ids in slot order (1..15). Default: previous GW's lineup with this GW's transfers applied. */
  lineup?: PlayerId[];
  captain?: PlayerId;
  vice?: PlayerId;
  chip?: ChipName | null;
  transfers?: TransferSpec[];
  /** Raw GW points per player (default 0). */
  pts?: Record<PlayerId, number>;
  /** Minutes per player (default 90). */
  mins?: Record<PlayerId, number>;
}

export interface MakeOptions {
  gws: GwSpec[];
  /** Extra / overriding players: id -> [position, club]. */
  players?: Record<PlayerId, [Position, number]>;
  /** price(id, gw); default 50. */
  price?: (id: PlayerId, gw: number) => Money;
  bank?: Money;
  rules?: Partial<SeasonRules>;
}

function defaultPlayers(): Record<PlayerId, [Position, number]> {
  const out: Record<PlayerId, [Position, number]> = {};
  const add = (from: number, to: number, pos: Position) => {
    for (let id = from; id <= to; id++) out[id] = [pos, id];
  };
  add(1, 2, "GKP");
  add(3, 7, "DEF");
  add(8, 12, "MID");
  add(13, 15, "FWD");
  add(101, 110, "MID");
  add(111, 115, "DEF");
  add(116, 120, "FWD");
  add(121, 122, "GKP");
  return out;
}

export function makeSnapshot(opts: MakeOptions): Snapshot {
  const rules: SeasonRules = { ...RULES, ...opts.rules };
  const specs = defaultPlayers();
  Object.assign(specs, opts.players);
  const players: Record<PlayerId, PlayerInfo> = {};
  for (const [id, [position, club]] of Object.entries(specs)) {
    players[Number(id)] = { id: Number(id), code: Number(id), webName: `P${id}`, position, club };
  }
  const priceOf = opts.price ?? (() => 50);

  const playerGameweeks: Snapshot["playerGameweeks"] = {};
  const managerGameweeks: ManagerGameweek[] = [];
  let permLineup: PlayerId[] = DEFAULT_LINEUP;
  let captain = 13;
  let vice = 14;

  for (const spec of opts.gws) {
    const gw = spec.gw;
    const transfers: Transfer[] = (spec.transfers ?? []).map((t, i) => ({
      gameweek: gw,
      playerIn: t.in,
      playerOut: t.out,
      priceIn: t.priceIn ?? priceOf(t.in, gw),
      priceOut: t.priceOut ?? priceOf(t.out, gw),
      time: new Date(Date.UTC(2026, 0, gw, 0, 0, i)).toISOString(),
    }));
    let lineup: PlayerId[];
    if (spec.lineup) lineup = spec.lineup;
    else {
      lineup = [...permLineup];
      for (const t of transfers) lineup[lineup.indexOf(t.playerOut)] = t.playerIn;
    }
    if (spec.captain !== undefined) captain = spec.captain;
    if (spec.vice !== undefined) vice = spec.vice;
    const chip = spec.chip ?? null;
    const chosenLineup: Pick[] = lineup.map((player, i) => ({
      player,
      slot: i + 1,
      isCaptain: player === captain,
      isViceCaptain: player === vice,
    }));
    if (chip !== "freehit") permLineup = lineup;

    const row: Record<PlayerId, PlayerGameweek> = {};
    for (const id of Object.keys(players).map(Number)) {
      row[id] = {
        points: spec.pts?.[id] ?? 0,
        minutes: spec.mins?.[id] ?? 90,
        price: priceOf(id, gw),
      };
    }
    playerGameweeks[gw] = row;

    managerGameweeks.push({
      gameweek: gw,
      chosenLineup,
      finalLineup: [],
      autoSubs: [],
      chip,
      transfers,
      official: {
        points: 0,
        totalPoints: 0,
        transfersMade: transfers.length,
        transfersCost: 0,
        bank: opts.bank ?? 0,
        value: 0,
        pointsOnBench: 0,
        overallRank: null,
      },
    });
  }

  return {
    version: 1,
    season: "test",
    rules,
    manager: { id: 1, teamName: "T", playerName: "P", startedEvent: opts.gws[0]?.gw ?? 1 },
    gameweeks: [],
    clubs: {},
    players,
    playerGameweeks,
    managerGameweeks,
  };
}
