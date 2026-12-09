---
status: accepted
date: 2026-12-10
---

# 0002 — Data sources: official FPL API through a caching server, plus season Snapshots

## Context

- **Manager data has one source.** A manager's season (GW1 squad, picks, transfers, chips, hits) exists
  only in the official FPL API (`entry/{id}/...`). Every endpoint is public, but none sends CORS
  headers, so a browser can't call them directly.
- **The summer reset is destructive.** The official API serves only the current season. Every
  summer, per-GW data is wiped and only season totals survive (`entry.history.past`,
  `element-summary.history_past`).
- **Archives cover players, not managers.** Community archives (vaastav/Fantasy-Premier-League)
  keep per-player per-GW data for past seasons. No archive keeps an arbitrary manager's picks or
  transfers.
- **Terms.** FPL's terms forbid automated extraction (clause 28d), and the Premier League's terms
  allow personal use only.

Full findings are in [research/fpl-official-api.md](research/fpl-official-api.md) and
[research/alternative-sources-and-prior-art.md](research/alternative-sources-and-prior-art.md).

## Decision

1. **The official FPL API is the primary and only runtime source.** No paid or third-party stats
   providers are used in v1. FPL's own `expected_*` fields cover the xG context.
2. **All FPL calls go through our own server, never from the browser.**
   - The server is an allowlisted proxy for `bootstrap-static`, `fixtures`, `event/{gw}/live`,
     `element-summary/{id}`, `entry/{id}/…` and `event-status`. It is never an open proxy.
   - It throttles outgoing calls and sends a browser-like `User-Agent`.
3. **Cache by immutability.**
   - A GW whose `events[].data_checked` is true never changes, so its `live` data, every manager's
     `picks` for it, and its `fixtures` are cached forever.
   - Live and current-GW data respect FPL's own `max-age=300`.
4. **Every manager analysed is persisted as a Snapshot.** The Snapshot holds the raw manager
   responses, plus `live` for each GW and `element-summary` for every player who ever appears on
   one of their Routes. It is the only way the season survives the summer reset, and the
   scheduled ingestion (§6) keeps it current.
5. **Past seasons: player data only.** vaastav's per-season `merged_gw.csv` (pinned commit) is the
   fallback for player GW points and prices. It is usable only with a manager Snapshot or a
   manual squad/transfer import.
   - Consequence: **2025/26 and earlier can't be analysed** for a manager we never snapshotted.
   - **The first supported season is 2026/27**, which is in progress: GW14 was finished on 2026-12-10.
6. **Gameweek ingestion runs on a schedule, after each GW finishes.** A cron job watches
   `bootstrap-static` (`events[].finished` / `data_checked`) and `event-status/`.
   - When a GW is final, it archives the **shared GW data** once: `event/{gw}/live`, that GW's
     `fixtures`, every player's price at that GW (from the `now_cost` values in `bootstrap-static`),
     and the GW's average and highest score.
   - Then it fetches `picks` and `history` for that GW for **every Manager already known to the app**.
     The final Lineup (after auto-subs), the captain, the vice-captain and the chip are stored per GW.
   - A **new Manager** (first visit) is backfilled on demand for every finished GW of the current
     season, then joins the scheduled refresh.
   - Consequence: anyone who has visited once in a season keeps their full tree after the summer
     reset. A first visit *after* the reset can only show season totals.
7. **Hosted publicly, low-footprint.** The site is public, but it stays non-commercial and
   low-volume, with aggressive caching and attribution to Fantasy Premier League and any archive
   used. FPL calls scale with the number of Managers per GW (2 calls each), not with page views.
   - Risk accepted knowingly: many community sites (LiveFPL, FPL Review, livefpltables) work the
     same way, but FPL's terms (clause 28d) still prohibit automated extraction.
   - Revisit before any monetisation, and read the full terms page before launch.

## Considered options

- **Browser calls FPL directly.** Impossible because there is no CORS.
- **Generic CORS proxy.** Abuse risk, and it's a clear "automated extraction" service.
- **Static offline build from vaastav only.** Lowest ToS risk, but it has no manager data and updates
  only three times a season. Kept as the fallback for player data only.
- **Third-party APIs (Understat, FBref, API-Football).** Understat is offline and FBref lost Opta
  (2026). FPL's own xG is enough for v1.

## Consequences

- One analysed manager costs about 80 cold calls, then near zero thanks to immutable caching.
- The data layer needs a durable store, not just an HTTP cache. Snapshots must outlive FPL.
- Schema drift at season start is expected. Parse defensively, and version Snapshots by season.
