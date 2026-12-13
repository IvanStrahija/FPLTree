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
      { kept: [], dropped: [{ gameweek: 7, playerOut: 1, playerIn: 2, priceOut: 50, priceIn: 50, time: "" }], skipped: [{ transfer: { gameweek: 7, playerOut: 1, playerIn: 2, priceOut: 50, priceIn: 50, time: "" }, reason: "budget" }], freeTransfers: 2, hits: 0 },
      data,
    );
    expect(plan.line).toContain("Not made: 1 more");
    expect(plan.line).toContain("(not enough money)");
    expect(wildcardQuestion({ kept: [], dropped: [], skipped: [], freeTransfers: 1, hits: 0 })).toBe("If you'd used your free transfer instead of the Wildcard");
  });
});
