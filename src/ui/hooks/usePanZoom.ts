import { useCallback, useEffect, useRef } from "react";
import type { Rect } from "../lib/canvasLayout";

export interface ViewState {
  x: number;
  y: number;
  k: number;
}

const K_MIN = 0.1;
const K_MAX = 1.6;
const DRAG_THRESHOLD = 5;

/**
 * Pan and zoom for a transformed "world" element, with plain pointer events (no deps).
 * Drag to pan, wheel / trackpad pinch / two-finger touch to zoom, arrow keys and +/-/0.
 * The transform is written straight to the DOM (no React re-render per frame).
 */
export function usePanZoom(options: { onStep?: (dir: -1 | 1) => void } = {}) {
  const stepRef = useRef(options.onStep);
  stepRef.current = options.onStep;
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const view = useRef<ViewState>({ x: 0, y: 0, k: 1 });
  const animTimer = useRef<number | undefined>(undefined);
  const onChange = useRef<(() => void) | null>(null);
  const listeners = useRef(new Set<(v: ViewState) => void>());

  const apply = useCallback(() => {
    const world = worldRef.current;
    const vp = viewportRef.current;
    if (!world || !vp) return;
    const { x, y, k } = view.current;
    world.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    vp.style.backgroundPosition = `${x}px ${y}px`;
    vp.style.backgroundSize = `${32 * k}px ${32 * k}px`;
    vp.style.backgroundImage = k < 0.3 ? "none" : "";
    vp.style.setProperty("--k", String(k));
    onChange.current?.();
    listeners.current.forEach((fn) => fn(view.current));
  }, []);

  /** `animate`: false = jump, true = a smooth move, or a number of milliseconds for a quick one (zoom steps). */
  const set = useCallback(
    (next: ViewState, animate: boolean | number = false) => {
      const world = worldRef.current;
      if (!world) return;
      window.clearTimeout(animTimer.current);
      const ms = animate === true ? 550 : animate === false ? 0 : animate;
      world.style.transition = ms > 0 ? `transform ${ms}ms cubic-bezier(0.2, 0.7, 0.2, 1)` : "none";
      view.current = { ...next, k: Math.min(K_MAX, Math.max(K_MIN, next.k)) };
      apply();
      if (ms > 0) animTimer.current = window.setTimeout(() => (world.style.transition = "none"), ms + 50);
    },
    [apply],
  );

  const zoomAt = useCallback(
    (factor: number, cx: number, cy: number, animate: boolean | number = false) => {
      const v = view.current;
      const k = Math.min(K_MAX, Math.max(K_MIN, v.k * factor));
      const f = k / v.k;
      set({ k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f }, animate);
    },
    [set],
  );

  const size = () => {
    const r = viewportRef.current?.getBoundingClientRect();
    return { w: r?.width ?? 800, h: r?.height ?? 600 };
  };

  /** Scale and position so `rect` (world px) fills the viewport with `pad` around it. */
  const fitRect = useCallback(
    (rect: Rect, opts: { pad?: number; maxK?: number; minK?: number; animate?: boolean; align?: "center" | "left"; safeRight?: number; safeBottom?: number; safeTop?: number; anchorY?: number } = {}) => {
      const { w: fullW, h: fullH } = size();
      const top = opts.safeTop ?? 0; // clear of the floating GW strip along the top
      const h = fullH - (opts.safeBottom ?? 0) - top; // and clear of the zoom dock / hint pill along the bottom
      const w = fullW - (opts.safeRight ?? 0); // keep clear of the floating controls
      const pad = opts.pad ?? 48;
      const natural = Math.min((w - pad * 2) / rect.w, (h - pad * 2) / rect.h);
      const k = Math.min(opts.maxK ?? 1, Math.max(opts.minK ?? K_MIN, natural));
      // If it can't fit even at the smallest zoom, start from its left edge instead of the middle.
      const x = opts.align === "left" || natural < K_MIN ? pad - rect.x * k : w / 2 - (rect.x + rect.w / 2) * k;
      // If it can't fit at the smallest zoom, keep `anchorY` (the trunk) in the middle rather than the rect's centre.
      const cy = natural < (opts.minK ?? K_MIN) && opts.anchorY !== undefined ? opts.anchorY : rect.y + rect.h / 2;
      const y = top + h / 2 - cy * k;
      set({ k, x, y }, opts.animate ?? true);
    },
    [set],
  );

  /** Call `fn` on every pan/zoom (the minimap uses this to move its viewport rectangle without re-rendering). */
  const subscribe = useCallback((fn: (v: ViewState) => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  /** Put a world point in the middle of the screen, keeping the zoom. */
  const panToWorld = useCallback(
    (world: { x: number; y: number }, animate: boolean | number = false) => {
      const { w, h } = size();
      const k = view.current.k;
      set({ k, x: w / 2 - world.x * k, y: h / 2 - world.y * k }, animate);
    },
    [set],
  );

  const getSize = useCallback(() => size(), []);

  const zoomBy = useCallback(
    (factor: number) => {
      const { w, h } = size();
      zoomAt(factor, w / 2, h / 2, 220);
    },
    [zoomAt],
  );

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let drag: { sx: number; sy: number; ox: number; oy: number; active: boolean } | null = null;
    let pinch: { dist: number; k: number; cx: number; cy: number; x: number; y: number } | null = null;
    let suppress = false;

    const local = (e: { clientX: number; clientY: number }) => {
      const r = vp.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const pinchState = () => {
      const [a, b] = [...pointers.values()];
      return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pointers.set(e.pointerId, local(e));
      window.clearTimeout(animTimer.current);
      if (worldRef.current) worldRef.current.style.transition = "none";
      if (pointers.size === 1) {
        const p = local(e);
        drag = { sx: p.x, sy: p.y, ox: view.current.x, oy: view.current.y, active: false };
      } else if (pointers.size === 2) {
        const s = pinchState();
        pinch = { ...s, k: view.current.k, x: view.current.x, y: view.current.y };
        drag = null;
      }
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, local(e));
      if (pinch && pointers.size >= 2) {
        const s = pinchState();
        const k = Math.min(K_MAX, Math.max(K_MIN, (pinch.k * s.dist) / pinch.dist));
        const f = k / pinch.k;
        // Zoom about the starting midpoint, then follow the midpoint's movement.
        view.current = { k, x: s.cx - (pinch.cx - pinch.x) * f, y: s.cy - (pinch.cy - pinch.y) * f };
        suppress = true;
        apply();
        return;
      }
      if (!drag) return;
      const p = pointers.get(e.pointerId)!;
      const dx = p.x - drag.sx;
      const dy = p.y - drag.sy;
      if (!drag.active && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        drag.active = true;
        vp.classList.add("is-dragging");
        try {
          vp.setPointerCapture(e.pointerId);
        } catch {
          /* pointer already gone */
        }
      }
      if (drag.active) {
        view.current = { ...view.current, x: drag.ox + dx, y: drag.oy + dy };
        apply();
      }
    };
    const up = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (drag?.active || pinch) {
        suppress = true;
        window.setTimeout(() => (suppress = false), 0);
      }
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0) {
        drag = null;
        vp.classList.remove("is-dragging");
      } else if (pointers.size === 1) {
        // Continue as a drag from the remaining finger.
        const p = [...pointers.values()][0];
        drag = { sx: p.x, sy: p.y, ox: view.current.x, oy: view.current.y, active: true };
      }
    };
    const click = (e: MouseEvent) => {
      if (suppress) {
        e.stopPropagation();
        e.preventDefault();
        suppress = false;
      }
    };
    const wheel = (e: WheelEvent) => {
      // The canvas fills the screen, so the page behind it never scrolls; outside the canvas nothing is touched.
      e.preventDefault();
      window.clearTimeout(animTimer.current);
      if (worldRef.current) worldRef.current.style.transition = "none";
      const p = local(e);
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.shiftKey && !e.ctrlKey) {
        // shift + wheel: sideways
        view.current = { ...view.current, x: view.current.x - (e.deltaY || e.deltaX) * unit };
        apply();
      } else if (e.ctrlKey) {
        // trackpad pinch (the browser sends it as ctrl + wheel): follows the fingers, zooming to the cursor
        zoomAt(Math.exp(-e.deltaY * unit * 0.01), p.x, p.y);
      } else if (e.deltaX !== 0 && Math.abs(e.deltaX) >= Math.abs(e.deltaY) * 0.5) {
        // two-finger swipe on a trackpad (it has a sideways part): pan
        view.current = { ...view.current, x: view.current.x - e.deltaX * unit, y: view.current.y - e.deltaY * unit };
        apply();
      } else {
        // mouse wheel: zoom to the cursor, a capped amount per notch so it never jumps
        const dy = Math.max(-120, Math.min(120, e.deltaY * unit));
        zoomAt(Math.exp(-dy * 0.0016), p.x, p.y, 90);
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.target !== vp) return;
      const step = 90;
      const v = view.current;
      if (e.key === "ArrowLeft") stepRef.current ? stepRef.current(-1) : set({ ...v, x: v.x + step });
      else if (e.key === "ArrowRight") stepRef.current ? stepRef.current(1) : set({ ...v, x: v.x - step });
      else if (e.key === "ArrowUp") set({ ...v, y: v.y + step });
      else if (e.key === "ArrowDown") set({ ...v, y: v.y - step });
      else if (e.key === "+" || e.key === "=") zoomBy(1.25);
      else if (e.key === "-") zoomBy(0.8);
      else return;
      e.preventDefault();
    };

    vp.addEventListener("pointerdown", down);
    vp.addEventListener("pointermove", move);
    vp.addEventListener("pointerup", up);
    vp.addEventListener("pointercancel", up);
    vp.addEventListener("click", click, true);
    vp.addEventListener("wheel", wheel, { passive: false });
    vp.addEventListener("keydown", key);
    return () => {
      vp.removeEventListener("pointerdown", down);
      vp.removeEventListener("pointermove", move);
      vp.removeEventListener("pointerup", up);
      vp.removeEventListener("pointercancel", up);
      vp.removeEventListener("click", click, true);
      vp.removeEventListener("wheel", wheel);
      vp.removeEventListener("keydown", key);
    };
  }, [apply, set, zoomAt, zoomBy]);

  return { viewportRef, worldRef, view, set, fitRect, zoomBy, onChange, subscribe, panToWorld, getSize };
}
