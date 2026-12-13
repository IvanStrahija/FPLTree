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
  if (gain > 0) return `+${gain} pts left on the table`;
  if (gain < 0) return `${gain} pts vs your real picks`.replace("-", "\u2212");
  return "Your real picks were already the best";
}

/** "Best 11: +23 pts left on the table", or null when no lens is on. */
export const lensSummary = (c: LensChoice, gain: number): string | null => (lensKey(c) ? `${lensName(c)}: ${lensGainText(gain)}` : null);
