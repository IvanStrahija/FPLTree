// entry/{id}/ is stored WHITELISTED (security review L1). The raw document also carries region,
// join time, favourite team and the Manager's leagues (private mini-league names), and R2 objects are
// republished by GET /api/raw/*. buildSnapshot (src/snapshot/build.ts) reads only these fields.

import { FplTransientError } from "../fpl/get";

export interface StoredEntry {
  id: number;
  name?: string;
  player_first_name?: string;
  player_last_name?: string;
  started_event?: number;
}

/** Keep only the fields the Snapshot builder reads. `entry` is small (a few KB), so parsing it is fine. */
export function pickEntry(entry: unknown): StoredEntry {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw new FplTransientError("FPL sent an unexpected entry document");
  }
  const e = entry as Record<string, unknown>;
  if (typeof e.id !== "number") throw new FplTransientError("FPL entry document has no id");
  const out: StoredEntry = { id: e.id };
  for (const k of ["name", "player_first_name", "player_last_name"] as const) {
    if (typeof e[k] === "string") out[k] = e[k];
  }
  if (typeof e.started_event === "number") out.started_event = e.started_event;
  return out;
}

/** The bytes to store in R2 for an entry document. */
export function entryBytes(entry: unknown): ArrayBuffer {
  return new TextEncoder().encode(JSON.stringify(pickEntry(entry))).buffer as ArrayBuffer;
}
