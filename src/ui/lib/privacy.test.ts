/// <reference types="node" />
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { buildTree, listDecisions } from "../../engine";
import { buildSnapshot } from "../../snapshot";
import type { RawFplBundle } from "../../snapshot";
import { toTreeData } from "../model";

const bundle = JSON.parse(readFileSync(new URL("../../../public/demo/manager-a.bundle.json", import.meta.url), "utf8")) as RawFplBundle;

describe("the manager's real name is never part of what the UI holds or shows", () => {
  const snapshot = buildSnapshot(bundle);
  const real = snapshot.manager.playerName;
  const data = toTreeData(snapshot, buildTree(snapshot), listDecisions(snapshot), true);

  it("the demo bundle does carry a name, so this test is meaningful", () => {
    expect(real.length).toBeGreaterThan(0);
  });

  it("TreeData has only the team name and id, and the snapshot it carries has the name blanked", () => {
    expect(Object.keys(data.manager).sort()).toEqual(["id", "teamName"]);
    expect(data.snapshot.manager.playerName).toBe("");
    expect(JSON.stringify(data.manager)).not.toContain(real);
    expect(JSON.stringify(data.snapshot.manager)).not.toContain(real);
  });

  it("the Analyst header renders the team name and season line only", async () => {
    const { Dashboard } = await import("../components/Dashboard");
    const html = renderToStaticMarkup(createElement(Dashboard, { data, onHome: () => undefined, onView: () => undefined }));
    expect(html).toContain(data.manager.teamName);
    expect(html).toContain(`through GW${data.latestGw}`);
    expect(html).not.toContain(real);
    expect(html).not.toContain(`team ${data.manager.id}`);
  });
});
