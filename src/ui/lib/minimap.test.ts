import { describe, expect, it } from "vitest";
import { clampToBounds, fitMinimap, minimapToWorld, viewCenteredOn, viewportInMinimap, visibleWorld } from "./minimap";

const bounds = { x: -100, y: -500, w: 8000, h: 1000 };
const mini = { w: 220, h: 120 };
const screen = { w: 1440, h: 840 };

describe("minimap maths", () => {
  const fit = fitMinimap(bounds, mini);

  it("fits the whole world inside the minimap, centred", () => {
    const tl = { x: bounds.x * fit.k + fit.ox, y: bounds.y * fit.k + fit.oy };
    const br = { x: (bounds.x + bounds.w) * fit.k + fit.ox, y: (bounds.y + bounds.h) * fit.k + fit.oy };
    expect(tl.x).toBeGreaterThanOrEqual(0);
    expect(tl.y).toBeGreaterThanOrEqual(0);
    expect(br.x).toBeLessThanOrEqual(mini.w);
    expect(br.y).toBeLessThanOrEqual(mini.h);
    // the long side touches the padding, the other side is centred
    expect(tl.x + (mini.w - br.x)).toBeCloseTo(12, 5);
    expect(tl.y).toBeCloseTo(mini.h - br.y, 5);
  });

  it("shows the part of the world the screen covers", () => {
    expect(visibleWorld({ x: 0, y: 0, k: 1 }, screen)).toEqual({ x: 0, y: 0, w: 1440, h: 840 });
    expect(visibleWorld({ x: -200, y: 100, k: 0.5 }, screen)).toEqual({ x: 400, y: -200, w: 2880, h: 1680 });
  });

  it("the viewport rectangle scales with zoom and moves with the pan", () => {
    const a = viewportInMinimap({ x: 0, y: 0, k: 1 }, screen, fit);
    const zoomedOut = viewportInMinimap({ x: 0, y: 0, k: 0.5 }, screen, fit);
    expect(zoomedOut.w).toBeCloseTo(a.w * 2, 5);
    expect(zoomedOut.h).toBeCloseTo(a.h * 2, 5);
    const panned = viewportInMinimap({ x: -1000, y: 0, k: 1 }, screen, fit);
    expect(panned.x - a.x).toBeCloseTo(1000 * fit.k, 5);
    expect(panned.y).toBeCloseTo(a.y, 5);
  });

  it("a click on the minimap is the same point in the world, and centring on it round-trips", () => {
    const w = minimapToWorld(110, 60, fit);
    // the middle of the minimap is the middle of the world
    expect(w.x).toBeCloseTo(bounds.x + bounds.w / 2, 3);
    expect(w.y).toBeCloseTo(bounds.y + bounds.h / 2, 3);
    const view = viewCenteredOn(w, screen, 0.8);
    const seen = visibleWorld(view, screen);
    expect(seen.x + seen.w / 2).toBeCloseTo(w.x, 5);
    expect(seen.y + seen.h / 2).toBeCloseTo(w.y, 5);
    expect(view.k).toBe(0.8);
    // and the viewport rectangle is then centred on the click
    const r = viewportInMinimap(view, screen, fit);
    expect(r.x + r.w / 2).toBeCloseTo(110, 3);
    expect(r.y + r.h / 2).toBeCloseTo(60, 3);
  });

  it("clamps a point outside the canvas back onto it", () => {
    expect(clampToBounds({ x: -9999, y: 9999 }, bounds)).toEqual({ x: -100, y: 500 });
    expect(clampToBounds({ x: 10, y: 20 }, bounds)).toEqual({ x: 10, y: 20 });
  });
});
