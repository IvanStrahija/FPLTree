// CONTRACT between the snapshot builder (src/snapshot), the engine (src/engine), the API (worker/)
// and the UI (src/ui). Vocabulary follows adr/GLOSSARY.md; rules follow adr/0003.
// Extend freely (add optional fields), but don't rename or remove without updating every consumer.

// ---------- Primitives ----------

/** FPL `element` id. Per season, not stable across seasons (use PlayerInfo.code for that). */
export type PlayerId = number;
export type ClubId = number;
/** 1..38 */
export type GameweekId = number;
/** Tenths of £m, as FPL sends it (62 = £6.2m). */
export type Money = number;
export type Position = "GKP" | "DEF" | "MID" | "FWD";
export type ChipName = "wildcard" | "freehit" | "bboost" | "3xc";

// ---------- Snapshot (engine input) ----------

export interface SeasonRules {
  /** e.g. "2026/27" */
  season: string;
  squadSize: number; // 15
  startingSize: number; // 11
  /** Max players from one Club (game_settings.squad_team_limit). */
  clubLimit: number;
  /** Points deducted per transfer beyond free transfers. */
  hitCost: number; // 4
  /** Max banked free transfers = 1 + game_settings.max_extra_free_transfers. */
  maxFreeTransfers: number;
  /** Share of a price rise the seller keeps (game_settings.transfers_sell_on_fee). */
  sellOnFee: number; // 0.5
  /** Starting XI bounds per position (element_types squad_min_play / squad_max_play). */
  formation: Record<Position, { min: number; max: number }>;
  /** Squad composition per position (element_types squad_select). */
  squadComposition: Record<Position, number>;
  /** One-off free-transfer top-ups announced during a season. */
  freeTransferTopUps: { gameweek: GameweekId; setTo: number }[];
}

export interface PlayerInfo {
  id: PlayerId;
  /** Stable across seasons. */
  code: number;
  webName: string;
  position: Position;
  club: ClubId;
}

export interface ClubInfo {
  id: ClubId;
  shortName: string;
  name: string;
}

/** One Player in one finished GW (double GWs already summed by FPL). */
export interface PlayerGameweek {
  points: number;
  minutes: number;
  /** From event/{gw}/live stats; undefined if the API didn't send it. */
  canAutoSubIn?: boolean;
  canAutoSubOut?: boolean;
  /** Price at that GW (element-summary history[].value, carried forward over blanks). */
  price: Money;
  expectedGoals?: number;
  expectedAssists?: number;
}

/** A pick in the Lineup the Manager CHOSE (before auto-subs). slot 1..11 = XI, 12..15 = bench order. */
export interface Pick {
  player: PlayerId;
  slot: number;
  isCaptain: boolean;
  isViceCaptain: boolean;
}

export interface Transfer {
  gameweek: GameweekId;
  playerIn: PlayerId;
  playerOut: PlayerId;
  /** Price paid for playerIn. */
  priceIn: Money;
  /** Selling price received for playerOut. */
  priceOut: Money;
  /** ISO timestamp; orders transfers inside one GW. */
  time: string;
}

export interface ManagerGameweek {
  gameweek: GameweekId;
  /** 15 picks as chosen at the deadline (auto-subs reversed). */
  chosenLineup: Pick[];
  /** What FPL finally scored (after auto-subs), for display and reconciliation. */
  finalLineup: { player: PlayerId; slot: number; multiplier: number }[];
  autoSubs: { playerIn: PlayerId; playerOut: PlayerId }[];
  chip: ChipName | null;
  /** Real transfers made for this GW, ordered by time ascending. */
  transfers: Transfer[];
  /** FPL's own numbers (entry/{id}/history current[]). */
  official: {
    /** Gross GW points, before hits. */
    points: number;
    /** Running season total, net of hits. */
    totalPoints: number;
    transfersMade: number;
    transfersCost: number;
    bank: Money;
    value: Money;
    pointsOnBench: number;
    overallRank: number | null;
  };
}

export interface GameweekInfo {
  id: GameweekId;
  name: string;
  deadline: string;
  finished: boolean;
  dataChecked: boolean;
  averageScore: number | null;
  highestScore: number | null;
}

export interface Snapshot {
  version: 1;
  season: string;
  rules: SeasonRules;
  manager: {
    id: number;
    /** FPL team name. */
    teamName: string;
    /** Manager's display name. Anonymised in committed fixtures. */
    playerName: string;
    startedEvent: GameweekId;
  };
  /** Every gameweek of the season (finished or not). */
  gameweeks: GameweekInfo[];
  clubs: Record<ClubId, ClubInfo>;
  /** Only Players that ever appear in this Manager's squads or transfers. */
  players: Record<PlayerId, PlayerInfo>;
  /** playerGameweeks[gw][playerId], for finished GWs and the players above. */
  playerGameweeks: Record<GameweekId, Record<PlayerId, PlayerGameweek>>;
  /** One per finished GW the Manager played, ascending. */
  managerGameweeks: ManagerGameweek[];
  /** Data-consistency problems found while mapping (empty/undefined = clean). Never thrown. */
  warnings?: string[];
}

// ---------- Decisions & routes (engine output) ----------

export type ReplayPolicy = "follow-slot" | "freeze";

/** Stable, readable ids, e.g. "t:5:101>202" (single transfer), "ts:5" (whole GW transfer set), "c:3:3xc" (chip). */
export type DecisionId = string;

export type Decision =
  | { id: DecisionId; kind: "transfer"; gameweek: GameweekId; transfer: Transfer }
  | { id: DecisionId; kind: "transfer-set"; gameweek: GameweekId; transfers: Transfer[] }
  | { id: DecisionId; kind: "chip"; gameweek: GameweekId; chip: ChipName };

export interface RouteKey {
  /** Sorted. Empty = the Actual Route. */
  reverted: DecisionId[];
  policy: ReplayPolicy;
  /**
   * Freeze only: drop every real transfer made in a GW >= this one (a "Freeze Route from every GW";
   * 1 = the season baseline "never made a transfer"). Combines with `reverted` (earliest cut wins).
   */
  freezeFrom?: GameweekId;
  /**
   * Follow-the-slot with a reverted Wildcard only (adr/0003 §4 Wildcard): how many transfers beyond the
   * free transfers the "No Wildcard" Route makes. 0/undefined = "used your free transfers instead";
   * 1 = "…plus one −4 hit". Ignored under Freeze. Omitted from routeKeyId when 0/undefined.
   */
  wildcardExtra?: number;
  /**
   * Follow-the-slot with a reverted Wildcard only: the net Wildcard pairs the Manager picks to still make,
   * identified by the pair's INCOMING player id (the Actual Route's WC buy). Stored ascending. Exactly
   * these are tried, in the usual rank order, with no free-transfer limit: transfers beyond the Route's
   * free transfers cost hits. `[]` = none (still follow-slot). Overrides `wildcardExtra`. Appended to
   * routeKeyId as `|p<ids>` only when set.
   */
  wildcardPick?: PlayerId[];
}

export interface ScoredPick {
  player: PlayerId;
  /** FINAL slot after auto-subs, as FPL reports it (1..11 = scoring XI, 12..15 = bench). */
  slot: number;
  /** Slot in the Lineup the Manager chose (before auto-subs). */
  chosenSlot: number;
  /** 0 = benched / not scoring, 1, 2 (captain) or 3 (triple captain). */
  multiplier: number;
  /** Raw GW points of the player (before multiplier). */
  points: number;
  autoSubbedIn: boolean;
  autoSubbedOut: boolean;
  /** Squad position (lets the UI order a re-slotted lineup under a Lens). */
  position?: Position;
}

export type SkipReason = "budget" | "club-limit" | "not-owned" | "already-owned" | "frozen";

/** Hindsight Lens (adr/GLOSSARY "Lens"): "captain" = Best Captain, "xi" = Best 11, "both" = both. */
export type LensKey = "captain" | "xi" | "both";

export interface LensResult {
  grossPoints: number;
  /** Players whose points count this GW under the lens (11, or 15 on Bench Boost). */
  scoring: PlayerId[];
  /** Who gets the captain multiplier under the lens (null = nobody). */
  captain: PlayerId | null;
}

/**
 * What a reverted Wildcard became on a Follow-the-slot Route: the Wildcard's NET transfers (players out =
 * in the pre-WC squad but not the post-WC squad, and vice versa, paired by position), ranked without
 * hindsight (longest kept on the Actual Route, then higher purchase price, then lower player id).
 */
export interface WildcardPlan {
  /** Net WC transfers the Route made, in rank order (as applied: playerOut = the Route's own player). */
  kept: Transfer[];
  /** Net WC transfers not made because the free-transfer budget (plus any extra) ran out. */
  dropped: Transfer[];
  /** Net WC transfers that were tried but illegal on this Route (budget, club limit, already owned). */
  skipped: { transfer: Transfer; reason: SkipReason }[];
  /** Free transfers this Route had before the GW (= the number of transfers it may make without a hit). */
  freeTransfers: number;
  /** Number of −4 hits taken (hitPoints / hitCost); 0 on the default route, at most 1 on the hit variant; more with a custom pick. */
  hits: number;
  /**
   * ALL net pairs in rank order (also on default / hit-variant routes, for the picker).
   */
  ranked: {
    /** The Actual Route's net pair with real prices (not route-adjusted). */
    transfer: Transfer;
    /** Consecutive GWs the incoming player stayed on the Actual Route from the WC GW (Free Hit GWs skipped). */
    heldGws: number;
    /** Still owned on the Actual Route at the latest GW (then heldGws is the maximum possible). */
    stillOwned: boolean;
    /** This route tried to make it (kept or skipped). */
    picked: boolean;
  }[];
}

export interface RouteGameweek {
  gameweek: GameweekId;
  /** 15 players owned for this GW (the Free Hit squad on a Free Hit GW). */
  squad: PlayerId[];
  lineup: ScoredPick[];
  chip: ChipName | null;
  captain: PlayerId | null;
  viceCaptain: PlayerId | null;
  /** Who actually got the captain multiplier (vice-captain if the captain didn't play). */
  effectiveCaptain: PlayerId | null;
  /**
   * Captain fallback (adr/0003 §3): the Manager's real captain isn't owned on this Route this GW (a
   * stand-in holds his slot), so the armband went to the real vice-captain instead of the stand-in.
   * Undefined/false on the Actual Route.
   */
  captainMovedToVice?: boolean;
  transfersApplied: Transfer[];
  transfersSkipped: { transfer: Transfer; reason: SkipReason }[];
  /**
   * Only on the Wildcard GW of a Follow-the-slot Route that reverted that Wildcard: the plan that replaced
   * it. transfersApplied / transfersSkipped hold the same kept / skipped lists.
   */
  wildcardPlan?: WildcardPlan;
  /** Free transfers available before this GW's transfers. */
  freeTransfers: number;
  hitPoints: number;
  /** Before hits. */
  grossPoints: number;
  netPoints: number;
  /** Running total of netPoints from the first GW. */
  cumulativePoints: number;
  bank: Money;
  /** Follow-the-slot: actual player -> stand-in on this Route. Empty when converged. */
  standIns: Record<PlayerId, PlayerId>;
  /** Squad identical to the Actual Route's this GW. */
  converged: boolean;
  /** Hindsight re-scoring of this GW with the same squad, per Lens. Never affects the real numbers above. */
  lens: Record<LensKey, LensResult>;
  /** Set by the UI's applyLens when this GW's numbers were rewritten under a Lens. */
  lensApplied?: LensKey;
}

export interface Route {
  key: RouteKey;
  /** First GW where this Route differs from the Actual Route (null for the Actual Route). */
  divergesAt: GameweekId | null;
  gameweeks: RouteGameweek[];
  total: number;
}

export interface ComparisonWindow {
  from: GameweekId;
  to: GameweekId;
}

export interface ReconciliationMismatch {
  gameweek: GameweekId;
  field: "points" | "transfersCost" | "totalPoints";
  expected: number;
  actual: number;
}
