/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTree, listDecisions } from "../../engine";
import { buildSnapshot } from "../../snapshot";
import type { RawFplBundle } from "../../snapshot";
import { toTreeData } from "../model";
import type { TreeData } from "../model";
import { childForks, groupIdentical, rootNodes, sameRoute } from "./forks";
import type { ForkNode } from "./forks";
import { laterSummary, skipWhy } from "./knockons";
import { buildBranches, isSingleDecision, playerName } from "./routes";

const bundle = JSON.parse(readFileSync(new URL("../../../public/demo/manager-a.bundle.json", import.meta.url), "utf8")) as RawFplBundle;
const snapshot = buildSnapshot(bundle);
const data: TreeData = toTreeData(snapshot, buildTree(snapshot), listDecisions(snapshot), true);
const branches = buildBranches(data);
const roots = rootNodes(data, branches);
const name = (id: number) => playerName(data, id);

const keeping = (player: string, gw: number): ForkNode => {
  const n = roots.find((r) => r.decision.kind === "transfer" && r.decision.gameweek === gw && name(r.decision.transfer.playerOut) === player);
  if (!n) throw new Error(`no branch keeping ${player} at GW${gw}`);
  return n;
};

describe("knock-on summary (GW4 on the demo fixture)", () => {
  it("'kept B.Fernandes' lists both blocked transfers, with the right reasons", () => {
    const n = keeping("B.Fernandes", 4);
    // (listed in the order the real transfers were made)
    const byName = [...n.blocked.atFork].sort((a, b) => a.out.localeCompare(b.out));
    expect(byName.map((b) => [b.out, b.in, b.reason, b.gw])).toEqual([
      ["Maguire", "Konsa", "club-limit", 4],
      ["Tzolis", "Rogers", "budget", 4],
    ]);
    expect(byName.map((b) => b.text)).toEqual([
      "Maguire \u2192 Konsa (would be 4 ARS players)",
      "Tzolis \u2192 Rogers (not enough money)",
    ]);
    // ... and one more real transfer, much later, that it could not afford either
    expect(n.blocked.later.map((b) => [b.gw, b.text])).toEqual([[10, "Calvert-Lewin \u2192 Isak (not enough money)"]]);
    expect(laterSummary(n.blocked)).toBe("+1 later transfer blocked");
  });

  it("'kept Tzolis' only loses Maguire \u2192 Konsa (club limit); Tzolis \u2192 Rogers is the one it kept", () => {
    const n = keeping("Tzolis", 4);
    expect(n.blocked.atFork.map((b) => b.text)).toEqual(["Maguire \u2192 Konsa (would be 4 ARS players)"]);
  });

  it("uses the plain-words wording for every skip reason", () => {
    const t = data.actual.gameweeks.flatMap((g) => g.transfersApplied)[0];
    expect(skipWhy("budget", t, data)).toBe("not enough money");
    expect(skipWhy("already-owned", t, data)).toBe("already had him");
    expect(skipWhy("frozen", t, data)).toBe("frozen");
    expect(skipWhy("club-limit", t, data)).toMatch(/^would be 4 [A-Z]{3} players$/);
  });

  it("counts blocked transfers at later GWs separately", () => {
    const withLater = roots.find((r) => r.blocked.later.length > 0);
    if (withLater) {
      expect(laterSummary(withLater.blocked)).toBe(`+${withLater.blocked.later.length} later transfer${withLater.blocked.later.length === 1 ? "" : "s"} blocked`);
      for (const b of withLater.blocked.later) expect(b.gw).not.toBe(withLater.startGw);
    }
    expect(laterSummary({ atFork: [], later: [] })).toBeNull();
  });

  it("a nested fork only reports the skips it added to its parent's", () => {
    const parent = keeping("B.Fernandes", 4);
    for (const kid of childForks(data, parent)) {
      const inherited = new Set(parent.route.gameweeks.flatMap((g) => g.transfersSkipped.map((s) => `${g.gameweek}|${s.transfer.playerIn}`)));
      for (const b of [...kid.blocked.atFork, ...kid.blocked.later]) {
        const t = kid.route.gameweeks.find((g) => g.gameweek === b.gw)!.transfersSkipped.find((s) => `${b.out} \u2192 ${b.in}` === `${name(s.transfer.playerOut)} \u2192 ${name(s.transfer.playerIn)}`)!;
        expect(inherited.has(`${b.gw}|${t.transfer.playerIn}`), `${kid.label}: ${b.text}`).toBe(false);
      }
    }
  });
});

describe("identical routes are one card", () => {
  it("'kept B.Fernandes' and 'none of the GW4 transfers' are the same route and are shown together", () => {
    const fern = keeping("B.Fernandes", 4);
    const set = branches.find((b) => isSingleDecision(b.route) && b.decisions[0].id === "ts:4")!;
    expect(sameRoute(fern.route, set.route)).toBe(true);
    expect(fern.aliases.map((a) => a.decision.id)).toEqual(["ts:4"]);
    expect(fern.label).toBe("If you'd kept B.Fernandes = made none of the GW4 transfers");
    // ... and the set is no longer a card of its own
    expect(roots.some((r) => r.decision.id === "ts:4")).toBe(false);
  });

  it("different routes are never merged: 'kept Tzolis' (\u221267) stays on its own", () => {
    const tz = keeping("Tzolis", 4);
    expect(tz.aliases).toEqual([]);
    expect(tz.deltaSeason).not.toBe(keeping("B.Fernandes", 4).deltaSeason);
  });

  it("only siblings from the same Decision Point are grouped", () => {
    const parent = data.actual;
    const all = rootNodes(data, branches);
    const regrouped = groupIdentical(all, parent, data);
    expect(regrouped.map((n) => n.id).sort()).toEqual(all.map((n) => n.id).sort());
    for (const n of all) for (const a of n.aliases) expect(a.startGw).toBe(n.startGw);
  });
});
