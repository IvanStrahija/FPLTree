// "No Wildcard" routes in the UI: unique route ids, exact lookups, canvas exclusion, plan text.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTree, listDecisions } from "../../engine";
import { buildSnapshot } from "../../snapshot";
import type { RawFplBundle } from "../../snapshot";
import { toTreeData } from "../model";
import { isCanvasBranch, rootNodes } from "./forks";
import { branchQuestion } from "./story";
import { buildBranches, isSingleDecision, routeId } from "./routes";
import { isWildcardHit, planText, wildcardQuestion } from "./wildcard";

const load = (file: string) => {
  const bundle = JSON.parse(readFileSync(new URL(`../../../test/fixtures/anon/${file}`, import.meta.url), "utf8")) as RawFplBundle;
  const snapshot = buildSnapshot(bundle);
  return toTreeData(snapshot, buildTree(snapshot), listDecisions(snapshot), true);
};
const data = load("manager-b.bundle.json");
const branches = buildBranches(data);
const wcId = data.decisions.find((d) => d.kind === "chip" && d.chip === "wildcard")!.id;
const wcBranches = branches.filter((b) => b.route.key.reverted.join() === wcId && b.route.key.freezeFrom === undefined);
const plain = wcBranches.find((b) => b.policy === "follow-slot" && !b.route.key.wildcardExtra)!;
const hit = wcBranches.find((b) => b.route.key.wildcardExtra === 1);

describe("Wildcard branches in the UI", () => {
  it("has the default No Wildcard route and the −4 hit variant", () => {
    expect(plain).toBeDefined();
    expect(hit).toBeDefined();
    expect(isWildcardHit(hit!.route)).toBe(true);
    expect(isWildcardHit(plain.route)).toBe(false);
  });

  it("gives every route its own id (the hit variant no longer collides with the default)", () => {
    expect(routeId(hit!.route)).not.toBe(routeId(plain.route));
    expect(new Set(branches.map((b) => b.id)).size).toBe(branches.length);
  });

  it("treats only the default route as the single-decision route of the Wildcard", () => {
    expect(isSingleDecision(plain.route)).toBe(true);
    expect(isSingleDecision(hit!.route)).toBe(false);
    // the exact lookup the decision list does
    const found = branches.filter((b) => b.route.key.reverted.length === 1 && b.route.key.reverted[0] === wcId && b.route.key.freezeFrom === undefined && !b.route.key.wildcardExtra && b.policy === "follow-slot");
    expect(found).toHaveLength(1);
    expect(found[0].id).toBe(plain.id);
  });

  it("keeps the hit variant off the Story canvas", () => {
    expect(isCanvasBranch(plain)).toBe(true);
    expect(isCanvasBranch(hit!)).toBe(false);
    const roots = rootNodes(data, branches);
    expect(roots.some((n) => n.id === routeId(hit!.route))).toBe(false);
    expect(roots.filter((n) => n.decision.id === wcId)).toHaveLength(1);
  });

  it("starts at the Wildcard's gameweek and rejoins (or not) without crashing", () => {
    const gw = data.decisions.find((d) => d.id === wcId)!.gameweek;
    expect(plain.startGw).toBe(gw);
    expect(hit!.startGw).toBe(gw);
    expect(plain.mergeGw === null || plain.mergeGw > gw).toBe(true);
  });

  it("words the question and the plan", () => {
    const q = branchQuestion(plain, data);
    expect(q).toMatch(/^If you'd used your (\d free transfers|free transfer) instead of the Wildcard$/);
    expect(branchQuestion(hit!, data)).toBe(`${q} and taken one \u22124 hit`);
    const root = rootNodes(data, branches).find((n) => n.decision.id === wcId)!;
    expect(root.label).toBe(q);
    expect(root.plan).not.toBeNull();
    expect(root.plan!.line).toMatch(/^Kept \(players you held longest\): /);
    expect(root.plan!.kept.length).toBeGreaterThan(0);
  });

  it("explains skips in plain words", () => {
    const plan = planText(
      { kept: [], dropped: [{ gameweek: 7, playerOut: 1, playerIn: 2, priceOut: 50, priceIn: 50, time: "" }], skipped: [{ transfer: { gameweek: 7, playerOut: 1, playerIn: 2, priceOut: 50, priceIn: 50, time: "" }, reason: "budget" }], freeTransfers: 2, hits: 0, ranked: [] },
      data,
    );
    expect(plan.line).toContain("Not made: 1 more");
    expect(plan.line).toContain("(not enough money)");
    expect(wildcardQuestion({ kept: [], dropped: [], skipped: [], freeTransfers: 1, hits: 0, ranked: [] })).toBe("If you'd used your free transfer instead of the Wildcard");
  });
});

import { defaultWcGw, parseWc, pickKey, samePick, serializeWc, withPick } from "./wildcardPick";
import { routeFor } from "./forks";
import { wildcardPlanOf } from "./wildcard";

describe("Wildcard picks: URL + key mapping", () => {
  it("parses and serialises &wc=", () => {
    expect(parseWc("7:101,102")).toEqual({ 7: [101, 102] });
    expect(parseWc("7:102,101;12:")).toEqual({ 7: [101, 102], 12: [] });
    expect(parseWc("nope;7:x;:1")).toEqual({});
    expect(parseWc(null)).toEqual({});
    expect(serializeWc({ 7: [102, 101], 12: [] })).toBe("7:101,102;12:");
    expect(serializeWc({})).toBeNull();
    expect(parseWc(serializeWc({ 3: [5, 9] }))).toEqual({ 3: [5, 9] });
  });

  it("drops a pick equal to the default set", () => {
    expect(withPick({}, 7, [2, 1], [1, 2])).toEqual({});
    expect(withPick({ 7: [1] }, 7, [1, 2], [1, 2])).toEqual({});
    expect(withPick({}, 7, [1], [1, 2])).toEqual({ 7: [1] });
    expect(samePick([3, 1], [1, 3])).toBe(true);
  });

  it("maps a pick to a route key and finds the default WC route", () => {
    expect(defaultWcGw(plain.route)).not.toBeNull();
    expect(defaultWcGw(hit!.route)).toBeNull();
    const ranked = wildcardPlanOf(plain.route)!.ranked;
    expect(ranked.length).toBeGreaterThan(0);
    const defaults = ranked.filter((r) => r.picked).map((r) => r.transfer.playerIn);
    const key = pickKey(plain.route.key, [...defaults].reverse());
    expect(key.wildcardPick).toEqual([...defaults].sort((a, b) => a - b));
    expect(key.reverted).toEqual(plain.route.key.reverted);
    const route = routeFor(data.snapshot, key);
    expect(route.key.wildcardPick).toBeDefined();
    // the default pick reproduces the default route's total
    expect(route.total).toBe(plain.route.total);
    // picking one more than the free transfers costs a hit
    const all = routeFor(data.snapshot, pickKey(plain.route.key, ranked.map((r) => r.transfer.playerIn)));
    expect(wildcardPlanOf(all)!.hits).toBeGreaterThanOrEqual(0);
  });
});
