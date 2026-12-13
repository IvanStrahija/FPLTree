import type { Span } from "./window";

/** One line under the GW / Season switch: what the +/- numbers count. */
export const spanCaption = (span: Span, latestGw: number): string =>
  span === "gw" ? "Counts only the gameweek of each change." : `Counts from each change to GW${latestGw}.`;

/** The tail of a delta: "by GW14" (season) or "in GW7" (gw). */
export const spanTail = (span: Span, startGw: number, latestGw: number): string => (span === "gw" ? `in GW${startGw}` : `by GW${latestGw}`);

/** What a branch is compared with: "your season" or "your GW7". */
export const spanBaseName = (span: Span, startGw: number): string => (span === "gw" ? `your GW${startGw}` : "your season");
