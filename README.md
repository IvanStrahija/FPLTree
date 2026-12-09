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
