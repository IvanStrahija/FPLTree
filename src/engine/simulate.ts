// Route simulator (adr/0003). Pure and deterministic.
//
// Model: `routeOf` is a bijection phi from the ACTUAL squad to the ROUTE squad, stored sparsely
// (identity entries omitted). It is the Stand-in map of Follow-the-slot. Each real transfer A -> B
// removes A from the actual squad and adds B; the route sells phi(A) and buys B (or keeps phi(A) in
// B's slot when the transfer is reverted, skipped, frozen or a no-op). Lineups are the Manager's real
// chosen Lineup of that GW with every player replaced by phi(player): that IS slot inheritance.
// Freeze is the same machinery with every transfer after the cut dropped.
// Exception to slot inheritance: the captain fallback (applyCaptainFallback) moves the armband from a
// stand-in to the real vice-captain.

import { chipDecisionId, transferDecisionId, transferSetDecisionId } from "./decisions";
import { computeLenses } from "./lens";
import { scoreLineup } from "./scoring";
import type {
  GameweekId,
  ManagerGameweek,
  Money,
  Pick,
  PlayerId,
  Route,
  RouteGameweek,
  RouteKey,
  SkipReason,
  Snapshot,
  Transfer,
} from "./types";

interface State {
  /** actual player -> route player, only where they differ. */
  routeOf: Map<PlayerId, PlayerId>;
  /** The route's permanent squad. */
  squad: Set<PlayerId>;
  /** The Actual Route's permanent squad (what real transfers are applied to). */
  actualSquad: Set<PlayerId>;
  /** Price the route paid for each owned player. */
  purchase: Map<PlayerId, Money>;
  bank: Money;
}

interface Ctx {
  /** Purchase price, on the Actual Route, of the player each real transfer sold. */
  actualOutPurchase: Map<Transfer, Money>;
}

const ctxCache = new WeakMap<Snapshot, Ctx>();

function priceAt(snapshot: Snapshot, gw: GameweekId, player: PlayerId, fallback: Money): Money {
  return snapshot.playerGameweeks[gw]?.[player]?.price ?? fallback;
}

function getCtx(snapshot: Snapshot): Ctx {
  const cached = ctxCache.get(snapshot);
  if (cached) return cached;
  const actualOutPurchase = new Map<Transfer, Money>();
  const [first, ...rest] = snapshot.managerGameweeks;
  if (first) {
    const purchase = new Map<PlayerId, Money>();
    for (const p of first.chosenLineup) purchase.set(p.player, priceAt(snapshot, first.gameweek, p.player, 0));
    for (const mg of rest) {
      if (mg.chip === "freehit") continue;
      for (const t of mg.transfers) {
        actualOutPurchase.set(t, purchase.get(t.playerOut) ?? t.priceOut);
        purchase.set(t.playerIn, t.priceIn);
        purchase.delete(t.playerOut);
      }
    }
  }
  const ctx = { actualOutPurchase };
  ctxCache.set(snapshot, ctx);
  return ctx;
}

/** FPL selling price: keep `sellOnFee` of a rise (rounded down to 0.1m), take falls in full. */
export function sellingPrice(purchase: Money, current: Money, sellOnFee: number): Money {
  return current > purchase ? purchase + Math.floor((current - purchase) * sellOnFee) : current;
}

/**
 * Captain fallback (adr/0003 §3). `mapped` is the Manager's real chosen Lineup with every player
 * replaced by its Stand-in, so the armband sits on whoever holds the real captain's slot. If the real
 * captain is not owned on this Route ("you wouldn't captain a player you almost sold"), the real
 * vice-captain takes the armband and the stand-in becomes vice-captain. If the real vice-captain is
 * not owned either, the inherited captain stays. Pure: returns `mapped` itself when nothing moves.
 */
function applyCaptainFallback(real: Pick[], mapped: Pick[]): { lineup: Pick[]; moved: boolean } {
  const realCap = real.find((p) => p.isCaptain)?.player;
  const realVice = real.find((p) => p.isViceCaptain)?.player;
  if (realCap === undefined || realVice === undefined) return { lineup: mapped, moved: false };
  const owned = new Set(mapped.map((p) => p.player));
  if (owned.has(realCap) || !owned.has(realVice)) return { lineup: mapped, moved: false };
  const standIn = mapped.find((p) => p.isCaptain)?.player;
  if (standIn === undefined || standIn === realVice) return { lineup: mapped, moved: false };
  const lineup = mapped.map((p) => ({
    ...p,
    isCaptain: p.player === realVice,
    isViceCaptain: p.player === standIn,
  }));
  return { lineup, moved: true };
}

function cloneState(s: State): State {
  return {
    routeOf: new Map(s.routeOf),
    squad: new Set(s.squad),
    actualSquad: new Set(s.actualSquad),
    purchase: new Map(s.purchase),
    bank: s.bank,
  };
}

export function routeKeyId(key: RouteKey): string {
  return `${key.policy}|${[...key.reverted].sort().join(",")}|${key.freezeFrom ?? ""}`;
}

/** Position of a Decision in transfer order (gw * 1000 + index within the GW), for Freeze cuts. */
function decisionCut(snapshot: Snapshot, id: string): number | null {
  let m = /^t:(\d+):(\d+)>(\d+)$/.exec(id);
  if (m) {
    const gw = Number(m[1]);
    const mg = snapshot.managerGameweeks.find((g) => g.gameweek === gw);
    const idx = mg?.transfers.findIndex((t) => t.playerOut === Number(m![2]) && t.playerIn === Number(m![3])) ?? -1;
    return gw * 1000 + Math.max(idx, 0);
  }
  m = /^ts:(\d+)$/.exec(id);
  if (m) return Number(m[1]) * 1000;
  m = /^c:(\d+):(\w+)$/.exec(id);
  if (m) {
    const gw = Number(m[1]);
    // A wildcard's transfers are the decision itself; any other chip is followed by a freeze from the next GW.
    return m[2] === "wildcard" ? gw * 1000 : (gw + 1) * 1000;
  }
  return null;
}

interface TransferFlags {
  /** Part of a reverted Decision: silently dropped. */
  reverted: boolean[];
  /** Dropped by Freeze: reported as a Skipped Transfer. */
  frozen: boolean[];
}

interface TransferResult {
  applied: Transfer[];
  skipped: { transfer: Transfer; reason: SkipReason }[];
}

function clubCount(snapshot: Snapshot, squad: Iterable<PlayerId>, club: number): number {
  let n = 0;
  for (const p of squad) if (snapshot.players[p].club === club) n++;
  return n;
}

function processTransfers(
  snapshot: Snapshot,
  ctx: Ctx,
  st: State,
  mg: ManagerGameweek,
  flags: TransferFlags,
  strict: boolean,
): TransferResult {
  const { rules } = snapshot;
  const gw = mg.gameweek;
  const applied: Transfer[] = [];
  const skipped: TransferResult["skipped"] = [];

  mg.transfers.forEach((t, i) => {
    if (!st.actualSquad.has(t.playerOut)) {
      skipped.push({ transfer: t, reason: "not-owned" });
      return;
    }
    const stand = st.routeOf.get(t.playerOut) ?? t.playerOut;

    // The actual squad always follows the real transfer; only the route's own squad may not.
    const retain = () => {
      st.actualSquad.delete(t.playerOut);
      st.actualSquad.add(t.playerIn);
      st.routeOf.delete(t.playerOut);
      if (stand === t.playerIn) st.routeOf.delete(t.playerIn);
      else st.routeOf.set(t.playerIn, stand);
    };

    if (flags.reverted[i]) return retain();
    if (flags.frozen[i]) {
      skipped.push({ transfer: t, reason: "frozen" });
      return retain();
    }
    if (st.squad.has(t.playerIn)) {
      // Rebuy (or buying a player the route already holds as a stand-in) collapses into a no-op.
      skipped.push({ transfer: t, reason: "already-owned" });
      return retain();
    }

    const purchase = st.purchase.get(stand) ?? t.priceOut;
    const sell =
      stand === t.playerOut && purchase === ctx.actualOutPurchase.get(t)
        ? t.priceOut
        : sellingPrice(purchase, priceAt(snapshot, gw, stand, purchase), rules.sellOnFee);
    const bank = st.bank + sell - t.priceIn;

    if (strict) {
      let reason: SkipReason | null = null;
      if (bank < 0) reason = "budget";
      else {
        const club = snapshot.players[t.playerIn].club;
        const without = [...st.squad].filter((p) => p !== stand);
        if (clubCount(snapshot, without, club) + 1 > rules.clubLimit) reason = "club-limit";
      }
      if (reason) {
        skipped.push({ transfer: t, reason });
        return retain();
      }
    }

    st.actualSquad.delete(t.playerOut);
    st.actualSquad.add(t.playerIn);
    st.routeOf.delete(t.playerOut);
    st.routeOf.delete(t.playerIn);
    st.squad.delete(stand);
    st.squad.add(t.playerIn);
    st.purchase.delete(stand);
    st.purchase.set(t.playerIn, t.priceIn);
    st.bank = bank;
    applied.push({ ...t, playerOut: stand, priceOut: sell });
  });
  return { applied, skipped };
}

function violates(snapshot: Snapshot, st: State): boolean {
  if (st.bank < 0) return true;
  const counts = new Map<number, number>();
  for (const p of st.squad) {
    const c = snapshot.players[p].club;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.values()].some((n) => n > snapshot.rules.clubLimit);
}

function sameSet(a: Iterable<PlayerId>, b: Set<PlayerId>): boolean {
  let n = 0;
  for (const x of a) {
    if (!b.has(x)) return false;
    n++;
  }
  return n === b.size;
}

/** Simulate one Route through every finished GW in the Snapshot. Deterministic and pure. */
export function simulate(snapshot: Snapshot, key: RouteKey): Route {
  const { rules } = snapshot;
  const ctx = getCtx(snapshot);
  const reverted = new Set(key.reverted);
  const outKey: RouteKey = { ...key, reverted: [...key.reverted].sort() };

  let cut = Infinity;
  if (key.policy === "freeze") {
    if (key.freezeFrom !== undefined) cut = key.freezeFrom * 1000;
    for (const id of reverted) cut = Math.min(cut, decisionCut(snapshot, id) ?? Infinity);
  }

  const mgws = snapshot.managerGameweeks;
  const gameweeks: RouteGameweek[] = [];
  if (mgws.length === 0) return { key: outKey, divergesAt: null, gameweeks, total: 0 };

  const first = mgws[0];
  let st: State = {
    routeOf: new Map(),
    squad: new Set(first.chosenLineup.map((p) => p.player)),
    actualSquad: new Set(first.chosenLineup.map((p) => p.player)),
    purchase: new Map(),
    bank: first.official.bank,
  };
  for (const p of st.squad) st.purchase.set(p, priceAt(snapshot, first.gameweek, p, 0));

  let ft = 1; // free transfers for the second GW: GW1 squad selection is unlimited, then +1.
  // The previous GW's real chosen Lineup and its mapping through the Stand-ins (before the captain
  // fallback), which a reverted Free Hit replays.
  let lastReal: Pick[] = first.chosenLineup;
  let lastChosen: Pick[] = first.chosenLineup;
  let cumulative = 0;
  let divergesAt: GameweekId | null = null;

  mgws.forEach((mg, i) => {
    const gw = mg.gameweek;
    const chipActual = mg.chip;
    const chipReverted = chipActual !== null && reverted.has(chipDecisionId(gw, chipActual));
    const effChip = chipReverted ? null : chipActual;

    let ftBefore: number;
    let chosen: Pick[];
    let captainMoved = false;
    let squadForGw: PlayerId[];
    let applied: Transfer[] = [];
    let skipped: TransferResult["skipped"] = [];
    let hitPoints = 0;

    if (i === 0) {
      ftBefore = rules.squadSize;
      chosen = mg.chosenLineup;
      squadForGw = [...st.squad];
      ft = Math.min(rules.maxFreeTransfers, 1);
    } else {
      ftBefore = ft;
      for (const top of rules.freeTransferTopUps) if (top.gameweek === gw) ftBefore = Math.max(ftBefore, top.setTo);

      if (chipActual === "freehit") {
        // Never touches the permanent squad: the real Free Hit squad is used, or, if the chip is the
        // reverted Decision, the route's own squad with its previous GW's Lineup (slots + captaincy).
        if (chipReverted) {
          ({ lineup: chosen, moved: captainMoved } = applyCaptainFallback(lastReal, lastChosen));
          squadForGw = [...st.squad];
        } else {
          chosen = mg.chosenLineup;
          squadForGw = mg.chosenLineup.map((p) => p.player);
        }
        ft = Math.min(rules.maxFreeTransfers, ftBefore + 1);
      } else {
        const flags: TransferFlags = { reverted: [], frozen: [] };
        mg.transfers.forEach((t, idx) => {
          const isReverted =
            reverted.has(transferDecisionId(t)) ||
            reverted.has(transferSetDecisionId(gw)) ||
            (chipActual === "wildcard" && chipReverted);
          flags.reverted.push(isReverted);
          flags.frozen.push(!isReverted && gw * 1000 + idx >= cut);
        });

        // Validate a GW's transfers as one set first (FPL does); only if the set is impossible on this
        // route fall back to applying them one by one and skipping the ones that don't fit.
        const trial = cloneState(st);
        let res = processTransfers(snapshot, ctx, trial, mg, flags, false);
        if (violates(snapshot, trial)) {
          const strictState = cloneState(st);
          res = processTransfers(snapshot, ctx, strictState, mg, flags, true);
          st = strictState;
        } else {
          st = trial;
        }
        applied = res.applied;
        skipped = res.skipped;

        const n = applied.length;
        if (chipActual === "wildcard" && !chipReverted) {
          ft = Math.min(rules.maxFreeTransfers, ftBefore + 1);
        } else {
          hitPoints = Math.max(0, n - ftBefore) * rules.hitCost;
          ft = Math.min(rules.maxFreeTransfers, Math.max(ftBefore - n, 0) + 1);
        }

        const mapped = mg.chosenLineup.map((p) => ({ ...p, player: st.routeOf.get(p.player) ?? p.player }));
        ({ lineup: chosen, moved: captainMoved } = applyCaptainFallback(mg.chosenLineup, mapped));
        squadForGw = [...st.squad];
        lastReal = mg.chosenLineup;
        lastChosen = mapped;
      }
    }

    const scored = scoreLineup(snapshot, gw, chosen, effChip);
    const netPoints = scored.grossPoints - hitPoints;
    cumulative += netPoints;
    const converged = sameSet(squadForGw, new Set(mg.chosenLineup.map((p) => p.player)));
    if (divergesAt === null && (!converged || effChip !== chipActual)) divergesAt = gw;

    gameweeks.push({
      gameweek: gw,
      squad: squadForGw,
      lineup: scored.lineup,
      chip: effChip,
      captain: scored.captain,
      viceCaptain: scored.viceCaptain,
      effectiveCaptain: scored.effectiveCaptain,
      ...(captainMoved ? { captainMovedToVice: true } : {}),
      transfersApplied: applied,
      transfersSkipped: skipped,
      freeTransfers: ftBefore,
      hitPoints,
      grossPoints: scored.grossPoints,
      netPoints,
      cumulativePoints: cumulative,
      bank: st.bank,
      standIns: Object.fromEntries(st.routeOf),
      converged,
      lens: computeLenses(snapshot, gw, scored, effChip),
    });
  });

  return { key: outKey, divergesAt, gameweeks, total: cumulative };
}
