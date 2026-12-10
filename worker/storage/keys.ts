/**
 * R2 object layout (bucket `fpltree-raw`). Every key starts with the season prefix, e.g. "2026-27/".
 * Raw FPL responses are stored verbatim; a refresh overwrites the object.
 *
 *   {season}/bootstrap/latest.json            bootstrap-static (customMetadata.fetchedAt = unix ms)
 *   {season}/live/{gw}.json                   event/{gw}/live, archived once data_checked (immutable)
 *   {season}/entry/{id}/entry.json            entry/{id}/
 *   {season}/entry/{id}/history.json          entry/{id}/history/
 *   {season}/entry/{id}/transfers.json        entry/{id}/transfers/
 *   {season}/entry/{id}/picks/{gw}.json       entry/{id}/event/{gw}/picks/ (immutable)
 *   {season}/element-summary/{pid}.json       element-summary/{pid}/ (shared by all Managers)
 *
 * The Worker never parses these (except the small entry/history/transfers/picks): the browser
 * downloads them via GET /api/raw/<key> and builds the Snapshot itself.
 *
 * entry/history/transfers/element-summary carry customMetadata.gw = the latest archived GW when they
 * were fetched; they are refetched once a newer GW has been archived since.
 */

export type EntryKind = "entry" | "history" | "transfers";

export const ENTRY_KINDS: readonly EntryKind[] = ["entry", "history", "transfers"];

export const bootstrapKey = (season: string) => `${season}/bootstrap/latest.json`;

export const livePrefix = (season: string) => `${season}/live/`;
export const liveKey = (season: string, gw: number) => `${livePrefix(season)}${gw}.json`;

export const entryPrefix = (season: string, id: number) => `${season}/entry/${id}/`;
export const entryKey = (season: string, id: number, kind: EntryKind) =>
  `${entryPrefix(season, id)}${kind}.json`;

export const picksPrefix = (season: string, id: number) => `${entryPrefix(season, id)}picks/`;
export const picksKey = (season: string, id: number, gw: number) =>
  `${picksPrefix(season, id)}${gw}.json`;

export const elementSummaryPrefix = (season: string) => `${season}/element-summary/`;
export const elementSummaryKey = (season: string, pid: number) =>
  `${elementSummaryPrefix(season)}${pid}.json`;

export type RawKind = "bootstrap" | "live" | "entry" | "picks" | "element-summary";

export interface RawKeyInfo {
  key: string;
  kind: RawKind;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const GW = "[1-9]\\d{0,2}"; // 1..999
const NUM = "[1-9]\\d{0,8}"; // player and team ids

/**
 * Strict allowlist for GET /api/raw/<key>: only keys of the layout above under `season`.
 * Anything else (other seasons, "..", encoded characters, extra segments, leading zeros) is null.
 */
export function classifyRawKey(key: string, season: string): RawKeyInfo | null {
  const s = escapeRe(season);
  const rules: [RawKind, RegExp][] = [
    ["bootstrap", new RegExp(`^${s}/bootstrap/latest\\.json$`)],
    ["live", new RegExp(`^${s}/live/${GW}\\.json$`)],
    ["entry", new RegExp(`^${s}/entry/${NUM}/(entry|history|transfers)\\.json$`)],
    ["picks", new RegExp(`^${s}/entry/${NUM}/picks/${GW}\\.json$`)],
    ["element-summary", new RegExp(`^${s}/element-summary/${NUM}\\.json$`)],
  ];
  for (const [kind, re] of rules) if (re.test(key)) return { key, kind };
  return null;
}

/** Last numeric path segment of a key: "x/picks/14.json" -> 14. Null if it isn't `{n}.json`. */
export function numberFromKey(key: string): number | null {
  const m = /\/(\d+)\.json$/.exec(key);
  return m ? Number(m[1]) : null;
}

/** "x/entry/5/history.json" -> "history" when it is one of the entry kinds. */
export function entryKindFromKey(key: string): EntryKind | null {
  const m = /\/(entry|history|transfers)\.json$/.exec(key);
  return m ? (m[1] as EntryKind) : null;
}
