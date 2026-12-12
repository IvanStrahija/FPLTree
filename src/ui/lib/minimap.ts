// Minimap maths: where the viewport sits in a small overview of the whole canvas, and back.
// "World" is the canvas' own coordinate system (the one buildCanvas returns); the view is the pan/zoom state
// { x, y, k } so that screen = world * k + (x, y).

import type { Rect } from "./canvasLayout";

export interface View {
  x: number;
  y: number;
  k: number;
}
export interface Size {
  w: number;
  h: number;
}
/** How the world is drawn inside the minimap: screen = world * k + (ox, oy). */
export interface MiniFit {
  k: number;
  ox: number;
  oy: number;
}

/** Fit `bounds` into a minimap of `mini` size, centred, with `pad` around it. */
export function fitMinimap(bounds: Rect, mini: Size, pad = 6): MiniFit {
  const k = Math.min((mini.w - pad * 2) / bounds.w, (mini.h - pad * 2) / bounds.h);
  return { k, ox: (mini.w - bounds.w * k) / 2 - bounds.x * k, oy: (mini.h - bounds.h * k) / 2 - bounds.y * k };
}

/** The part of the world the screen shows right now, in world pixels. */
export function visibleWorld(view: View, screen: Size): Rect {
  return { x: -view.x / view.k + 0, y: -view.y / view.k + 0, w: screen.w / view.k, h: screen.h / view.k }; // (+ 0 turns -0 into 0)
}

/** The viewport rectangle, in minimap pixels. */
export function viewportInMinimap(view: View, screen: Size, fit: MiniFit): Rect {
  const v = visibleWorld(view, screen);
  return { x: v.x * fit.k + fit.ox, y: v.y * fit.k + fit.oy, w: v.w * fit.k, h: v.h * fit.k };
}

/** A point on the minimap (minimap pixels) as a point in the world. */
export function minimapToWorld(px: number, py: number, fit: MiniFit): { x: number; y: number } {
  return { x: (px - fit.ox) / fit.k, y: (py - fit.oy) / fit.k };
}

/** The view that puts `world` in the middle of the screen, keeping the zoom. */
export function viewCenteredOn(world: { x: number; y: number }, screen: Size, k: number): View {
  return { k, x: screen.w / 2 - world.x * k, y: screen.h / 2 - world.y * k };
}

/** Keep a world point inside the canvas, so a click at the edge of the minimap can't fling the view away. */
export function clampToBounds(p: { x: number; y: number }, bounds: Rect): { x: number; y: number } {
  return { x: Math.min(bounds.x + bounds.w, Math.max(bounds.x, p.x)), y: Math.min(bounds.y + bounds.h, Math.max(bounds.y, p.y)) };
}
