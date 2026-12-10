import type { ChipName, Money, ReplayPolicy, SkipReason } from "../../engine/types";

export const MINUS = "\u2212";

export function fmtNum(n: number): string {
  return n < 0 ? `${MINUS}${Math.abs(n)}` : String(n);
}

export function fmtDelta(n: number): string {
  if (n > 0) return `+${n}`;
  if (n < 0) return `${MINUS}${Math.abs(n)}`;
  return "0";
}

export type Tone = "up" | "down" | "flat";
export const toneOf = (n: number): Tone => (n > 0 ? "up" : n < 0 ? "down" : "flat");
export const toneGlyph = (t: Tone): string => (t === "up" ? "\u25B2" : t === "down" ? "\u25BC" : "\u25CF");

export const fmtMoney = (m: Money): string => `\u00A3${(m / 10).toFixed(1)}m`;

export const CHIP_LABEL: Record<ChipName, string> = {
  wildcard: "Wildcard",
  freehit: "Free Hit",
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
};
export const CHIP_SHORT: Record<ChipName, string> = { wildcard: "WC", freehit: "FH", bboost: "BB", "3xc": "TC" };

export const POLICY_LABEL: Record<ReplayPolicy, string> = { "follow-slot": "Follow-the-slot", freeze: "Freeze" };
export const POLICY_SHORT: Record<ReplayPolicy, string> = { "follow-slot": "Follow", freeze: "Freeze" };

export const SKIP_TEXT: Record<SkipReason, string> = {
  budget: "Not enough money on this route",
  "club-limit": "Would break the 3-per-club limit",
  "not-owned": "The player to sell isn't in this squad",
  "already-owned": "Already owned on this route",
  frozen: "Frozen: no transfers after the reverted decision",
};
