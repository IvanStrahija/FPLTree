// Home-kit colours for the simple shirts, keyed by FPL club short name. The one place to edit them.
// Colours only (no badges, crests or sponsor marks). Unknown clubs fall back to a neutral grey kit,
// so a club missing here, or a future promotion, never breaks the canvas.

export type KitStyle = "plain" | "stripes" | "sleeves";

export interface Kit {
  /** Main shirt colour. */
  a: string;
  /** Trim: collar, sleeves or stripes. */
  b: string;
  style: KitStyle;
}

const KITS: Record<string, Kit> = {
  ARS: { a: "#e0202b", b: "#ffffff", style: "sleeves" },
  AVL: { a: "#7b1e3f", b: "#8fc3ea", style: "sleeves" },
  BOU: { a: "#d3202c", b: "#15110f", style: "stripes" },
  BRE: { a: "#e2231a", b: "#ffffff", style: "stripes" },
  BHA: { a: "#1f6fd1", b: "#ffffff", style: "stripes" },
  BUR: { a: "#7a1b3a", b: "#8cc8f0", style: "sleeves" },
  CHE: { a: "#1b46b0", b: "#ffffff", style: "plain" },
  COV: { a: "#6ec0ee", b: "#12285c", style: "plain" },
  CRY: { a: "#1f4fa8", b: "#d21f3c", style: "stripes" },
  EVE: { a: "#1f48b8", b: "#ffffff", style: "plain" },
  FUL: { a: "#f4f4f1", b: "#15110f", style: "plain" },
  HUL: { a: "#f2a124", b: "#15110f", style: "stripes" },
  IPS: { a: "#3f6bb8", b: "#ffffff", style: "plain" },
  LEE: { a: "#f6f6f2", b: "#f1c40f", style: "plain" },
  LIV: { a: "#d3182f", b: "#f2d77a", style: "plain" },
  MCI: { a: "#7fb8e6", b: "#ffffff", style: "plain" },
  MUN: { a: "#d8271c", b: "#15110f", style: "sleeves" },
  NEW: { a: "#f2f2ee", b: "#15110f", style: "stripes" },
  NFO: { a: "#d8192b", b: "#ffffff", style: "plain" },
  SUN: { a: "#e0202b", b: "#ffffff", style: "stripes" },
  TOT: { a: "#f4f4f1", b: "#13264f", style: "plain" },
  WHU: { a: "#7a2a43", b: "#8cc8f0", style: "sleeves" },
  WOL: { a: "#f0a81a", b: "#15110f", style: "plain" },
};

const FALLBACK: Kit = { a: "#8a9a93", b: "#dfe7e2", style: "plain" };
export const GOALKEEPER_KIT: Kit = { a: "#e9c53f", b: "#1d2a22", style: "plain" };

export function kitFor(clubShortName: string | undefined): Kit {
  return (clubShortName && KITS[clubShortName]) || FALLBACK;
}

/** Readable text colour on top of a kit colour. */
export function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#14201a" : "#ffffff";
}
