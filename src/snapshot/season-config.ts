// Season-specific rule values the FPL API does not expose (adr/0003 §5). Not hard-coded in the engine.

import type { SeasonRules } from "../engine/types";

export interface SeasonOverrides {
  /** Points per transfer beyond the free ones. Not in bootstrap-static; verified 4 for 2026/27. */
  hitCost: number;
  /** One-off free-transfer top-ups announced mid-season, e.g. { gameweek: 16, setTo: 5 }. */
  freeTransferTopUps: SeasonRules["freeTransferTopUps"];
}

const DEFAULT: SeasonOverrides = { hitCost: 4, freeTransferTopUps: [] };

const BY_SEASON: Record<string, Partial<SeasonOverrides>> = {
  "2026/27": {},
};

export function seasonOverrides(season: string): SeasonOverrides {
  return { ...DEFAULT, ...BY_SEASON[season] };
}
