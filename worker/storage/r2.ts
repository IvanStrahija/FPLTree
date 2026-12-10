/** Thin R2 helpers. */

export interface ListedObject {
  key: string;
  /** customMetadata.gw as a number, if present (only when listed `withMeta`). */
  gw: number | undefined;
}

/** List every object under `prefix` (follows the cursor; 1000 keys per call). */
export async function listAll(bucket: R2Bucket, prefix: string, withMeta = true): Promise<ListedObject[]> {
  const out: ListedObject[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, ...(withMeta ? { include: ["customMetadata" as const] } : {}) });
    for (const o of page.objects) {
      const gw = Number(o.customMetadata?.gw);
      out.push({ key: o.key, gw: Number.isFinite(gw) && o.customMetadata?.gw !== undefined ? gw : undefined });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return out;
}

/**
 * Store a raw FPL response verbatim. `meta.gw` (the latest archived GW) is kept so staleness can be
 * judged from a list. Bytes in, bytes out: nothing here parses the body.
 */
export async function putRaw(bucket: R2Bucket, key: string, body: ArrayBuffer, meta: Record<string, string> = {}) {
  await bucket.put(key, body, { httpMetadata: { contentType: "application/json" }, customMetadata: meta });
}

/** Parse a stored object. ONLY for small documents (history); never bootstrap, live or element-summary. */
export async function getSmallJson<T = unknown>(bucket: R2Bucket, key: string): Promise<T | null> {
  const obj = await bucket.get(key);
  return obj ? ((await obj.json()) as T) : null;
}
