# Research: official FPL API (reference)

Researched 2026-12-10 against the live API. At that date the API serves **2026/27**: the GW1 deadline was
2026-08-21, GW14 is finished and GW15 is next. Base URL: `https://fantasy.premierleague.com/api/`.
The API is unofficial and undocumented: no spec, no changelog, no published rate limit. Field names
and IDs change, mostly at season start.

## Access facts (verified with live calls)

| Fact | Detail |
|---|---|
| Auth | All endpoints the app needs are public, with no key or cookie: `bootstrap-static`, `fixtures`, `element-summary`, `event/{gw}/live`, and all of `entry/{id}/...`. Only `my-team/{id}/` and write operations need a login (403 `Authentication credentials were not provided.`). |
| CORS | No `Access-Control-Allow-Origin` header on any response. **A browser can't call it directly**, so the app needs a server-side proxy or cache. |
| Caching | `cache-control: max-age=300, stale-while-revalidate=3600, stale-if-error=3600`, served through Varnish/Google CDN (`server: openresty`). |
| Blocking | About 40 parallel requests went through, with no Cloudflare challenge and no rate-limit headers. A browser-like `User-Agent` works; an empty one also worked. Still throttle requests and cache aggressively. |
| Units | Prices are in tenths of £m (`now_cost: 62` means £6.2m). Many numeric stats are **strings** (`form`, `ict_index`, `expected_goals`). Nulls are real; don't coerce them to 0. |
| Season scope | Everything is **current season only**. There's no season parameter. The summer reset wipes per-GW data. Only season totals survive: `history_past` and `past[]`. |

## Endpoints

| Endpoint | Purpose in our app | Calls per manager-season |
|---|---|---|
| `bootstrap-static/` | Players, clubs, GWs, chips, rules, scoring table | 1 (about 1.8 MB) |
| `fixtures/` (`?event=N`) | Fixtures, results, blank and double GWs | 1 |
| `event/{gw}/live/` | **Points per player per GW**, played and auto-sub flags, points breakdown | 1 per finished GW (≤38), shared by all managers |
| `element-summary/{id}/` | Price per GW (`history[].value`) for selling-price simulation | 1 per player on an opened route (about 30–80) |
| `entry/{id}/` | Manager name, started GW, leagues | 1 |
| `entry/{id}/history/` | Per-GW points, hits, bank, value, chips; past season totals | 1 |
| `entry/{id}/event/{gw}/picks/` | Squad, Lineup, captaincy, chip, auto-subs per GW | 1 per GW |
| `entry/{id}/transfers/` | Full transfer log, used for the Decisions | 1 |
| `event-status/` | Whether a GW's bonus and points are final (freeze cache after this) | 1 |
| `dream-team/{gw}/`, `leagues-classic/{id}/standings/` | Optional: best XI, mini-league context | optional |

So one manager costs about 2×38 + 3 calls, plus 38 shared `live` calls and lazy `element-summary` calls.
Finished, `data_checked` GWs never change, so cache them permanently.

### `bootstrap-static/`

- Top-level keys: `chips`, `contests`, `events`, `game_settings`, `game_config`, `phases`, `teams`,
  `total_players`, `element_stats`, `element_types`, `elements`.
- `elements[]` (679 players in 2026/27):
  - Identity and position: `id` (**per-season ID**), `code` (stable across seasons; the join key with
    `history_past.element_code`), `element_type` (1 GKP, 2 DEF, 3 MID, 4 FWD), `team`, `web_name`.
  - Price and status: `now_cost` (current price only), `status`, `chance_of_playing_next_round`.
  - Points and stats: `total_points`, `event_points`, `minutes`, `goals_scored`, `assists`,
    `clean_sheets`, `saves`, `bonus`, `bps`, `defensive_contribution`, `expected_goals`,
    `expected_assists`, and others.
- `teams[]` (20): `id`, `code`, `name`, `short_name`, `strength*`.
- `events[]` (38): `id`, `name`, `deadline_time`, `finished`, `data_checked`, `is_previous`,
  `is_current`, `is_next`, `average_entry_score`, `highest_score`, `chip_plays[]`, `most_captained`,
  `top_element`, `transfers_made`. `average_entry_score` gives a useful "average manager" comparison line.
- `element_types[]`: `squad_select`, `squad_min_play`, `squad_max_play`. Formation rules are read from
  here, not hard-coded.
- `phases[]`: 1 is Overall, 2–11 are months, 12 is "Festive Fixtures".
- `chips[]` (8 in 2026/27, two of each type):
  - `wildcard`: GW2–19 and GW20–38
  - `freehit`: GW2–19 and GW20–38
  - `bboost`: GW1–19 and GW20–38
  - `3xc`: GW1–19 and GW20–38

  Fields: `id`, `name`, `number`, `start_event`, `stop_event`, `chip_type` (`transfer` or `team`).
- `game_settings` (duplicated in `game_config.rules`):
  - Squad: `squad_squadsize` 15, `squad_squadplay` 11, `squad_team_limit` 3, `squad_total_spend` 1000.
  - Transfers: `transfers_sell_on_fee` 0.5, `max_extra_free_transfers` 4 (so up to 5 banked),
    `transfers_cap` 20.
  - Other: `sys_vice_captain_enabled` true, `element_sell_at_purchase_price` false.
- `game_config.scoring` is the season's points table. In 2026/27 it includes `defensive_contribution`
  (DEF, MID and FWD 2; GKP 0), `long_play` 2 and `short_play` 1. The DC thresholds (DEF 10 CBIT,
  MID and FWD 12 CBIRT) are **not** in the API.
- `game_config.settings.price_change_deadlines`: upcoming price-change times.

### `event/{gw}/live/`

- `elements[]` has `id`, `stats`, `explain[]` and `modified`. Players who didn't play are included,
  with zeroed stats.
- `stats` has every stat plus `total_points` (summed over a double GW), `in_dreamteam`, `played`,
  `can_auto_sub_in` and `can_auto_sub_out`.
- `explain[]` is a list of `{fixture, stats:[{identifier, points, value, points_modification}]}`. It is
  the official points breakdown per fixture. `points_modification` carries post-match corrections;
  it was all 0 in the samples we saw.
- **We never re-derive points.** `total_points` is the source of truth, and `explain` is for display.

### `element-summary/{id}/`

- `history[]` has one row **per fixture**, so a double GW gives two rows with the same `round` and a blank
  GW gives no row (community-reported, not yet verified). Fields include `round`, `fixture`, `opponent_team`,
  `was_home`, `minutes`, `total_points`, every stat, and **`value`** (the price at that GW).
  `transfers_in/out`, `selected`.
- `history_past[]`: season totals only, from 2021/22 to 2025/26 for the player sampled. It never has
  per-GW rows.
- `fixtures[]`: upcoming fixtures. Not needed, because the app is retrospective.

### `entry/{id}/history/`

- `current[]` rows have `event`, `points`, `total_points`, `event_transfers`, `event_transfers_cost`,
  `bank`, `value`, `points_on_bench`, `rank`, `overall_rank` and `percentile_rank`.
  - **`points` is gross** (before hits); **`total_points` is net**.
  - Verified example: points 75, hit 4, `total_points` rises by 71.
- `chips[]` has `name`, `event` and `time`, but **no `number`**. Work out which half from `event`:
  19 or lower is the first half, 20 or higher the second.
- `past[]`: earlier seasons' totals and ranks, but not per GW.

### `entry/{id}/event/{gw}/picks/`

- `picks[]` has 15 entries: `element`, `position` (1–11 XI, 12–15 bench in order), `multiplier`,
  `is_captain`, `is_vice_captain`, `element_type`.
- `active_chip` is `null`, `wildcard`, `freehit`, `bboost` or `3xc`.
- `automatic_subs[]` has `{element_in, element_out, event}`.
- `entry_history` has the same row as `history.current[gw]`.
- **`picks[]` already reflects auto-subs.** The subbed-in player is in the XI with `multiplier` 1, and
  the subbed-out player is on the bench with `multiplier` 0 (verified). To get the manager's *chosen*
  Lineup, reverse `automatic_subs` (ADR 0003 §3).
- Unverified: how a vice-captain takeover appears in `multiplier` (no sample had a captain who didn't
  play). Derive the effective captain from `is_captain`, `is_vice_captain` and played flags. Future
  GWs reportedly return 404.

### `entry/{id}/transfers/`

- Rows have `element_in`, `element_in_cost`, `element_out`, `element_out_cost` (**the selling price
  received**), `event` and `time`, newest first.
- Wildcard and Free Hit transfers are included. Match them with `history.chips[]` by `event`.
- GW1 squad selection does **not** appear here. The GW1 Squad comes from `picks` for GW1 (or the
  manager's `started_event`).

## Scoring rules to keep in mind (season-parameterised)

- Read the points table from `game_config.scoring`. Per-player GW totals come from `live` and are never
  recomputed.
- Since 2025/26:
  - Defensive contribution: +2 for DEF at 10 CBIT, and for MID and FWD at 12 CBIRT.
  - Two sets of chips, split at GW20.
  - Assists simplified: deflected passes that reach the scorer now count.
- 2026/27 changed the BPS formula. Read bonus from `explain`.
- Bonus and points can change until `event-status/` marks the day final. Don't freeze a GW cache
  before `events[].data_checked` is true.

## Open questions (unverified)

- How a vice-captain takeover shows in `picks[].multiplier`.
- How blank and double GWs appear in `element-summary.history` (one row per fixture is expected).
- Saves scoring at 6+ saves (the API says `saves: 1`, which looks like 1 point per 3 saves).
- Why `wildcard` and `freehit` start at GW2 in the API while `bboost` and `3xc` start at GW1.
- Whether finished-season picks can ever be fetched after the reset. Assume not.

## Sources

- Live calls on 2026-12-10 to: `bootstrap-static/`, `fixtures/`, `element-summary/1/`, `event/1/live/`,
  `entry/1/`, `entry/1/history/`, `entry/1/event/1/picks/`, `entry/1/transfers/`, `event-status/`,
  `dream-team/1/`, `leagues-classic/314/standings/`, and `my-team/1/` (403).
- withqwerty/football-docs, FPL API access (crawled 2026-12-09):
  https://github.com/withqwerty/football-docs/blob/main/docs/fantasy-premier-league/api-access.md
- Community endpoint reference for 2026/27: https://dev.to/odeeb/fpl-api-endpoints-complete-reference-for-202627-5g3d
- Unofficial OpenAPI spec: https://github.com/mcclowes/fpl-oas
- Defensive contributions: https://www.premierleague.com/en/news/4361991/whats-new-in-202526-fantasy-defensive-contributions
- Two sets of chips: https://premierleague.com/en/news/4362027/whats-new-in-202526-fantasy-two-sets-of-chips
  and for 2026/27: https://premierleague.com/en/news/4679879/whats-happening-with-fpl-chips-in-202627
- BPS changes for 2026/27: https://www.premierleague.com/en/news/4679946/whats-new-in-202627-fantasy-changes-to-bonus-points-system
- Assists: https://www.premierleague.com/en/news/4499344/whats-the-process-for-awarding-assists-in-fantasy-premier-league
