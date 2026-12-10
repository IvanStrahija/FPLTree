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
  }, []);

  const set = useCallback(
    (next: ViewState, animate = false) => {
      const world = worldRef.current;
      if (!world) return;
      window.clearTimeout(animTimer.current);
      world.style.transition = animate ? "transform 0.55s cubic-bezier(0.2, 0.7, 0.2, 1)" : "none";
      view.current = { ...next, k: Math.min(K_MAX, Math.max(K_MIN, next.k)) };
      apply();
      if (animate) animTimer.current = window.setTimeout(() => (world.style.transition = "none"), 600);
    },
    [apply],
  );

  const zoomAt = useCallback(
    (factor: number, cx: number, cy: number, animate = false) => {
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
    (rect: Rect, opts: { pad?: number; maxK?: number; minK?: number; animate?: boolean; align?: "center" | "left"; safeRight?: number; safeBottom?: number; anchorY?: number } = {}) => {
      const { w: fullW, h: fullH } = size();
      const h = fullH - (opts.safeBottom ?? 0); // and clear of the zoom dock / hint pill along the bottom
      const w = fullW - (opts.safeRight ?? 0); // keep clear of the floating controls
      const pad = opts.pad ?? 48;
      const natural = Math.min((w - pad * 2) / rect.w, (h - pad * 2) / rect.h);
      const k = Math.min(opts.maxK ?? 1, Math.max(opts.minK ?? K_MIN, natural));
      // If it can't fit even at the smallest zoom, start from its left edge instead of the middle.
      const x = opts.align === "left" || natural < K_MIN ? pad - rect.x * k : w / 2 - (rect.x + rect.w / 2) * k;
      // If it can't fit at the smallest zoom, keep `anchorY` (the trunk) in the middle rather than the rect's centre.
      const cy = natural < (opts.minK ?? K_MIN) && opts.anchorY !== undefined ? opts.anchorY : rect.y + rect.h / 2;
      const y = h / 2 - cy * k;
      set({ k, x, y }, opts.animate ?? true);
    },
    [set],
  );

  const zoomBy = useCallback(
    (factor: number) => {
      const { w, h } = size();
      zoomAt(factor, w / 2, h / 2, true);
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
      e.preventDefault();
      window.clearTimeout(animTimer.current);
      if (worldRef.current) worldRef.current.style.transition = "none";
      const p = local(e);
      if (e.shiftKey && !e.ctrlKey) {
        view.current = { ...view.current, x: view.current.x - (e.deltaY || e.deltaX) };
        apply();
        return;
      }
      const unit = e.deltaMode === 1 ? 16 : 1;
      const rate = e.ctrlKey ? 0.01 : 0.0016;
      zoomAt(Math.exp(-e.deltaY * unit * rate), p.x, p.y);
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

  return { viewportRef, worldRef, view, set, fitRect, zoomBy, onChange };
}
