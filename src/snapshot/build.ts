// Pure mapper: raw FPL API responses -> engine Snapshot (adr/0002, adr/0003 §3, §6).

import type {
  ChipName,
  ClubInfo,
  GameweekInfo,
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
} from "../engine/types";
import type { RawFplBundle } from "./index";
import { checkSquadConsistency } from "./consistency";
import { playersNeeded } from "./players-needed";
import { seasonOverrides } from "./season-config";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

const CHIPS: readonly string[] = ["wildcard", "freehit", "bboost", "3xc"];

function seasonLabel(events: Json[]): string {
  const d = new Date(events[0].deadline_time as string);
  // The season starts in the northern summer; a GW1 deadline in Jan-Jun would be a calendar-year season.
  const start = d.getUTCMonth() >= 5 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, "0")}`;
}

function buildRules(bootstrap: Json, season: string): SeasonRules {
  const gs = bootstrap.game_settings as Json;
  const formation = {} as SeasonRules["formation"];
  const squadComposition = {} as SeasonRules["squadComposition"];
  for (const et of bootstrap.element_types as Json[]) {
    const pos = et.singular_name_short as Position;
    formation[pos] = { min: et.squad_min_play, max: et.squad_max_play };
    squadComposition[pos] = et.squad_select;
  }
  const o = seasonOverrides(season);
  return {
    season,
    squadSize: gs.squad_squadsize,
    startingSize: gs.squad_squadplay,
    clubLimit: gs.squad_team_limit,
    hitCost: o.hitCost,
    maxFreeTransfers: 1 + gs.max_extra_free_transfers,
    sellOnFee: gs.transfers_sell_on_fee,
    formation,
    squadComposition,
    freeTransferTopUps: o.freeTransferTopUps,
  };
}

/** price per GW 1..last: first row of the round, carried forward over blanks, backward for leading blanks. */
function priceSeries(summary: Json | undefined, last: number, fallback: Money): Money[] {
  const byRound = new Map<number, Money>();
  for (const row of (summary?.history as Json[] | undefined) ?? []) {
    if (!byRound.has(row.round)) byRound.set(row.round, row.value);
  }
  const out: (Money | undefined)[] = [];
  let prev: Money | undefined;
  for (let gw = 1; gw <= last; gw++) {
    prev = byRound.get(gw) ?? prev;
    out.push(prev);
  }
  const firstKnown = out.find((v) => v !== undefined) ?? fallback;
  return out.map((v) => v ?? firstKnown);
}

/** Reverse automatic_subs: swap each in/out pair back to get the Lineup the Manager chose. */
function chosenFromPicks(picks: Json[], autoSubs: Json[]): Pick[] {
  const slotOf = new Map<PlayerId, number>(picks.map((p) => [p.element, p.position]));
  for (const s of autoSubs) {
    const inSlot = slotOf.get(s.element_in);
    const outSlot = slotOf.get(s.element_out);
    if (inSlot === undefined || outSlot === undefined) continue;
    slotOf.set(s.element_in, outSlot);
    slotOf.set(s.element_out, inSlot);
  }
  return picks
    .map((p) => ({
      player: p.element as PlayerId,
      slot: slotOf.get(p.element) as number,
      isCaptain: !!p.is_captain,
      isViceCaptain: !!p.is_vice_captain,
    }))
    .sort((a, b) => a.slot - b.slot);
}

export function buildSnapshot(bundle: RawFplBundle): Snapshot {
  const bootstrap = bundle.bootstrap as Json;
  const entry = bundle.entry as Json;
  const history = bundle.history as Json;
  const rawTransfers = (bundle.transfers as Json[] | null) ?? [];
  const events = bootstrap.events as Json[];
  const season = seasonLabel(events);
  const rules = buildRules(bootstrap, season);

  const gameweeks: GameweekInfo[] = events.map((e) => ({
    id: e.id,
    name: e.name,
    deadline: e.deadline_time,
    finished: !!e.finished,
    dataChecked: !!e.data_checked,
    averageScore: e.average_entry_score ?? null,
    highestScore: e.highest_score ?? null,
  }));
  const finished = events.filter((e) => e.finished).map((e) => e.id as number);
  const lastFinished = finished.length ? Math.max(...finished) : 0;

  const clubs: Record<number, ClubInfo> = {};
  for (const t of bootstrap.teams as Json[]) clubs[t.id] = { id: t.id, shortName: t.short_name, name: t.name };

  const posOf = new Map<number, Position>(
    (bootstrap.element_types as Json[]).map((et) => [et.id, et.singular_name_short as Position]),
  );
  const elementById = new Map<number, Json>((bootstrap.elements as Json[]).map((e) => [e.id, e]));

  const needed = playersNeeded(bundle);
  const players: Record<number, PlayerInfo> = {};
  for (const id of needed) {
    const e = elementById.get(id);
    if (!e) throw new Error(`bootstrap is missing element ${id}`);
    players[id] = { id, code: e.code, webName: e.web_name, position: posOf.get(e.element_type)!, club: e.team };
  }

  // Prices
  const prices = new Map<PlayerId, Money[]>();
  for (const id of needed) {
    prices.set(id, priceSeries(bundle.elementSummaries[id] as Json | undefined, lastFinished, elementById.get(id)!.now_cost));
  }

  // Per-GW player data
  const playerGameweeks: Snapshot["playerGameweeks"] = {};
  for (const gw of finished) {
    const liveById = new Map<number, Json>();
    for (const el of ((bundle.live[gw] as Json | undefined)?.elements as Json[] | undefined) ?? []) liveById.set(el.id, el.stats);
    const row: Record<number, PlayerGameweek> = {};
    for (const id of needed) {
      const s = liveById.get(id);
      const pg: PlayerGameweek = {
        points: s?.total_points ?? 0,
        minutes: s?.minutes ?? 0,
        price: prices.get(id)![gw - 1],
      };
      if (typeof s?.can_auto_sub_in === "boolean") pg.canAutoSubIn = s.can_auto_sub_in;
      if (typeof s?.can_auto_sub_out === "boolean") pg.canAutoSubOut = s.can_auto_sub_out;
      if (s?.expected_goals != null) pg.expectedGoals = Number(s.expected_goals);
      if (s?.expected_assists != null) pg.expectedAssists = Number(s.expected_assists);
      row[id] = pg;
    }
    playerGameweeks[gw] = row;
  }

  // Transfers per GW, oldest first. The API lists newest first, so reverse before a stable time sort.
  const transfersByGw = new Map<number, Transfer[]>();
  for (const t of [...rawTransfers].reverse()) {
    const tr: Transfer = {
      gameweek: t.event,
      playerIn: t.element_in,
      playerOut: t.element_out,
      priceIn: t.element_in_cost,
      priceOut: t.element_out_cost,
      time: t.time,
    };
    const list = transfersByGw.get(t.event) ?? [];
    list.push(tr);
    transfersByGw.set(t.event, list);
  }
  for (const list of transfersByGw.values()) list.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));

  const chipByEvent = new Map<number, string>(((history.chips as Json[]) ?? []).map((c) => [c.event, c.name]));
  const officialByEvent = new Map<number, Json>(((history.current as Json[]) ?? []).map((r) => [r.event, r]));

  const managerGameweeks: ManagerGameweek[] = [];
  const warnings: string[] = [];
  for (const gw of finished) {
    const p = bundle.picks[gw] as Json | undefined;
    if (!p) continue; // before the Manager started
    const off = (officialByEvent.get(gw) ?? p.entry_history) as Json;
    const rawChip = (p.active_chip ?? chipByEvent.get(gw) ?? null) as string | null;
    if (rawChip !== null && !CHIPS.includes(rawChip)) warnings.push(`GW${gw}: unknown chip "${rawChip}"`);
    const chip = rawChip !== null && CHIPS.includes(rawChip) ? (rawChip as ChipName) : null;
    const autoSubs = (p.automatic_subs as Json[]) ?? [];
    managerGameweeks.push({
      gameweek: gw,
      chosenLineup: chosenFromPicks(p.picks as Json[], autoSubs),
      finalLineup: (p.picks as Json[]).map((x) => ({ player: x.element, slot: x.position, multiplier: x.multiplier })),
      autoSubs: autoSubs.map((s) => ({ playerIn: s.element_in, playerOut: s.element_out })),
      chip,
      transfers: transfersByGw.get(gw) ?? [],
      official: {
        points: off.points,
        totalPoints: off.total_points,
        transfersMade: off.event_transfers,
        transfersCost: off.event_transfers_cost,
        bank: off.bank,
        value: off.value,
        pointsOnBench: off.points_on_bench,
        overallRank: off.overall_rank ?? null,
      },
    });
  }
  warnings.push(...checkSquadConsistency(managerGameweeks));

  const snapshot: Snapshot = {
    version: 1,
    season,
    rules,
    manager: {
      id: entry.id,
      teamName: entry.name,
      playerName: `${entry.player_first_name ?? ""} ${entry.player_last_name ?? ""}`.trim(), // not stored server-side anymore; never displayed
      startedEvent: entry.started_event,
    },
    gameweeks,
    clubs,
    players,
    playerGameweeks,
    managerGameweeks,
  };
  if (warnings.length) snapshot.warnings = warnings;
  return snapshot;
}
