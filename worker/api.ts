import { Hono } from "hono";
import { ERROR_RETRY_AFTER_MS, SEASON } from "./config";
import { getManager, registerManager, reopenErrored, type ManagerRow } from "./db";
import { sendIngest } from "./ingest/archive";
import { buildManifest, cacheControlFor, isSharedKind, RAW_PREFIX } from "./manifest";
import { classifyRawKey, livePrefix, picksPrefix } from "./storage/keys";
import { listAll } from "./storage/r2";
import { parseManagerId } from "./validate";

export const app = new Hono<{ Bindings: Env }>();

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

// Register a Manager (first visit) and start the backfill.
app.post("/api/managers/:id", async (c) => {
  const id = parseManagerId(c.req.param("id"));
  if (id === null) return c.json({ error: "Team ID must be a positive whole number." }, 400);

  const key = c.req.header("cf-connecting-ip") ?? "local";
  const { success } = await c.env.POST_LIMITER.limit({ key });
  if (!success) return c.json({ error: "Too many requests. Try again in a minute." }, 429);

  const now = Date.now();
  const isNew = await registerManager(c.env.DB, SEASON, id, now);
  const reopened = !isNew && (await reopenErrored(c.env.DB, SEASON, id, now, ERROR_RETRY_AFTER_MS));
  if (isNew || reopened) await sendIngest(c.env, { t: "sync", id });

  const m = await getManager(c.env.DB, SEASON, id);
  if (!m) return c.json({ error: "Could not register this team." }, 500);
  return c.json(statusBody(m), m.status === "ready" ? 200 : 202);
});

app.get("/api/managers/:id", async (c) => {
  const id = parseManagerId(c.req.param("id"));
  if (id === null) return c.json({ error: "Team ID must be a positive whole number." }, 400);
  const m = await getManager(c.env.DB, SEASON, id);
  if (!m) return c.json({ error: "Unknown team. POST /api/managers/:id first." }, 404);
  return c.json(statusBody(m));
});

// The Worker no longer builds Snapshots (Free plan: 10 ms CPU). The browser downloads the raw
// objects listed in the manifest and builds the Snapshot itself (src/client, src/snapshot).
app.get("/api/managers/:id/snapshot", (c) =>
  c.json({ error: "Gone. Use GET /api/managers/:id/manifest and build the Snapshot in the browser." }, 410),
);

app.get("/api/managers/:id/manifest", async (c) => {
  const id = parseManagerId(c.req.param("id"));
  if (id === null) return c.json({ error: "Team ID must be a positive whole number." }, 400);
  const m = await getManager(c.env.DB, SEASON, id);
  if (!m) return c.json({ error: "Unknown team. POST /api/managers/:id first." }, 404);
  if (m.status !== "ready") return c.json(statusBody(m), 409);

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

// Raw FPL objects, streamed from R2 to the browser without parsing.
app.get(`${RAW_PREFIX}*`, async (c) => {
  const rel = new URL(c.req.url).pathname.slice(RAW_PREFIX.length);
  const info = classifyRawKey(rel, SEASON);
  if (!info) return c.json({ error: "Not found." }, 404);

  const cache = isSharedKind(info.kind) ? (globalThis as { caches?: { default?: Cache } }).caches?.default : undefined;
  if (cache) {
    const hit = await cache.match(c.req.raw);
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
  if (cache) c.executionCtx.waitUntil(cache.put(c.req.raw, res.clone()));
  return res;
});
