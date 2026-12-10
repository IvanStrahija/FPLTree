import { MAX_FPL_BODY_BYTES } from "../config";
import { fplFetch } from "./client";

/** FPL says the resource doesn't exist (bad team id, future GW, ...). Retrying won't help. */
export class FplNotFoundError extends Error {
  constructor(readonly path: string) {
    super(`FPL returned 404 for ${path}`);
  }
}

/** FPL is down, updating, throttling or sent something unexpected. Worth retrying later. */
export class FplTransientError extends Error {}

/** A JSON document starts with { or [ (after whitespace). FPL serves an HTML page during its nightly update. */
export function looksLikeJson(buf: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buf, 0, Math.min(buf.byteLength, 64));
  for (const b of bytes) {
    // whitespace, or the three bytes of a UTF-8 BOM
    if (b === 0x20 || b === 0x0a || b === 0x0d || b === 0x09 || b === 0xef || b === 0xbb || b === 0xbf) continue;
    return b === 0x7b || b === 0x5b;
  }
  return false;
}

async function fplOk(path: string): Promise<Response> {
  let res: Response;
  try {
    res = await fplFetch(path);
  } catch (err) {
    if (err instanceof Error && err.name === "DisallowedFplPathError") throw err;
    throw new FplTransientError(`FPL request failed for ${path}: ${String(err)}`);
  }
  if (res.status === 404) {
    await res.body?.cancel();
    throw new FplNotFoundError(path);
  }
  if (!res.ok) {
    // Includes 3xx: redirects are not followed (client.ts), so one is just an unexpected answer.
    await res.body?.cancel();
    throw new FplTransientError(`FPL returned ${res.status} for ${path}`);
  }
  return res;
}

/**
 * GET an allowlisted FPL path as raw bytes, for storing in R2 verbatim. The body is NOT decoded or
 * parsed (no JSON.parse, no string conversion): it only moves bytes. We buffer it as an ArrayBuffer
 * rather than piping `res.body` into R2 because R2 needs a known length for a stream and FPL's
 * response has none after Workers decompresses it (README "Free plan"). Peak memory is one copy of
 * the body (about 2 MB for bootstrap-static), far under the 128 MB limit.
 */
export async function fplBytes(path: string, maxBytes = MAX_FPL_BODY_BYTES): Promise<ArrayBuffer> {
  const res = await fplOk(path);
  // Oversize is a transient error (FPL misbehaving), not a reason to store or buffer more.
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new FplTransientError(`FPL body too large for ${path}: ${declared} bytes`);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new FplTransientError(`FPL body too large for ${path}: ${buf.byteLength} bytes`);
  if (!looksLikeJson(buf)) throw new FplTransientError(`FPL sent non-JSON for ${path}`);
  return buf;
}

/**
 * Like fplBytes, plus the parsed value. ONLY for small documents (about 10 KB or less): entry,
 * history, transfers, picks, event-status, fixtures?event=N. Never use it for bootstrap-static, live
 * or element-summary: parsing those would blow the Free plan's 10 ms CPU limit.
 */
export async function fplSmallJson(path: string): Promise<{ bytes: ArrayBuffer; value: unknown }> {
  const bytes = await fplBytes(path);
  return { bytes, value: JSON.parse(new TextDecoder().decode(bytes)) };
}

/** Run `fn` over `items` with at most `limit` in flight. Rejects on the first failure. */
export async function mapPool<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i] as T);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
