import type { LensChoice } from "./lens";
import { lensKey } from "./lens";

export const NO_LENS: LensChoice = { bestCaptain: false, best11: false };

/** `?lens=captain|xi|both` in the URL; anything else (or nothing) means off. */
export function parseLens(raw: string | null): LensChoice {
  if (raw === "captain") return { bestCaptain: true, best11: false };
  if (raw === "xi") return { bestCaptain: false, best11: true };
  if (raw === "both") return { bestCaptain: true, best11: true };
  return NO_LENS;
}

export const lensParam = (c: LensChoice): string | null => lensKey(c);

/** What is switched on, in words: "Best Captain", "Best 11", "Best Captain + Best 11". */
export function lensName(c: LensChoice): string {
  if (c.bestCaptain && c.best11) return "Best Captain + Best 11";
  return c.bestCaptain ? "Best Captain" : c.best11 ? "Best 11" : "";
}

/** The short line that says what the lens adds to your real season. */
export function lensGainText(gain: number): string {
  return gain < 0 ? `\u2212${Math.abs(gain)} points scored` : `+${gain} points scored`;
}

/** "Best 11: +23 points scored", or null when no lens is on. */
export const lensSummary = (c: LensChoice, gain: number): string | null => (lensKey(c) ? `${lensName(c)}: ${lensGainText(gain)}` : null);

/** "your best captain", "your best 11", "your best 11 and best captain": what you'd have picked every week. */
export function lensPhrase(c: LensChoice): string {
  if (c.bestCaptain && c.best11) return "your best 11 and best captain";
  return c.bestCaptain ? "your best captain" : c.best11 ? "your best 11" : "";
}

/** The two hindsight routes shown in the Branches list. Each is a lens on the trunk, compared with your REAL season. */
export const LENS_ROUTES = [
  { id: "captain", label: "If you'd picked your best captain", lens: { bestCaptain: true, best11: false } },
  { id: "xi", label: "If you'd picked your best 11", lens: { bestCaptain: false, best11: true } },
] as const;
