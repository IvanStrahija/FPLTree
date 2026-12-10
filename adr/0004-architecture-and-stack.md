---
status: accepted
date: 2026-12-10
---

# 0004 — Architecture: one Cloudflare Worker (SPA + API + ingestion), with a pure simulation engine as its core

## Context

- **Hosting:** the site is public, hosted on **Cloudflare** (owner's decision, 2026-12-10) and tested
  locally. A visitor enters their FPL team ID and sees their own route tree. v1 covers a single Manager.
- **Server needs (ADR 0002):** an allowlisted FPL proxy (FPL sends no CORS), durable storage that
  outlives FPL's summer reset, and scheduled ingestion after each GW.
- **Simulation needs (ADR 0003):** a deterministic simulator that reconciles exactly with FPL, and
  hundreds of Routes per Manager that can be forked instantly.

Cloudflare limits that shape this design, from developers.cloudflare.com as of 2026-12:

| | Workers Free | Workers Paid |
|---|---|---|
| CPU per request / cron | 10 ms | 30 s default, up to 5 min |
| Subrequests per invocation (`fetch` + D1/R2/KV calls) | 50 | 10,000 |
| Cron Triggers per account | 5 | 1,000 |
| D1 database size | 500 MB | 10 GB |

Both plans allow 6 simultaneous outgoing connections and 128 MB of memory. D1 caps a row or value at
2 MB and a query at 100 bound parameters, and `db.batch()` counts as a single query.

## Decision

### Free-plan mode: the Worker moves bytes and never parses big JSON (2026-12-10, supersedes the "Paid" requirement below)

The owner wants to run on the **Workers Free plan**. The binding limit there is 10 ms of CPU per
invocation. I/O wait doesn't count, but `JSON.parse` of the 1.8 MB `bootstrap-static` or a 465 KB
`live` response does. Therefore:

- **Ingestion streams large FPL responses into R2 without parsing them.** That covers
  `bootstrap-static`, `event/{gw}/live` and `element-summary`.
  - Only small responses are parsed: entry, history, transfers, picks and `event-status`.
  - GW finalisation is detected from `event-status/`, not from bootstrap.
- **Ingestion runs in small batches.** Each queue message makes about 8 FPL fetches, then re-enqueues
  the rest.
- **The browser builds the Snapshot.**
  - `GET /api/managers/:id/manifest` lists the raw objects.
  - `GET /api/raw/<key>` streams each one from R2 with cache headers. `live` and `picks` are cached
    as immutable; shared objects are edge-cached.
  - The SPA assembles a `RawFplBundle`, then runs `buildSnapshot` and `buildTree` in a Web Worker.
- **Cost:** a first visit downloads more (several MB raw, roughly 1 MB compressed). Worker CPU stays
  around 1 ms per request whatever the plan. This is also the cheaper design on Paid, so we keep it
  either way.

**Measured on the deployed Free-plan Worker (2026-12-10, `wrangler tail`):**

| Invocation | CPU |
|---|---|
| API and `/api/raw` requests | 0–4 ms |
| Queue chunks of 8 FPL fetches | up to 19 ms |
| Queue chunks of 4 uncompressed fetches | max 8 ms |

- 19 ms is over the 10 ms limit. Cloudflare tolerated it, but we don't rely on that.
- So we reduced `FETCH_BUDGET` to 4 and fetch with `Accept-Encoding: identity`, which brought the
  queue chunks down to 8 ms.
- A new Manager's full backfill (about 70 objects) takes 1.5–4 minutes, dominated by queue delivery
  gaps. The loading screen shows rotating FPL quips rather than a misleading count.
- One page load makes about 70 `/api/raw` requests, so the 100k requests a day on Free allows about
  1,400 first-time loads a day. Repeat loads mostly hit the browser and edge cache.
- **Single-response bundle measured and parked (2026-12-10).** `GET /api/managers/:id/bundle`
  streams all of a Manager's raw objects as one JSON response, and is about 475 KB gzipped.
  - On the deployed Worker it cost **21–22 ms CPU**, against 0–1 ms for a single `/api/raw`
    object of any size. Stitching about 70 R2 streams in JS is CPU-bound.
  - So the UI keeps the manifest + `/api/raw` path. The bundle stays deployed and tested, opt-in via
    `EngineRequest.useBundle`.
  - Re-enable it once the shared objects (bootstrap, live, element-summary) are compacted at
    ingestion time (backlog).
- **Abuse caps (security review, 2026-12-10).**
  - At most 100 new Managers a day and 1,000 in total; known Managers are free.
  - GW fan-out only covers Managers seen in the last 30 days.
  - POST is same-origin only (`Sec-Fetch-Site`/`Origin`). Limits: POST 10/min, manifest and bundle
    30/min, keyed per IPv4 address or IPv6 /64.
  - The client polls for at most 3 minutes and pauses in hidden tabs.
  - Strict CSP and security headers on assets (`public/_headers`) and on `/api/*` (Hono middleware).

### Runtime: one Worker (originally planned on Workers Paid, see above)

- A single Cloudflare Worker serves three roles:
  1. **Static assets:** the SPA build, served through Workers Static Assets.
  2. **API:** `/api/*` routes written with **Hono**, including the allowlisted FPL proxy and
     Manager endpoints.
  3. **Ingestion:** a `scheduled()` handler (Cron Trigger) plus **Queues**/**Workflows** for fan-out.
- **Why Paid:** a new Manager's backfill (about 40 FPL calls plus storage writes) and parsing
  `bootstrap-static` (1.8 MB of JSON) don't fit the Free plan's 50 subrequests and 10 ms CPU.

### Frontend: Vite + React + TypeScript SPA

- No SSR is needed. The page is personal data behind a team-ID lookup, so SEO only matters for the
  landing page, which can be static HTML.
- The route-tree visualisation is custom SVG built on D3 scales and shapes, rendered by React:
  - GW on the x-axis, in a subway/git-graph layout;
  - the Actual Route as the trunk;
  - branches peel off at their Decision Points and merge back at Convergence.
- A cumulative-points / Route Delta chart sits alongside it. The Comparison Window control drives
  both views.
- Visual design and interaction are owned by the design lane.

### Engine: `src/engine/`, pure TypeScript with no I/O

- Interface: `simulate(snapshot, decisionSet, replayPolicy) → Route`.
- It runs **in the browser in a Web Worker**. The server ships the Manager's Snapshot (a few hundred
  KB, compressed) once, and every Route is computed client-side. Forking is therefore instant and
  costs no Worker CPU.
- It is unit-tested with Vitest against real Snapshot fixtures. The reconciliation invariant
  (ADR 0003 §7) is the main test.

### Storage: D1 for structured data, R2 for raw API archives

> **v1 simplification (2026-12-10).** The engine consumes a `Snapshot`, built by the pure mapper
> `src/snapshot` from raw FPL JSON. So for v1:
> - **R2** holds the raw responses plus a cached built Snapshot per Manager.
> - **D1** holds only the index and status tables: archived GWs, known Managers, refresh state and
>   raw-object bookkeeping.
>
> The normalised tables below are deferred until a cross-Manager query needs them.
>
> Resources created on 2026-12-10:
> - D1 `fpltree` (id `4a2d36df-ffbf-43a1-8b17-6188537ba1c3`; an ID, not a credential);
> - R2 bucket `fpltree-raw`.

- **D1 (SQLite) through Drizzle ORM**, holding normalised, query-shaped data:
  - `season`
  - `gameweek` (status, `data_checked`, averages)
  - `player` (per season, with `code`)
  - `player_gw` (points, minutes, played and auto-sub flags, price, xG/xA)
  - `manager`
  - `manager_gw` (history row, chip, hits, bank)
  - `manager_pick` (chosen and final Lineup, captaincy)
  - `transfer`

  Size estimate: about 700 players × 38 GWs is about 27k `player_gw` rows per season. Each Manager adds
  about 38 × 15 picks. 10 GB holds a very large user base.
- **R2** holds every raw FPL response verbatim, keyed by `season/endpoint/params.json`:
  - `bootstrap-static` (1.8 MB) is too close to D1's 2 MB value cap;
  - `event/{gw}/live` is about 465 KB per GW;
  - keeping raw JSON lets us re-normalise after schema drift at season start, without needing FPL
    again.
- **Cache API / KV:** short-lived (≤5 min) caching of live, non-final responses only. Final data is
  read from D1 and R2.

### Ingestion (ADR 0002 §6) on Cloudflare primitives

- **Cron Trigger** (e.g. every 30 minutes, more often around matchdays): read `bootstrap-static` and
  `event-status/`.
- **When a GW becomes final** (`data_checked`), a **Workflow** runs these steps, each durable and
  retryable:
  1. Archive the GW: raw data to R2 and normalised `player_gw` to D1.
  2. Enqueue one **Queue** message per known Manager. Each consumer fetches that Manager's `picks`
     and `history` for the GW, then upserts them.
- **New Manager (first visit):** the API enqueues a backfill job. The UI shows progress and builds the
  tree once the Snapshot is complete. Small cases can run inline.
- **FPL politeness:** stay at 6 or fewer concurrent connections (a platform limit anyway), throttle with
  Queue batch size and concurrency, and send a browser-like `User-Agent`.

### Local development

- `wrangler dev` runs Miniflare with local D1, R2, Queues and Workflows.
- Cron is tested with `--test-scheduled`.
- The FPL API is reached for real; fixtures are recorded into R2 locally for offline tests.

## Risks

- **~~FPL may block or challenge requests from Cloudflare egress IPs~~ — retired 2026-12-10.**
  - A deployed spike Worker (colo ZAG) fetched `bootstrap-static` (1.8 MB), `event/1/live`,
    `entry/{id}/history` and `entry/{id}/event/1/picks` for two entries. All returned **200 in
    25–51 ms**, with no challenge page.
  - The spike route was then removed, because a public route that fans out to FPL is an abuse vector.
  - If blocking ever starts, the fallback is to route FPL calls through a small fetcher hosted
    outside Cloudflare.
- **Vite plugin version:** we use `@cloudflare/vite-plugin` v1, together with `wrangler.jsonc` and
  `wrangler deploy`.
  - v2 (npm `latest` as of 2026-12, flagged prerelease) drops `wrangler.jsonc` in favour of
    `cloudflare.config.ts` and deploys with the `cf` CLI.
  - Revisit once v2 is stable.
- **Ingestion load after the GW38 / season-end rush** is about 2 × known Managers FPL calls. With 10k
  Managers that is 20k calls. Spread it over hours with Queue throttling.

## Considered options

- **Vercel + Postgres (Neon or Supabase):** replaced by the owner's Cloudflare decision.
- **Next.js on Cloudflare (OpenNext adapter):** works, but it's a heavier build and runtime for no
  gain, since there's no SSR need and the engine runs client-side.
- **React Router v7 / Remix framework mode on Workers:** a viable alternative if SSR is wanted later.
- **Everything in KV:** no relational queries, eventual consistency, and awkward for per-GW and
  per-Manager joins. D1 plus R2 fits better.
- **Simulation on the server:** costs Worker CPU on every fork and adds latency. Client-side is free
  and instant.
- **React Flow / generic graph-layout libraries:** they fight the fixed GW time axis. Custom D3 scales
  fit it.
