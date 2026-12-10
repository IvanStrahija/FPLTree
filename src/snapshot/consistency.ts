import type { ManagerGameweek, PlayerId } from "../engine/types";

/**
 * Picks are ground truth; this only cross-checks them against the transfers log (adr/0003 §7 spirit).
 * On every non-Free-Hit GW: squad(gw) = permanentSquad(prev) - outs + ins, where the permanent squad
 * skips Free Hit GWs (the squad reverts after a Free Hit). Free Hit GWs are not checked.
 * Returns human-readable problems; empty = consistent.
 */
export function checkSquadConsistency(gws: ManagerGameweek[]): string[] {
  const problems: string[] = [];
  let perm: Set<PlayerId> | null = null;
  for (const mg of gws) {
    const squad = new Set(mg.chosenLineup.map((p) => p.player));
    if (squad.size !== mg.chosenLineup.length) problems.push(`GW${mg.gameweek}: duplicate players in lineup`);
    if (mg.chip === "freehit") {
      perm ??= squad;
      continue;
    }
    if (perm) {
      const expected = new Set(perm);
      for (const t of mg.transfers) {
        if (!expected.delete(t.playerOut)) problems.push(`GW${mg.gameweek}: transfer sold ${t.playerOut}, not in previous squad`);
        expected.add(t.playerIn);
      }
      const missing = [...expected].filter((p) => !squad.has(p));
      const extra = [...squad].filter((p) => !expected.has(p));
      if (missing.length || extra.length) {
        problems.push(`GW${mg.gameweek}: squad != previous squad + transfers (missing ${missing}, unexpected ${extra})`);
      }
    }
    perm = squad;
  }
  return problems;
}
