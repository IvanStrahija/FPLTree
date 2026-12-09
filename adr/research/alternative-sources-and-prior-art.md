# Research: alternative data sources, libraries, prior art

Researched 2026-12-10. Complements `fpl-official-api.md`.

## Key finding

The official API wipes per-GW data every summer. Community archives keep **player** per-GW data for past
seasons. **Nobody archives an arbitrary manager's picks and transfers.** So:

- player data for past seasons can be recovered from archives;
- a manager's route can't be recovered for a past season unless we stored it before the reset.

See ADR 0002.

## Community datasets

| Source | What | Seasons / cadence | License | Use |
|---|---|---|---|---|
| [vaastav/Fantasy-Premier-League](https://github.com/vaastav/Fantasy-Premier-League) | `data/<season>/gws/merged_gw.csv` (one row per player per GW: `total_points`, `minutes`, `value`, `expected_goals`, `expected_assists`, `xP`, `bps`, `GW`, ...), `players_raw.csv`, `players/<name>/history.csv`, `cleaned_merged_seasons.csv`, `master_team_list.csv` | 2016-17 to 2026-27. 2025-26 is verified complete (about 29.7k rows). Weekly updates stopped after 2024-25; it now updates **3 times a season** (start, end of January window, end), so the current season is partial | Code is MIT. Data is "property of fantasy.premierleague.com and understat.com". Attribution requested | **Fallback/archive** for past-season player GW data. Pin to a commit SHA. `xP` may contain lookahead, so don't treat it as a pre-GW forecast. 2019-20 has a COVID GW gap |
| [olbauday/FPL-Core-Insights](https://github.com/olbauday/FPL-Core-Insights) (formerly FPL-Elo-Insights) | FPL API data, Opta-like match stats and ClubElo ratings | Includes 2026-27, updated twice daily | No license file found; third-party data terms | Reference only until licensing is clear |
| Kaggle (meraxes10 2025-26, calvinrostanto 2026-27, ...) | CSV dumps | Varies | Unverified | Not planned |

## Libraries and specs

| Package | Status | Notes |
|---|---|---|
| `fpl` (PyPI, amosbastian) | Stale: last release 0.6.35 in Aug 2023 | Python, async. Not needed |
| `fpl-api` (npm, jeppe-smith) | MIT, TypeScript types, browser and Node; publish date unverified | Its types could be a starting point. We will likely own thin typed fetchers instead |
| [mcclowes/fpl-oas](https://github.com/mcclowes/fpl-oas) | Unofficial OpenAPI, v2025.1.0, commits through about Aug 2026 | Possible source for generating types; check against live responses |
| [curphey/fpl](https://github.com/curphey/fpl) | Next.js "FPL Insights" with `/api/fpl/*` proxy routes and a 5-minute cache | Reference proxy implementation |
| [withqwerty/football-docs](https://github.com/withqwerty/football-docs/blob/main/docs/fantasy-premier-league/api-access.md) | Curated endpoint docs, crawled 2026-12-09 | Best current written reference |

## Third-party stats (xG and context)

| Source | Status (Dec 2026) | Verdict |
|---|---|---|
| FPL's own `expected_goals` / `expected_assists` / `expected_goals_conceded` (in `live`, `element-summary` and vaastav) | Available per player per GW | **Enough for v1.** Use it for "unlucky vs bad decision" context |
| Understat | Reportedly offline since about 2 Nov 2026 | Don't depend on it |
| FBref | Lost its Opta data in January 2026; advanced stats frozen | Historical only |
| StatsBomb open data | Free but covers limited competitions | Not FPL-aligned |
| football-data.org | Free tier: fixtures and results only, 10 requests/min | Not needed (FPL `fixtures/` covers this) |
| API-Football | 100 requests/day free | Not needed |
| FPL Review / LiveFPL / Fantasy Football Hub / FPLForm | Paywalled or no public API; forward-looking | Not data sources |

## Prior art: retrospective tools

- **livefpltables.com**: "net transfer points" per manager per season. It scores each transfer as a
  standalone (bought points minus sold points) and doesn't carry state forward.
- **Hindsight optimisation (alpscode.com**, linked from vaastav): the best possible squad with hindsight.
  It answers "what was optimal", not "what would *my* other route have scored".
- **Reddit threads** such as "What if I never sold X for Y?" show user demand. They are answered by
  hand or with spreadsheets.
- Forward planners (FPL Review, Solio, FPL Copilot, LiveFPL) are **not** retrospective.
- **Gap we fill:** we found no tool that simulates counterfactual routes with full state (bank, free
  transfers, hits, chips, selling prices, auto-subs, and later transfers that depend on earlier ones)
  and shows them as a branching tree. This is based on a search, not an exhaustive survey.

## CORS proxy patterns

- FPL sends no ACAO header, so the app must fetch on its own server. Three patterns:
  1. **App server route handlers** (Next.js `/api/fpl/*`, as curphey/fpl does) with a cache. This is
     the simplest option for us.
  2. **Cloudflare Worker** that allowlists paths and sets ACAO to our origin only. Good if the
     frontend is static.
  3. **Offline static JSON build** with no runtime FPL calls. This is the lowest-risk option for terms
     of use, but loses freshness.
- Never deploy a generic open proxy. Allowlist only `bootstrap-static`, `fixtures`,
  `event/{gw}/live`, `element-summary/{id}`, `entry/{id}/…` and `event-status`.

## Terms of use (risk)

- FPL terms, clause 28(d): users shall not "use automated systems to access the Game and extract
  information from the Game".
- Premier League site terms: personal use only. Commercial use or "creating a database" from downloaded
  material needs written approval.
- The wider community (hundreds of public tools) operates in this grey area, but that is not
  permission.
- **Position for this project:** a personal, non-commercial tool with low request volume, aggressive
  caching and attribution. A public or commercial launch needs a legal review first, or FPL's written
  approval. The full terms page is JS-rendered; read it in a browser before any public release.

## Sources

- https://github.com/vaastav/Fantasy-Premier-League (README, LICENSE, `data/`, raw 2025-26 `merged_gw.csv`)
- https://github.com/olbauday/FPL-Core-Insights
- https://github.com/withqwerty/football-docs
- https://github.com/curphey/fpl (docs/API.md)
- https://github.com/mcclowes/fpl-oas
- https://github.com/jeppe-smith/fpl-api
- https://github.com/amosbastian/fpl
- https://sportsapis.dev/fpl-api
- https://liamhenshaw.com/writing/where-to-find-football-data
- https://xgstat.com/understat-alternative (Understat status claim)
- https://fantasy.premierleague.com/en/help/terms (clause 28d, from a search snippet)
- livefpltables.com (via r/FantasyPL thread 18p5dov)
