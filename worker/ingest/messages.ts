/** Queue message bodies (queue `fpltree-ingest`). Keep them tiny and JSON-safe. */
export type IngestMessage =
  /**
   * Detect newly final GWs, refresh bootstrap-static, archive final GWs' live data (a few per
   * invocation), then fan a refresh out to every known Manager. Idempotent. `resume` = a
   * continuation of the same pass: skip detection and the bootstrap refresh.
   */
  | { t: "archive"; resume?: boolean }
  /**
   * Backfill or refresh one Manager: fetch whatever is missing, a chunk at a time, re-enqueueing
   * itself until nothing is missing. `waits` counts retries spent waiting for the first GW archive.
   */
  | { t: "sync"; id: number; waits?: number };

export function isIngestMessage(body: unknown): body is IngestMessage {
  if (!body || typeof body !== "object") return false;
  const b = body as { t?: unknown; id?: unknown };
  return b.t === "archive" || (b.t === "sync" && Number.isInteger(b.id));
}
