// Browser-side data loader (Free-plan mode: the Worker only moves bytes, the browser builds the
// Snapshot). Pure fetch code: no React, no DOM types beyond fetch. Intended use, in a Web Worker:
//
//   const bundle = await fetchBundle(1000001);   // ONE request: GET /api/managers/:id/bundle
//   const snapshot = buildSnapshot(bundle);      // src/snapshot
//   const tree = buildTree(snapshot, ...);       // src/engine
//
// fetchManifest + loadRawBundle (one request per raw object, about 85 per tree) still work, but the
// UI no longer uses them: the 100k requests/day Free-plan budget would only cover a few hundred loads.

import type { RawFplBundle } from "../snapshot";
import type { Manifest } from "./types";

export type { Manifest } from "./types";

/** The subset of `fetch` we use, so tests can pass a fake. Paths are same-origin URLs from the manifest. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const defaultFetch: FetchLike = (input, init) => fetch(input, init);

/** Concurrent downloads. Browsers allow about 6 connections per host. */
export const DEFAULT_CONCURRENCY = 6;

/** Failed manifest request. `status` is the HTTP status; `body` is the parsed error/status JSON if any. */
export class ManifestError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
    message: string,
  ) {
    super(message);
    this.name = "ManifestError";
  }
}

/**
 * GET /api/managers/:id/manifest. Throws ManifestError for 404 (unknown team), 409 (not ready yet:
 * `body` is the status JSON with progress) and anything else non-2xx.
 */
export async function fetchManifest(id: number, fetchImpl: FetchLike = defaultFetch): Promise<Manifest> {
  const res = await fetchImpl(`/api/managers/${id}/manifest`);
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // not JSON; keep null
  }
  if (!res.ok) {
    const msg = (body as { error?: unknown } | null)?.error;
    throw new ManifestError(res.status, body, typeof msg === "string" ? msg : `Manifest request failed (${res.status})`);
  }
  return body as Manifest;
}

/** Failed bundle request. Carries what the UI needs to pick a friendly message. */
export class BundleError extends Error {
  constructor(
    readonly status: number,
    /** Parsed JSON error/status body, if there was one. */
    readonly body: unknown,
    message: string,
    /** Retry-After in ms, if the server sent one. */
    readonly retryAfterMs?: number,
    /** The answer was an HTML page (a Cloudflare error such as 1027, not our API). */
    readonly html = false,
  ) {
    super(message);
    this.name = "BundleError";
  }
}

/** Retry-After as milliseconds: delta-seconds or an HTTP date. Undefined if absent or unusable. */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const v = value.trim();
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const at = Date.parse(v);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

/** Read an error response without assuming it is JSON (Cloudflare answers quota errors with HTML). */
export async function readFailure(res: Response): Promise<{ body: unknown; html: boolean; message: string | undefined }> {
  const text = await res.text().catch(() => "");
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON
  }
  const html = body === null && (/html/i.test(res.headers.get("content-type") ?? "") || /^\s*</.test(text));
  const msg = (body as { error?: unknown } | null)?.error;
  return { body, html, message: typeof msg === "string" ? msg : undefined };
}

/**
 * GET /api/managers/:id/bundle: the whole RawFplBundle in one response (the Worker concatenates the
 * raw objects without parsing them). Throws BundleError for 404 (unknown team), 409 (not ready), 429,
 * 503 and anything else non-2xx. The body can be 10-25 MB, so call it from a Web Worker.
 */
export async function fetchBundle(id: number, fetchImpl: FetchLike = defaultFetch): Promise<RawFplBundle> {
  const res = await fetchImpl(`/api/managers/${id}/bundle`);
  if (!res.ok) {
    const f = await readFailure(res);
    throw new BundleError(
      res.status,
      f.body,
      f.message ?? `Bundle request failed (${res.status})`,
      parseRetryAfter(res.headers.get("retry-after")),
      f.html,
    );
  }
  return (await res.json()) as RawFplBundle;
}

async function getJson(path: string, fetchImpl: FetchLike): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetchImpl(path);
      if (res.ok) return await res.json();
      lastError = new Error(`GET ${path} failed (${res.status})`);
      if (res.status < 500) break; // 4xx: retrying won't help
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`GET ${path} failed`);
}

/** Run `fn` over `items` with at most `limit` in flight; rejects on the first failure. */
async function pool<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failed = false;
  const run = async () => {
    while (!failed && next < items.length) {
      const item = items[next++] as T;
      try {
        await fn(item);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
}

/**
 * Download every object in the manifest (about 6 at a time) and assemble the RawFplBundle that
 * buildSnapshot() takes. 5xx and network errors are retried twice; any other failure rejects.
 */
export async function loadRawBundle(
  manifest: Manifest,
  fetchImpl: FetchLike = defaultFetch,
  concurrency = DEFAULT_CONCURRENCY,
): Promise<RawFplBundle> {
  const o = manifest.objects;
  const bundle: RawFplBundle = {
    bootstrap: null,
    entry: null,
    history: null,
    transfers: null,
    picks: {},
    live: {},
    elementSummaries: {},
  };

  type Job = { path: string; store: (v: unknown) => void };
  const jobs: Job[] = [
    // Biggest first so the long downloads start early.
    { path: o.bootstrap, store: (v) => (bundle.bootstrap = v) },
    ...Object.entries(o.live).map(([gw, path]): Job => ({ path, store: (v) => (bundle.live[Number(gw)] = v) })),
    { path: o.entry, store: (v) => (bundle.entry = v) },
    { path: o.history, store: (v) => (bundle.history = v) },
    { path: o.transfers, store: (v) => (bundle.transfers = v) },
    ...Object.entries(o.picks).map(([gw, path]): Job => ({ path, store: (v) => (bundle.picks[Number(gw)] = v) })),
    ...Object.entries(o.elementSummaries).map(
      ([pid, path]): Job => ({ path, store: (v) => (bundle.elementSummaries[Number(pid)] = v) }),
    ),
  ];

  await pool(jobs, concurrency, async (job) => job.store(await getJson(job.path, fetchImpl)));
  return bundle;
}
