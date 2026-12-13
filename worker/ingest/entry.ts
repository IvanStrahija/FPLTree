// entry/{id}/ is stored WHITELISTED (security review L1). The raw document also carries region,
// join time, favourite team and the Manager's leagues (private mini-league names), and R2 objects are
// republished by GET /api/raw/*. buildSnapshot (src/snapshot/build.ts) reads only these fields.
// The Manager's real first/last name is NOT stored either (owner decision 2026-12-13): the app only
// ever shows the FPL team name.

import { FplTransientError } from "../fpl/get";

export interface StoredEntry {
  id: number;
  name?: string;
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
  if (typeof e.name === "string") out.name = e.name;
  if (typeof e.started_event === "number") out.started_event = e.started_event;
  return out;
}

/** The bytes to store in R2 for an entry document. */
export function entryBytes(entry: unknown): ArrayBuffer {
  return new TextEncoder().encode(JSON.stringify(pickEntry(entry))).buffer as ArrayBuffer;
}
