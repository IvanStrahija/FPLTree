// Draws the share card on a <canvas> 2D: no images, no dependencies, only the self-hosted fonts.

import type { TreeData } from "../model";
import { MINUS } from "./format";
import { cardTeamName } from "./shareHighlights";
import type { GlyphBranch, Highlight, LensTotal, ShareModel } from "./shareHighlights";

export type ShareFormat = "landscape" | "portrait";

export const SHARE_SIZE: Record<ShareFormat, { w: number; h: number }> = {
  landscape: { w: 1200, h: 630 },
  portrait: { w: 1080, h: 1350 },
};
export const SHARE_HOST = "fpltree.fplhindsight.workers.dev";
export const SHARE_TAGLINE = "What if I hadn't? My FPL season as a tree";

const C = {
  bg: "#0a1310",
  panel: "#111f19",
  panel2: "#16271f",
  line: "rgba(222,240,226,0.16)",
  chalk: "#eef3e4",
  muted: "#92a99b",
  dim: "#62786c",
  accent: "#c6f36a",
  up: "#54b9ff",
  down: "#ff9340",
};
const DISPLAY = "'Bricolage Grotesque', 'Avenir Next', system-ui, sans-serif";
const BODY = "'Instrument Sans', 'Avenir Next', system-ui, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, Menlo, monospace";

/** Make sure the self-hosted fonts are loaded before anything is drawn (canvas text never waits for them). */
export async function ensureFonts(): Promise<void> {
  if (!("fonts" in document)) return;
  await Promise.all([
    document.fonts.load(`800 48px ${DISPLAY}`),
    document.fonts.load(`700 48px ${DISPLAY}`),
    document.fonts.load(`500 24px ${BODY}`),
    document.fonts.load(`700 24px ${MONO}`),
  ]).catch(() => undefined);
  await document.fonts.ready;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Word-wrap to at most `maxLines`, ending with an ellipsis if it doesn't fit. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (ctx.measureText(next).width <= maxW || !cur) cur = next;
    else {
      lines.push(cur);
      cur = words[i];
      if (lines.length === maxLines - 1) {
        cur = words.slice(i).join(" ");
        break;
      }
    }
  }
  lines.push(cur);
  const last = lines.length - 1;
  while (lines[last].length > 1 && ctx.measureText(lines[last]).width > maxW) lines[last] = `${lines[last].slice(0, -2).trimEnd()}\u2026`;
  return lines.slice(0, maxLines);
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}\u2026`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}\u2026`;
}

function brand(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const s = size / 32;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineCap = "round";
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = C.chalk;
  ctx.beginPath();
  ctx.moveTo(3, 18);
  ctx.lineTo(29, 18);
  ctx.stroke();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = C.up;
  ctx.beginPath();
  ctx.moveTo(11, 18);
  ctx.bezierCurveTo(15, 18, 15, 7, 21, 7);
  ctx.lineTo(28, 7);
  ctx.stroke();
  ctx.strokeStyle = C.down;
  ctx.beginPath();
  ctx.moveTo(15, 18);
  ctx.bezierCurveTo(19, 18, 19, 27, 24, 27);
  ctx.lineTo(28, 27);
  ctx.stroke();
  ctx.restore();
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 ${size * 0.92}px ${DISPLAY}`;
  const tx = x + size * 1.25;
  const ty = y + size * 0.82;
  ctx.fillStyle = C.chalk;
  ctx.fillText("FPL", tx, ty);
  const w = ctx.measureText("FPL").width;
  ctx.fillStyle = C.accent;
  ctx.font = `800 ${size * 0.92}px ${DISPLAY}`;
  ctx.fillText("Tree", tx + w, ty);
}

/** The little tree: the trunk, plus the biggest movers placed by how many points they would have changed. */
function glyph(ctx: CanvasRenderingContext2D, g: GlyphBranch[], latestGw: number, x: number, y: number, w: number, h: number, scale: number) {
  const left = x + 36 * scale;
  const right = x + w - 40 * scale;
  const mid = y + h / 2;
  // Up and down are scaled separately so a small gain still lifts visibly off the trunk next to a big loss.
  const maxUp = Math.max(1, ...g.map((b) => Math.max(0, b.delta)));
  const maxDown = Math.max(1, ...g.map((b) => Math.max(0, -b.delta)));
  const reach = h / 2 - 44 * scale;
  const lane = (b: GlyphBranch) =>
    b.delta > 0 ? mid - Math.max(0.28, b.delta / maxUp) * reach : mid + Math.max(0.12, -b.delta / maxDown) * reach;
  const sorted = [...g].sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const b of sorted) {
    const x0 = left + b.at * (right - left - 90 * scale);
    const ty = Math.abs(b.delta) < 0.5 ? mid - 12 * scale : lane(b);
    ctx.strokeStyle = b.delta > 0 ? C.up : b.delta < 0 ? C.down : C.muted;
    ctx.globalAlpha = b.highlight ? 1 : 0.55;
    ctx.lineWidth = (b.highlight ? 6 : 4) * scale;
    ctx.beginPath();
    ctx.moveTo(x0, mid);
    ctx.bezierCurveTo(x0 + 40 * scale, mid, x0 + 30 * scale, ty, x0 + 70 * scale, ty);
    ctx.lineTo(right, ty);
    ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(right, ty, (b.highlight ? 8 : 5) * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    if (b.highlight) {
      ctx.font = `700 ${22 * scale}px ${MONO}`;
      ctx.textAlign = "right";
      ctx.fillText(b.delta > 0 ? `+${b.delta}` : `${MINUS}${Math.abs(b.delta)}`, right - 14 * scale, ty + (b.delta > 0 ? -14 : 30) * scale);
      ctx.textAlign = "left";
    }
  }
  // the trunk: what you actually did
  ctx.strokeStyle = C.chalk;
  ctx.lineWidth = 12 * scale;
  ctx.beginPath();
  ctx.moveTo(left, mid);
  ctx.lineTo(right, mid);
  ctx.stroke();
  ctx.fillStyle = C.bg;
  ctx.lineWidth = 4 * scale;
  for (const px of [left, right]) {
    ctx.beginPath();
    ctx.arc(px, mid, 9 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = C.dim;
  ctx.font = `600 ${15 * scale}px ${MONO}`;
  ctx.textAlign = "left";
  ctx.fillText("GW1", left - 4 * scale, mid + 40 * scale);
  ctx.textAlign = "right";
  ctx.fillText(`GW${latestGw}`, right + 4 * scale, mid - 26 * scale);
  ctx.textAlign = "left";
}

function highlightCard(ctx: CanvasRenderingContext2D, kind: "regret" | "best", h: Highlight | null, x: number, y: number, w: number, hh: number, s: number) {
  const color = kind === "regret" ? C.up : C.accent;
  roundRect(ctx, x, y, w, hh, 22 * s);
  ctx.fillStyle = C.panel;
  ctx.fill();
  ctx.lineWidth = 2.5 * s;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.8;
  ctx.stroke();
  ctx.globalAlpha = 1;
  const pad = 24 * s;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = color;
  ctx.font = `700 ${15 * s}px ${MONO}`;
  ctx.fillText(kind === "regret" ? "BIGGEST REGRET" : "BEST CALL", x + pad, y + 34 * s);
  if (!h) {
    ctx.fillStyle = C.muted;
    ctx.font = `600 ${24 * s}px ${BODY}`;
    const msg = kind === "regret" ? "Nothing I changed would have scored more." : "Nothing I changed lost me points.";
    wrap(ctx, msg, w - pad * 2, 2).forEach((l, i) => ctx.fillText(l, x + pad, y + 76 * s + i * 30 * s));
    return;
  }
  ctx.fillStyle = C.chalk;
  ctx.font = `700 ${28 * s}px ${DISPLAY}`;
  const lines = wrap(ctx, h.label, w - pad * 2, 2);
  lines.forEach((l, i) => ctx.fillText(l, x + pad, y + 72 * s + i * 33 * s));
  ctx.fillStyle = color;
  ctx.font = `700 ${34 * s}px ${MONO}`;
  ctx.fillText(fit(ctx, kind === "regret" ? `\u25B2 ${h.value}` : `\u2713 ${h.value}`, w - pad * 2), x + pad, y + hh - 22 * s);
}

/**
 * The hindsight totals: two small lime chips, "With best captain 985 +72". Secondary to the big real total, and worded
 * "With ..." so they never read as the real score. Shrinks its text to fit `maxW`.
 */
function lensChips(ctx: CanvasRenderingContext2D, lenses: LensTotal[], x: number, y: number, maxW: number, s: number) {
  const gap = 12 * s;
  let k = 1;
  const measure = (f: number) =>
    lenses.map((l) => {
      ctx.font = `600 ${18 * s * f}px ${BODY}`;
      const a = ctx.measureText(`With ${l.label.toLowerCase()} `).width;
      ctx.font = `700 ${20 * s * f}px ${MONO}`;
      const b = ctx.measureText(String(l.total)).width;
      const gain = l.gain >= 0 ? `+${l.gain}` : `${MINUS}${Math.abs(l.gain)}`;
      ctx.font = `600 ${16 * s * f}px ${MONO}`;
      const c = ctx.measureText(gain).width;
      return { a, b, c, gain, w: a + b + c + 8 * s * f + 28 * s * f };
    });
  let m = measure(k);
  while (k > 0.6 && m.reduce((t, i) => t + i.w, 0) + gap * (lenses.length - 1) > maxW) m = measure((k -= 0.04));
  const h = 38 * s * k;
  let cx = x;
  lenses.forEach((l, i) => {
    const it = m[i];
    roundRect(ctx, cx, y, it.w, h, h / 2);
    ctx.fillStyle = "rgba(198,243,106,0.1)";
    ctx.fill();
    ctx.lineWidth = 1.6 * s;
    ctx.strokeStyle = "rgba(198,243,106,0.6)";
    ctx.stroke();
    const base = y + h / 2 + 7 * s * k;
    let tx = cx + 14 * s * k;
    ctx.textAlign = "left";
    ctx.fillStyle = C.muted;
    ctx.font = `600 ${18 * s * k}px ${BODY}`;
    ctx.fillText(`With ${l.label.toLowerCase()} `, tx, base);
    tx += it.a;
    ctx.fillStyle = C.accent;
    ctx.font = `700 ${20 * s * k}px ${MONO}`;
    ctx.fillText(String(l.total), tx, base);
    tx += it.b + 8 * s * k;
    ctx.globalAlpha = 0.8;
    ctx.font = `600 ${16 * s * k}px ${MONO}`;
    ctx.fillText(it.gain, tx, base);
    ctx.globalAlpha = 1;
    cx += it.w + gap;
  });
}

export async function renderShareCard(data: TreeData, model: ShareModel, opts: { format: ShareFormat; hideName: boolean; hideHindsight?: boolean }): Promise<Blob> {
  await ensureFonts();
  const { w: W, h: H } = SHARE_SIZE[opts.format];
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  const portrait = opts.format === "portrait";
  const s = portrait ? 1.0 : 1.0;

  // background: night pitch with a soft glow in each corner
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const g1 = ctx.createRadialGradient(W * 0.92, -40, 20, W * 0.92, -40, W * 0.7);
  g1.addColorStop(0, "rgba(84,185,255,0.16)");
  g1.addColorStop(1, "rgba(84,185,255,0)");
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);
  const g2 = ctx.createRadialGradient(-40, H * 0.95, 20, -40, H * 0.95, W * 0.6);
  g2.addColorStop(0, "rgba(198,243,106,0.12)");
  g2.addColorStop(1, "rgba(198,243,106,0)");
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  const name = cardTeamName(data, opts.hideName);
  const sub = `${data.season} \u00B7 through GW${model.latestGw}`;
  const pad = portrait ? 64 : 56;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  if (!portrait) {
    brand(ctx, pad, 38, 42);
    ctx.fillStyle = C.chalk;
    ctx.font = `800 46px ${DISPLAY}`;
    ctx.fillText(fit(ctx, name, 540), pad, 150);
    ctx.fillStyle = C.muted;
    ctx.font = `600 21px ${MONO}`;
    ctx.fillText(sub, pad, 184);
    // total
    ctx.fillStyle = C.chalk;
    ctx.font = `800 172px ${DISPLAY}`;
    ctx.fillText(String(model.total), pad - 4, 332);
    const tw = ctx.measureText(String(model.total)).width;
    ctx.fillStyle = C.muted;
    ctx.font = `700 46px ${DISPLAY}`;
    ctx.fillText("pts", pad + tw + 12, 332);
    // glyph panel
    roundRect(ctx, 640, 104, 504, 262, 26);
    ctx.fillStyle = C.panel;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = C.line;
    ctx.stroke();
    glyph(ctx, model.glyph, model.latestGw, 640, 104, 504, 262, 1);
    if (!opts.hideHindsight) lensChips(ctx, model.lenses, pad, 352, 566, 1);
    // highlights
    const cy = 404;
    const ch = 146;
    if (model.empty) {
      roundRect(ctx, pad, cy, W - pad * 2, ch, 22);
      ctx.fillStyle = C.panel;
      ctx.fill();
      ctx.strokeStyle = C.line;
      ctx.stroke();
      ctx.fillStyle = C.chalk;
      ctx.font = `800 40px ${DISPLAY}`;
      ctx.fillText("No transfers yet", pad + 28, cy + 70);
      ctx.fillStyle = C.muted;
      ctx.font = `500 22px ${BODY}`;
      ctx.fillText("Nothing to ask \u201Cwhat if I hadn\u2019t?\u201D about, so far.", pad + 28, cy + 110);
    } else {
      const cw = (W - pad * 2 - 24) / 2;
      highlightCard(ctx, "regret", model.regret, pad, cy, cw, ch, s);
      highlightCard(ctx, "best", model.best, pad + cw + 24, cy, cw, ch, s);
    }
    // footer
    ctx.fillStyle = C.chalk;
    ctx.font = `600 25px ${DISPLAY}`;
    ctx.fillText(SHARE_TAGLINE, pad, 596);
    ctx.fillStyle = C.muted;
    ctx.font = `600 20px ${MONO}`;
    ctx.textAlign = "right";
    ctx.fillText(SHARE_HOST, W - pad, 596);
    ctx.textAlign = "left";
  } else {
    brand(ctx, pad, 52, 52);
    ctx.fillStyle = C.chalk;
    ctx.font = `800 66px ${DISPLAY}`;
    ctx.fillText(fit(ctx, name, W - pad * 2), pad, 232);
    ctx.fillStyle = C.muted;
    ctx.font = `600 28px ${MONO}`;
    ctx.fillText(sub, pad, 280);
    ctx.fillStyle = C.chalk;
    ctx.font = `800 290px ${DISPLAY}`;
    ctx.fillText(String(model.total), pad - 8, 530);
    const tw = ctx.measureText(String(model.total)).width;
    ctx.fillStyle = C.muted;
    ctx.font = `700 66px ${DISPLAY}`;
    ctx.fillText("pts", pad + tw + 16, 530);
    if (!opts.hideHindsight) lensChips(ctx, model.lenses, pad, 556, W - pad * 2, 1.5);
    roundRect(ctx, pad, 630, W - pad * 2, 290, 30);
    ctx.fillStyle = C.panel;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = C.line;
    ctx.stroke();
    glyph(ctx, model.glyph, model.latestGw, pad, 630, W - pad * 2, 290, 1.15);
    if (model.empty) {
      roundRect(ctx, pad, 940, W - pad * 2, 220, 26);
      ctx.fillStyle = C.panel;
      ctx.fill();
      ctx.strokeStyle = C.line;
      ctx.stroke();
      ctx.fillStyle = C.chalk;
      ctx.font = `800 54px ${DISPLAY}`;
      ctx.fillText("No transfers yet", pad + 36, 1030);
      ctx.fillStyle = C.muted;
      ctx.font = `500 28px ${BODY}`;
      ctx.fillText("Nothing to ask \u201Cwhat if I hadn\u2019t?\u201D about, so far.", pad + 36, 1084);
    } else {
      highlightCard(ctx, "regret", model.regret, pad, 934, W - pad * 2, 164, 1.12);
      highlightCard(ctx, "best", model.best, pad, 1112, W - pad * 2, 164, 1.12);
    }
    ctx.fillStyle = C.chalk;
    ctx.font = `600 27px ${DISPLAY}`;
    ctx.fillText(SHARE_TAGLINE, pad, 1322);
    ctx.textAlign = "right";
    ctx.fillStyle = C.muted;
    ctx.font = `600 20px ${MONO}`;
    ctx.fillText(SHARE_HOST, W - pad, 1322);
    ctx.textAlign = "left";
  }

  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not create the image."))), "image/png"));
}

/** A readable file name for a downloaded card. */
export function shareFileName(data: TreeData, format: ShareFormat, hideName: boolean): string {
  const base = hideName ? "my-season" : data.isDemo ? "demo-team" : data.manager.teamName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "my-season";
  return `fpltree-${base}-${format}.png`;
}
