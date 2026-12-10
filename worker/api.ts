import { Hono, type Context } from "hono";
import {
  DAILY_NEW_MANAGERS,
  ERROR_RETRY_AFTER_MS,
  MAX_TOTAL_MANAGERS,
  SEASON,
  SEEN_TOUCH_INTERVAL_MS,
  STALE_SYNC_AFTER_MS,
} from "./config";
import {
  getManager,
  markEnqueueFailed,
  refundNewManagerSlot,
  registerManager,
  reopenErrored,
  requeueStale,
  takeNewManagerSlot,
  touchManager,
  type ManagerRow,
} from "./db";
import { bundleEtag, bundleSegments, etagMatches, streamBundle } from "./bundle";
import { isBrowserSameOrigin, rateLimitKey, secondsUntilNextUtcDay } from "./guards";
import { sendIngest } from "./ingest/archive";
import { buildManifest, cacheControlFor, isSharedKind, RAW_PREFIX } from "./manifest";
import { serveIndex } from "./share-meta";
import { ENTRY_KINDS, classifyRawKey, entryKey, entryPrefix, livePrefix, picksPrefix } from "./storage/keys";
import { listAll } from "./storage/r2";
import { parseManagerId } from "./validate";

export const app = new Hono<{ Bindings: Env }>();

type Ctx = Context<{ Bindings: Env }>;

// Defence in depth for every API response (security review M3). Static assets get theirs from
// public/_headers. Set after the handler so cached copies (Cache API) get them too; Responses coming
// out of the cache can have immutable headers, hence the clone fallback.
app.use("/api/*", async (c, next) => {
  await next();
  const set = (res: Response) => {
    res.headers.set("x-content-type-options", "nosniff");
    res.headers.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    res.headers.set("referrer-policy", "no-referrer");
    res.headers.set("cross-origin-resource-policy", "same-origin");
  };
  try {
    set(c.res);
  } catch {
    c.res = new Response(c.res.body, c.res);
    set(c.res);
  }
});

// The SPA shell (run_worker_first "/"): team links get their own preview tags. Pass-through otherwise.
app.get("/", (c) => serveIndex(c.req.raw, c.env));

app.get("/api/health", (c) => c.json({ ok: true }));

function statusBody(m: ManagerRow) {
  return {
    id: m.id,
    status: m.status,
    error: m.error,
    progress: { have: m.progress_have, need: m.progress_need },
    lastGwSynced: m.last_gw_synced,
    lastRefreshedAt: m.last_refreshed_at,
  };
}

const BAD_ID = { error: "Team ID must be a positive whole number." };
const UNKNOWN_TEAM = { error: "Unknown team. POST /api/managers/:id first." };
export const CAPACITY_ERROR = "FPLTree is at capacity for today, try again tomorrow";

/** `DAILY_NEW_MANAGERS` / `MAX_TOTAL_MANAGERS` can be overridden with `wrangler dev --var NAME:n` to test the caps. */
function limitsOf(env: Env) {
  const vars = env as unknown as Record<string, unknown>;
  const num = (name: string, fallback: number) => {
    const raw = vars[name];
    const n = typeof raw === "string" || typeof raw === "number" ? Number(raw) : Number.NaN;
    return Number.isInteger(n) && n >= 0 ? n : fallback;
  };
  return { perDay: num("DAILY_NEW_MANAGERS", DAILY_NEW_MANAGERS), total: num("MAX_TOTAL_MANAGERS", MAX_TOTAL_MANAGERS) };
}

/** Run `p` after the response is sent. Without an ExecutionContext (unit tests) it just runs on its own. */
function defer(c: Ctx, p: Promise<unknown>) {
  const safe = p.catch((err) => console.error("background task failed", String(err)));
  try {
    c.executionCtx.waitUntil(safe);
  } catch {
    // no ExecutionContext
  }
}

/** Mark the Manager as opened, at most once a day. */
function touchIfStale(c: Ctx, m: ManagerRow, now: number) {
  if (now - m.last_seen_at >= SEEN_TOUCH_INTERVAL_MS) defer(c, touchManager(c.env.DB, SEASON, m.id, now));
}

const clientKey = (c: Ctx) => rateLimitKey(c.req.header("cf-connecting-ip"));

const tooMany = (c: Ctx) => c.json({ error: "Too many requests. Try again in a minute." }, 429, { "retry-after": "60" });

const capacity = (c: Ctx, now: number) =>
  c.json({ error: CAPACITY_ERROR }, 503, { "retry-after": String(secondsUntilNextUtcDay(now)) });

// Register a Manager (first visit) and start the backfill.
app.post("/api/managers/:id", async (c) => {
  // Browser-only: a page on another site must not make its visitors register ids (M2).
  if (!isBrowserSameOrigin(c.req.raw)) return c.json({ error: "Cross-site requests are not allowed." }, 403);

  const id = parseManagerId(c.req.param("id"));
  if (id === null) return c.json(BAD_ID, 400);

  const { success } = await c.env.POST_LIMITER.limit({ key: clientKey(c) });
  if (!success) return tooMany(c);

  const now = Date.now();
  let m = await getManager(c.env.DB, SEASON, id);
  let start = false;
  if (!m) {
    // Unknown id: the only case that costs D1 writes, queue messages and FPL fetches, so it is the
    // only one that uses the daily budget and the total cap (H1). Known ids and GETs never do.
    const { perDay, total } = limitsOf(c.env);
    if (!(await takeNewManagerSlot(c.env.DB, SEASON, now, perDay, total))) return capacity(c, now);
    start = await registerManager(c.env.DB, SEASON, id, now, total);
    if (!start) {
      // A concurrent POST registered this id first (it starts the sync), or the table filled up.
      await refundNewManagerSlot(c.env.DB, now);
      m = await getManager(c.env.DB, SEASON, id);
      if (!m) return capacity(c, now);
    }
  } else {
    touchIfStale(c, m, now);
    // An old error, or a sync that lost its queue message (M1), is started again.
    start = (await reopenErrored(c.env.DB, SEASON, id, now, ERROR_RETRY_AFTER_MS)) || (await requeueStale(c.env.DB, SEASON, id, now, STALE_SYNC_AFTER_MS));
  }

  if (start) {
    try {
      await sendIngest(c.env, { t: "sync", id });
    } catch (err) {
      // Don't leave a `pending` row nobody will ever work on: make it retryable by the next POST.
      console.error("enqueue failed", id, String(err));
      await markEnqueueFailed(c.env.DB, SEASON, id, Date.now(), ERROR_RETRY_AFTER_MS);
      return c.json({ error: "Couldn't start collecting this team right now. Try again in a minute." }, 503, { "retry-after": "60" });
    }
  }

  m = await getManager(c.env.DB, SEASON, id);
  if (!m) return c.json({ error: "Could not register this team." }, 500);
  return c.json(statusBody(m), m.status === "ready" ? 200 : 202);
});

app.get("/api/managers/:id", async (c) => {
  const id = parseManagerId(c.req.param("id"));
  if (id === null) return c.json(BAD_ID, 400);
  const m = await getManager(c.env.DB, SEASON, id);
  if (!m) return c.json(UNKNOWN_TEAM, 404);
  return c.json(statusBody(m));
});

// The Worker no longer builds Snapshots (Free plan: 10 ms CPU). The browser downloads the raw
// objects (one GET /bundle, or the manifest + /api/raw/*) and builds the Snapshot itself (src/client, src/snapshot).
app.get("/api/managers/:id/snapshot", (c) =>
  c.json({ error: "Gone. Use GET /api/managers/:id/bundle and build the Snapshot in the browser." }, 410),
);

app.get("/api/managers/:id/manifest", async (c) => {
  const id = parseManagerId(c.req.param("id"));
  if (id === null) return c.json(BAD_ID, 400);
  if (!(await c.env.GET_LIMITER.limit({ key: clientKey(c) })).success) return tooMany(c);
  const m = await getManager(c.env.DB, SEASON, id);
  if (!m) return c.json(UNKNOWN_TEAM, 404);
  if (m.status !== "ready") return c.json(statusBody(m), 409);
  touchIfStale(c, m, Date.now());

  const [pickKeys, liveKeys] = await Promise.all([
    listAll(c.env.RAW, picksPrefix(SEASON, id), false),
    listAll(c.env.RAW, livePrefix(SEASON), false),
  ]);
  const result = buildManifest({
    season: SEASON,
    id,
    lastGw: m.last_gw_synced,
    pickKeys: pickKeys.map((o) => o.key),
    liveKeys: liveKeys.map((o) => o.key),
    playerIds: JSON.parse(m.player_ids) as number[], // small: ids of the players this Manager used
  });
  if (!result.ok) return c.json({ ...statusBody(m), error: `Data incomplete: missing ${result.missing.join(", ")}` }, 409);
  return c.json(result.manifest, 200, { "cache-control": "no-cache" });
});

// Everything the browser needs for one tree, in ONE response (H2: one Worker request per tree load
// instead of about 85). The R2 bodies are piped through without being parsed (worker/bundle.ts).
app.get("/api/managers/:id/bundle", async (c) => {
  const id = parseManagerId(c.req.param("id"));
  if (id === null) return c.json(BAD_ID, 400);
  if (!(await c.env.GET_LIMITER.limit({ key: clientKey(c) })).success) return tooMany(c);
  const m = await getManager(c.env.DB, SEASON, id);
  if (!m) return c.json(UNKNOWN_TEAM, 404);
  if (m.status !== "ready") return c.json(statusBody(m), 409);
  touchIfStale(c, m, Date.now());

  const etag = bundleEtag(SEASON, id, m.last_gw_synced);
  const headers = { "content-type": "application/json", "cache-control": "private, max-age=60", etag };
  if (etagMatches(c.req.header("if-none-match"), etag)) return new Response(null, { status: 304, headers });

  // One listing of the Manager's own prefix covers picks AND entry/history/transfers, so a missing
  // top-level object is caught here, before the 200 is committed (no extra R2 calls).
  const [own, liveKeys] = await Promise.all([
    listAll(c.env.RAW, entryPrefix(SEASON, id), false),
    listAll(c.env.RAW, livePrefix(SEASON), false),
  ]);
  const ownKeys = own.map((o) => o.key);
  const result = buildManifest({
    season: SEASON,
    id,
    lastGw: m.last_gw_synced,
    pickKeys: ownKeys.filter((k) => k.startsWith(picksPrefix(SEASON, id))),
    liveKeys: liveKeys.map((o) => o.key),
    playerIds: JSON.parse(m.player_ids) as number[],
  });
  if (!result.ok) return c.json({ ...statusBody(m), error: `Data incomplete: missing ${result.missing.join(", ")}` }, 409);
  const missing = ENTRY_KINDS.filter((kind) => !ownKeys.includes(entryKey(SEASON, id, kind)));
  if (missing.length > 0) return c.json({ ...statusBody(m), error: `Data incomplete: missing ${missing.join(", ")}` }, 409);

  const { body, done } = streamBundle(bundleSegments(result.manifest), async (key) => (await c.env.RAW.get(key))?.body ?? null);
  defer(c, done);
  return new Response(body, { headers });
});

// Raw FPL objects, streamed from R2 to the browser without parsing.
app.get(`${RAW_PREFIX}*`, async (c) => {
  const url = new URL(c.req.url);
  // No client uses a query string here; it would only give the cache a new key per value (L2).
  if (url.search !== "") return c.json({ error: "Query strings are not supported." }, 400);
  const info = classifyRawKey(url.pathname.slice(RAW_PREFIX.length), SEASON);
  if (!info) return c.json({ error: "Not found." }, 404);

  // Explicit key (path only, no query, none of the request's headers).
  const cacheKey = new Request(url.origin + url.pathname);
  const cache = isSharedKind(info.kind) ? (globalThis as { caches?: { default?: Cache } }).caches?.default : undefined;
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  // onlyIf: R2 evaluates If-None-Match / If-Modified-Since and returns no body when they match.
  const obj = await c.env.RAW.get(info.key, { onlyIf: c.req.raw.headers });
  if (!obj) return c.json({ error: "Not found." }, 404);
  const headers = new Headers({
    "content-type": "application/json",
    "cache-control": cacheControlFor(info.kind),
    etag: obj.httpEtag,
  });
  if (!("body" in obj)) return new Response(null, { status: 304, headers });

  const res = new Response(obj.body, { status: 200, headers });
  if (cache) defer(c, cache.put(cacheKey, res.clone()));
  return res;
});
