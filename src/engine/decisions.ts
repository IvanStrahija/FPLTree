import type { ChipName, Decision, DecisionId, GameweekId, Snapshot, Transfer } from "./types";

export const transferDecisionId = (t: Transfer): DecisionId => `t:${t.gameweek}:${t.playerOut}>${t.playerIn}`;
export const transferSetDecisionId = (gw: GameweekId): DecisionId => `ts:${gw}`;
export const chipDecisionId = (gw: GameweekId, chip: ChipName): DecisionId => `c:${gw}:${chip}`;

/**
 * Every revertible Decision, ascending by gameweek.
 * - A GW's single transfers, plus its whole transfer set when it has 2+ (with 1 the set IS the transfer).
 * - Transfers made during a Wildcard or Free Hit GW are not Decisions on their own: the chip is.
 * - Each chip play.
 */
export function listDecisions(snapshot: Snapshot): Decision[] {
  const out: Decision[] = [];
  for (const mg of snapshot.managerGameweeks) {
    const chipHasTransfers = mg.chip === "wildcard" || mg.chip === "freehit";
    if (!chipHasTransfers) {
      for (const t of mg.transfers) {
        out.push({ id: transferDecisionId(t), kind: "transfer", gameweek: mg.gameweek, transfer: t });
      }
      if (mg.transfers.length >= 2) {
        out.push({
          id: transferSetDecisionId(mg.gameweek),
          kind: "transfer-set",
          gameweek: mg.gameweek,
          transfers: mg.transfers,
        });
      }
    }
    if (mg.chip) out.push({ id: chipDecisionId(mg.gameweek, mg.chip), kind: "chip", gameweek: mg.gameweek, chip: mg.chip });
  }
  return out;
}
