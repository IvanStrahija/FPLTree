/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTree, listDecisions } from "../../engine";
import { buildSnapshot } from "../../snapshot";
import type { RawFplBundle } from "../../snapshot";
import { toTreeData } from "../model";
import type { TreeData } from "../model";
import { appliedTransfers, childForks, forkKey, forkableDecisions, isForkable, rootNodes, routeFor } from "./forks";
import type { ForkNode } from "./forks";
import { buildBranches, playerName } from "./routes";

// The demo bundle the app ships with: real 2026/27 data for an anonymised Manager.
const bundle = JSON.parse(
  readFileSync(new URL("../../../public/demo/manager-a.bundle.json", import.meta.url), "utf8"),
) as RawFplBundle;
const snapshot = buildSnapshot(bundle);
const tree = buildTree(snapshot);
const data: TreeData = toTreeData(snapshot, tree, listDecisions(snapshot), true);
const roots = rootNodes(data, buildBranches(data));

const name = (id: number) => playerName(data, id);
const rootKeeping = (player: string, gw: number): ForkNode => {
  const n = roots.find((r) => r.decision.kind === "transfer" && r.decision.gameweek === gw && name(r.decision.transfer.playerOut) === player);
  if (!n) throw new Error(`no first-level branch keeping ${player} at GW${gw}`);
  return n;
};

describe("nested forks", () => {
  it("forkKey adds the decision to the parent's Decision Set, sorted, under Follow-the-slot", () => {
    const key = forkKey({ reverted: ["t:9:2>1", "c:3:3xc"], policy: "follow-slot" }, "t:11:5>6");
    expect(key).toEqual({ policy: "follow-slot", reverted: ["c:3:3xc", "t:11:5>6", "t:9:2>1"] });
    expect(key.freezeFrom).toBeUndefined();
  });

  it("forking the GW10 'kept Calvert-Lewin' branch at a later GW reverts both decisions", () => {
    const parent = rootKeeping("Calvert-Lewin", 10);
    const kids = childForks(data, parent);
    expect(kids.length).toBeGreaterThan(0);
    for (const k of kids) {
      expect(k.route.key.policy).toBe("follow-slot");
      expect(k.route.key.reverted).toHaveLength(2);
      expect(k.route.key.reverted).toContain(parent.decision.id);
      expect(k.route.key.reverted).toContain(k.decision.id);
      expect(k.route.key.reverted).toEqual([...k.route.key.reverted].sort());
      expect(k.decision.gameweek).toBeGreaterThan(10);
      expect(k.parentId).toBe(parent.id);
      expect(k.depth).toBe(1);
      expect(k.deltaParent).toBe(k.route.total - parent.route.total);
      expect(k.deltaSeason).toBe(k.route.total - data.actual.total);
    }
  });

  it("the player kept in the first revert is still in the nested route's squad (kept Calvert-Lewin, then kept Kayode)", () => {
    const parent = rootKeeping("Calvert-Lewin", 10);
    const kept = parent.decision.kind === "transfer" ? parent.decision.transfer.playerOut : -1;
    const kayode = childForks(data, parent).find((k) => k.decision.kind === "transfer" && name(k.decision.transfer.playerOut) === "Kayode");
    expect(kayode, "a fork 'also kept Kayode' exists on the Calvert-Lewin branch").toBeDefined();
    expect(kayode!.label).toBe("If you'd also kept Kayode");
    expect(kayode!.route.key.reverted).toEqual([parent.decision.id, kayode!.decision.id].sort());
    // (a Free Hit GW plays a one-week squad on every route, so it says nothing about the permanent one)
    for (const rg of kayode!.route.gameweeks.filter((g) => g.gameweek >= parent.startGw && g.chip !== "freehit")) {
      // Calvert-Lewin stays in the squad for every GW from the first revert on, as does Kayode from his fork on.
      expect(rg.squad, `GW${rg.gameweek}`).toContain(kept);
      if (rg.gameweek >= kayode!.startGw) expect(rg.squad, `GW${rg.gameweek}`).toContain(kayode!.decision.kind === "transfer" ? kayode!.decision.transfer.playerOut : -1);
    }
    // ... whereas the first-level "kept Kayode" route (from the actual route) never had Calvert-Lewin.
    const flat = roots.find((r) => r.decision.id === kayode!.decision.id)!;
    expect(flat.route.gameweeks.find((g) => g.gameweek === kayode!.startGw)!.squad).not.toContain(kept);
  });

  it("any other nested fork also keeps the first-revert player unless the fork sells that very player", () => {
    for (const parent of roots.filter((r) => r.decision.kind === "transfer")) {
      const kept = parent.decision.kind === "transfer" ? parent.decision.transfer.playerOut : -1;
      for (const k of childForks(data, parent)) {
        const soldHere = appliedTransfers(parent.route, k.decision).some((t) => t.playerOut === kept);
        if (soldHere) continue;
        const rg = k.route.gameweeks.find((g) => g.gameweek === k.startGw)!;
        expect(rg.squad, `${parent.label} then ${k.label}`).toContain(kept);
      }
    }
  });

  it("offers no fork for a transfer that was skipped on the branch, or whose chip was reverted", () => {
    let checkedSkip = false;
    for (const parent of roots) {
      const ids = new Set(forkableDecisions(parent.route, data.decisions, parent.startGw, parent.mergeGw).map((d) => d.id));
      for (const rg of parent.route.gameweeks) {
        for (const s of rg.transfersSkipped) {
          for (const d of data.decisions) {
            if (d.kind === "transfer" && d.transfer.time === s.transfer.time && d.transfer.playerIn === s.transfer.playerIn) {
              expect(ids.has(d.id), `${parent.label}: skipped ${d.id}`).toBe(false);
              expect(isForkable(parent.route, d)).toBe(false);
              checkedSkip = true;
            }
          }
        }
      }
    }
    // the reverted Triple Captain GW has no chip left to fork, and the reverted decision itself is never offered
    const tc = roots.find((r) => r.decision.kind === "chip" && r.decision.chip === "3xc")!;
    const tcIds = forkableDecisions(tc.route, data.decisions, 0, null).map((d) => d.id);
    expect(tcIds).not.toContain(tc.decision.id);
    expect(checkedSkip || roots.every((r) => r.route.gameweeks.every((g) => g.transfersSkipped.length === 0))).toBe(true);
  });

  it("only offers forks strictly after the parent's split GW, and none for the last-GW chip", () => {
    for (const parent of roots) {
      for (const k of childForks(data, parent)) expect(k.decision.gameweek).toBeGreaterThan(parent.startGw);
    }
    const fh = roots.find((r) => r.decision.kind === "chip" && r.decision.chip === "freehit")!;
    expect(childForks(data, fh)).toEqual([]);
  });

  it("nesting is recursive: a fork of a fork carries all three reverted ids", () => {
    const parent = rootKeeping("Calvert-Lewin", 10);
    const lvl1 = childForks(data, parent).find((k) => childForks(data, k).length > 0);
    expect(lvl1).toBeDefined();
    const lvl2 = childForks(data, lvl1!)[0];
    expect(lvl2.depth).toBe(2);
    expect(lvl2.route.key.reverted).toHaveLength(3);
    for (const id of [parent.decision.id, lvl1!.decision.id, lvl2.decision.id]) expect(lvl2.route.key.reverted).toContain(id);
  });

  it("routes are memoised by key", () => {
    const key = forkKey(rootKeeping("Calvert-Lewin", 10).route.key, childForks(data, rootKeeping("Calvert-Lewin", 10))[0].decision.id);
    expect(routeFor(snapshot, key)).toBe(routeFor(snapshot, { ...key, reverted: [...key.reverted].reverse() }));
  });
});
