// "Choose your Wildcard transfers": which of the Wildcard's net transfers you'd still have made (adr/0003 §4b).
// The choice lives in the URL as `&wc=<gw>:<incoming ids, comma separated>` (several Wildcards: join with ";").
// Absent = the default (the transfers you kept longest). `7:` = you'd have made none of them.

import type { GameweekId, PlayerId, Route, RouteKey } from "../../engine/types";

/** Picks by Wildcard gameweek: the sorted incoming-player ids of the chosen net transfers. */
export type WcPicks = Record<GameweekId, PlayerId[]>;

const sorted = (ids: readonly PlayerId[]): PlayerId[] => [...new Set(ids)].sort((a, b) => a - b);

/** `?wc=7:101,102;12:` → {7:[101,102], 12:[]}. Anything malformed is ignored. */
export function parseWc(raw: string | null): WcPicks {
  const out: WcPicks = {};
  for (const part of (raw ?? "").split(";")) {
    const m = /^(\d{1,2}):(\d+(?:,\d+)*)?$/.exec(part.trim());
    if (!m) continue;
    out[Number(m[1])] = sorted((m[2] ?? "").split(",").filter(Boolean).map(Number));
  }
  return out;
}

/** The inverse of parseWc; null when there is nothing to keep in the URL. */
export function serializeWc(picks: WcPicks): string | null {
  const parts = Object.keys(picks)
    .map(Number)
    .sort((a, b) => a - b)
    .map((gw) => `${gw}:${sorted(picks[gw]).join(",")}`);
  return parts.length > 0 ? parts.join(";") : null;
}

export const samePick = (a: readonly PlayerId[], b: readonly PlayerId[]): boolean => {
  const x = sorted(a), y = sorted(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/** The key of the default "No Wildcard" route with a pick applied. */
export const pickKey = (base: RouteKey, ids: readonly PlayerId[]): RouteKey => ({ ...base, wildcardPick: sorted(ids) });

/** The Wildcard GW when `r` is the default "No Wildcard" Follow-the-slot route (no hit variant, no freeze), else null. */
export function defaultWcGw(r: Route): GameweekId | null {
  const k = r.key;
  if (k.policy !== "follow-slot" || k.freezeFrom !== undefined || k.wildcardExtra || k.reverted.length !== 1) return null;
  const m = /^c:(\d+):wildcard$/.exec(k.reverted[0]);
  return m ? Number(m[1]) : null;
}

/** Set a pick; a pick equal to the default set is dropped (absent = default). */
export function withPick(picks: WcPicks, gw: GameweekId, ids: readonly PlayerId[], defaultIds: readonly PlayerId[]): WcPicks {
  const next = { ...picks };
  if (samePick(ids, defaultIds)) delete next[gw];
  else next[gw] = sorted(ids);
  return next;
}
