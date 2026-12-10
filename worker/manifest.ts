// The manifest tells the browser which raw objects to download (GET /api/raw/<key>). Pure: built
// from D1 facts plus R2 key listings, never from parsing big JSON.

import type { Manifest } from "../src/client/types";
import {
  bootstrapKey,
  elementSummaryKey,
  entryKey,
  liveKey,
  numberFromKey,
  picksKey,
} from "./storage/keys";

export const RAW_PREFIX = "/api/raw/";

export const rawPath = (key: string) => `${RAW_PREFIX}${key}`;

export interface ManifestInput {
  season: string;
  id: number;
  lastGw: number;
  /** R2 keys under entry/{id}/picks/ (any order). */
  pickKeys: readonly string[];
  /** R2 keys under live/ (any order). */
  liveKeys: readonly string[];
  /** managers.player_ids: playersNeeded() accumulated by sync. */
  playerIds: readonly number[];
}

export type ManifestResult = { ok: true; manifest: Manifest } | { ok: false; missing: string[] };

/** Picks and live are only offered up to `lastGw`. A played GW without live data makes the bundle incomplete. */
export function buildManifest(i: ManifestInput): ManifestResult {
  const gwsOf = (keys: readonly string[]) =>
    new Set(keys.map(numberFromKey).filter((g): g is number => g !== null && g >= 1 && g <= i.lastGw));
  const pickGws = [...gwsOf(i.pickKeys)].sort((a, b) => a - b);
  const liveGws = gwsOf(i.liveKeys);

  const missing = pickGws.filter((g) => !liveGws.has(g)).map((g) => `live ${g}`);
  if (pickGws.length === 0) missing.push("picks");
  if (missing.length > 0) return { ok: false, missing };

  const picks: Record<number, string> = {};
  const live: Record<number, string> = {};
  for (const g of pickGws) {
    picks[g] = rawPath(picksKey(i.season, i.id, g));
    live[g] = rawPath(liveKey(i.season, g));
  }
  const elementSummaries: Record<number, string> = {};
  for (const p of i.playerIds) elementSummaries[p] = rawPath(elementSummaryKey(i.season, p));

  return {
    ok: true,
    manifest: {
      status: "ready",
      season: i.season,
      lastGw: i.lastGw,
      objects: {
        bootstrap: rawPath(bootstrapKey(i.season)),
        entry: rawPath(entryKey(i.season, i.id, "entry")),
        history: rawPath(entryKey(i.season, i.id, "history")),
        transfers: rawPath(entryKey(i.season, i.id, "transfers")),
        picks,
        live,
        elementSummaries,
      },
    },
  };
}

/** Cache-Control per object kind: finished-GW objects never change; the rest may be refreshed on a sync. */
export function cacheControlFor(kind: "bootstrap" | "live" | "entry" | "picks" | "element-summary"): string {
  return kind === "live" || kind === "picks" ? "public, max-age=31536000, immutable" : "public, max-age=300";
}

/** Shared (not per-Manager) objects: worth keeping in the Workers Cache so repeat visitors skip R2. */
export function isSharedKind(kind: string): boolean {
  return kind === "bootstrap" || kind === "live" || kind === "element-summary";
}
