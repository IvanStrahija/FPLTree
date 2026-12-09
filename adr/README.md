# FPL Season Visualizer: decision records & research

A retrospective FPL tool. Enter a Manager ID and see your season as a tree. The trunk is what you
actually did, starting from your GW1 Squad. Every transfer or chip creates a branch ("what if I
hadn't?"), and each branch is simulated to the latest finished gameweek. That shows what you would
have scored on any route and which decisions helped or hurt.

Vocabulary: [GLOSSARY.md](GLOSSARY.md). Use these terms in code, docs and UI.

## Decisions

| ADR | Title | Status |
|---|---|---|
| [0001](0001-product-scope-retrospective-route-tree.md) | Product scope: a retrospective route tree, not a planner | accepted |
| [0002](0002-data-sources-and-snapshots.md) | Data sources: official FPL API through a caching server, plus season Snapshots | accepted |
| [0003](0003-counterfactual-route-simulation.md) | Counterfactual route simulation rules (Follow-the-slot and Freeze, Comparison Window) | accepted |
| [0004](0004-architecture-and-stack.md) | Architecture: one Cloudflare Worker (Vite SPA + Hono API + Cron/Queues/Workflows ingestion), D1 + R2 storage, client-side simulation engine | accepted |
| [0005](0005-build-in-public-secrets-and-privacy.md) | Building in public: no secrets or personal data in the repo | accepted |

## Research (reference material, not decisions)

- [research/fpl-official-api.md](research/fpl-official-api.md): every official endpoint we use, with
  fields, units, caveats and verified behaviour (as of 2026/27 GW14).
- [research/alternative-sources-and-prior-art.md](research/alternative-sources-and-prior-art.md):
  archives (vaastav), libraries, xG sources, existing hindsight tools, CORS patterns, terms of use.

## Key facts to remember

- **The API is current-season only.** The summer reset wipes per-GW data. A cron job archives every
  finished GW and refreshes every known Manager (ADR 0002 §6).
- **Hosted publicly on Cloudflare** (Workers Paid, D1, R2). v1 covers one Manager per visit, looked
  up by FPL team ID (ADR 0004).
- **Before building features, check that FPL doesn't block Cloudflare Worker requests** (ADR 0004 risks).
- **No CORS.** Every FPL call goes through our server.
- **`picks` already include auto-subs.** Reverse `automatic_subs` to get the manager's chosen Lineup
  (ADR 0003).
- **`history.current[].points` is gross; `total_points` is net of hits.**
- **Player IDs are per season.** Use `code` to join players across seasons.
- **Each chip can be played twice since 2025/26**, once per half (split at GW20). Defensive
  contribution points also arrived in 2025/26. Read the rules from `game_config`, not hard-coded
  values.

## Conventions

- New ADR: `NNNN-kebab-title.md`, numbered after the highest existing number, with a `status`
  frontmatter (`proposed | accepted | deprecated | superseded by NNNN`).
- Write an ADR only for decisions that are hard to reverse, would surprise a reader, and came from a
  real trade-off. Put everything else in `research/` or the code.
