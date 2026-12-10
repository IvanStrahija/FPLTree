# FPLTree

See your Fantasy Premier League season as a tree.

Enter your FPL team ID. Your GW1 squad is the root, and the trunk is what you actually did. Every
transfer and chip branches off into "what if I hadn't?". Each branch is simulated through every
finished gameweek, so you can see what you'd have scored on any route and which decisions won or lost
you points. Pick any gameweek range (e.g. GW5–GW9) to judge a single decision.

> Status: project skeleton in place: a Worker and SPA deployed to Cloudflare. Decisions
> and research live in [`adr/`](adr/README.md).

## Local development

```sh
npm install
npm run dev      # Worker + SPA locally (Vite HMR + Miniflare); Cloudflare bindings are emulated locally
npm test         # Vitest (engine unit tests)
npm run typecheck
npm run deploy   # build + wrangler deploy (needs wrangler login or CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID)
```

### Data layer (D1 + R2 + Queue + cron), locally

```sh
npx wrangler d1 migrations apply fpltree --local   # once, and after adding a migration
npm run dev -- --port 5180 --strictPort            # add --bypass-lock if another Vite dev server is running

# POST is browser-only: it needs Sec-Fetch-Site: same-origin|none or an Origin equal to the server's own.
curl -XPOST -H "Origin: http://localhost:5180" localhost:5180/api/managers/<team-id>   # 202 {status:"pending"}, backfill enqueued
curl localhost:5180/cdn-cgi/handler/scheduled      # run the cron: archives final GWs, fans refreshes out
curl localhost:5180/api/managers/<team-id>             # status + progress; "ready" when synced
curl localhost:5180/api/managers/<team-id>/bundle      # ONE response: the whole RawFplBundle (409 until ready)
curl localhost:5180/api/managers/<team-id>/manifest    # raw object paths (409 until ready); the UI no longer uses it
curl localhost:5180/api/raw/2026-27/live/3.json    # one raw object, streamed from R2

# end-to-end check once "ready": download the bundle, build the Snapshot, reconcile against FPL (must be [])
E2E_BASE=http://localhost:5180 E2E_MANAGER=<team-id> npx vitest run src/client/e2e
```

- Abuse caps (`worker/config.ts`): at most `DAILY_NEW_MANAGERS` (100) NEW team ids a day and
  `MAX_TOTAL_MANAGERS` (1000) in total; beyond that POST answers `503` + `Retry-After`. Known ids and
  GETs never use the budget. To see it locally, override with `--var`, for example
  `npx wrangler dev --port 8788 --var DAILY_NEW_MANAGERS:2` (after `npm run build`), then POST three new ids.
- Check the production-style headers (`public/_headers` and the `/api/*` middleware) against the built
  app, because the Vite dev server may not apply `_headers`: `npm run build && npx wrangler dev --port 8788`.
- Queue messages are consumed automatically by the dev server (Miniflare). The consumer works in
  chunks and re-enqueues itself, so a backfill takes a few seconds (messages are delayed ~5 s).
- Running a second dev server next to another one? Give it its own Vite cache:
  `VITE_CACHE_DIR=node_modules/.vite-e2e npm run dev -- --port 5180 --strictPort`.
- Use `localhost`, not `127.0.0.1`: the dev server binds IPv6.
- A new Manager waits for GWs to be archived. Locally nothing runs the cron on its own, so hit the
  `scheduled` URL above once (the first sync also enqueues an archive after ~20 s).
- Local state (D1 SQLite, R2 objects, queue) lives in `.wrangler/state/` (gitignored). Delete that
  folder to reset, then re-apply the migration. Browse it with `e` + enter in the dev terminal (Local Explorer).
- R2 key layout and ingestion rules: `worker/storage/keys.ts`, `worker/ingest/`.

### Free plan

The Worker runs on the Cloudflare Workers **Free** plan (10 ms CPU, 50 fetches per invocation). So it
never parses or builds large JSON. It moves bytes:

- FPL responses (bootstrap-static 1.8 MB, live 465 KB, element-summary) are copied into R2 as raw bytes
  and served back by `GET /api/raw/<key>`. Only tiny ones are parsed (entry, history, transfers,
  picks, event-status, fixtures?event=N).
- The browser makes ONE request, `GET /api/managers/:id/bundle` (`fetchBundle` in `src/client/loadBundle.ts`).
  The Worker concatenates the raw R2 objects into one JSON document in the `RawFplBundle` shape by piping
  their bytes (`worker/bundle.ts`), parsing nothing. The browser then builds the Snapshot and the tree
  itself, in a Web Worker (`src/snapshot`, `src/engine`). `/manifest` and `/api/raw/*` still work.
- A GW counts as final when `event-status/` shows every row `bonus_added` with `leagues: "Updated"` and
  `fixtures/?event=N` shows every fixture finished. Queue and cron invocations make at most `FETCH_BUDGET`
  (8) FPL fetches and re-enqueue the rest.
- Free also caps Worker requests at 100,000 per day. A team load is now a handful of Worker requests (POST,
  a few status polls, one bundle) instead of about 85, and the bundle has an ETag (`private, max-age=60`).
  Polling is bounded: it backs off to 15 s after the first minute, pauses in a hidden tab and gives up after
  about 3 minutes ("still collecting, check back"). Rate limits: `POST_LIMITER` 10/min for POST,
  `GET_LIMITER` 30/min for `/manifest` and `/bundle`, keyed by IPv4 or IPv6 /64.
- Remote deploys need the migrations applied first: `npx wrangler d1 migrations apply fpltree --remote`
  (0002 adds the daily budget table, `managers.last_seen_at` and `gameweeks.fanned_out_at`).

When you run locally, the FPL API is called from your own machine. Deployed, it's called from
Cloudflare's network, which FPL accepts (verified 2026-12-10).

## Stack

Cloudflare Workers (Vite + React SPA, Hono API, Cron/Queues/Workflows ingestion), D1 and R2, and a
pure TypeScript simulation engine that runs in the browser. See [ADR 0004](adr/0004-architecture-and-stack.md).

## Data

All game data comes from the public Fantasy Premier League API (fantasy.premierleague.com). This is an
unofficial, non-commercial fan project. It is not affiliated with or endorsed by the Premier League or
Fantasy Premier League.

## Contributing / security

- Never commit secrets. Copy `.dev.vars.example` to `.dev.vars` for local secrets; it is gitignored.
  See [ADR 0005](adr/0005-build-in-public-secrets-and-privacy.md).
- Test fixtures containing manager data must be anonymised.

## License

[Apache-2.0](LICENSE)
