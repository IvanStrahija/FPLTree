---
status: accepted
date: 2026-12-10
---

# 0003 — Counterfactual route simulation rules

## Context

The visualizer's core promise is: "if I had stayed on a different route, how many points would I have?"
That number is only trustworthy if the rules for building a counterfactual squad and scoring it are
explicit, deterministic, and match FPL's own rules where they apply. FPL itself only records what
actually happened, so every alternative route is **simulated** from per-player gameweek data.

Two naive approaches fail:

- **Full binary tree** (every transfer either made or not): ~30–60 transfers per season means
  2^30+ leaves. Not computable, not readable.
- **"Swap the two players' points"** (bought player's points vs sold player's points): ignores captaincy,
  auto-subs, hits, chips and later transfers that depended on that one. Overstates or understates
  regret badly.

## Decision

### 1. A wide tree: every Decision branches, under both Replay Policies

The owner wants "a lot of branches". The tree is generous, but the binary explosion is avoided.

- The **Actual Route** is the trunk.
- **Eager first level.** The engine eagerly computes one Divergent Route per Decision:
  - **Decisions** are:
    - each single transfer (`t:{gw}:{out}>{in}`);
    - each GW's whole transfer set, only when that GW has 2 or more transfers (`ts:{gw}`);
    - each chip (`c:{gw}:{chip}`).
  - Wildcard and Free Hit GWs have only the chip Decision, with no per-transfer Decisions.
  - Transfer and Wildcard Decisions branch under **both Replay Policies** (§2).
  - Bench Boost, Triple Captain and Free Hit don't change the permanent Squad, so they branch once.
  - **Freeze Routes:**
    - the baseline from the first GW ("never made a transfer");
    - one from each later transfer GW that follows an earlier transfer GW. Any other start would
      equal the baseline.
  - Real example, the owner's test team ("Manager A" in fixtures), GW1–14: 17 Decisions give 37 branches, built in a few ms.
- **Nested forks on demand.** Any Divergent Route can be forked again by reverting another
  Decision on it, which builds deeper levels.
  - Routes are memoised by **(Decision Set, Replay Policy)**, so the same counterfactual reached two
    ways is computed once.
  - The UI decides how many branches to *draw* (filters, collapse, top-N by Route Delta). The
    engine never limits what can be computed.

### 2. Replay Policies: what happens to later real transfers on a Divergent Route

Example: GW5 Haaland→Isak, GW9 Isak→João Pedro, GW12 Calafiori→Van Hecke. Revert GW5.

**Follow-the-slot (default).** The player you kept *stands in* for the player you would have bought.
Later real transfers are re-mapped through these stand-ins.

- In the example, GW9 becomes **Haaland→João Pedro**, and GW12 happens as normal. The branch rejoins the
  real squad at GW9, so its Route Delta isolates exactly what the GW5 transfer was worth.
- The engine keeps a stand-in map `actualPlayer → routePlayer`. When a real transfer sells
  `actualPlayer`, the route sells `standIn(actualPlayer)` instead.
- **Rebuy collapses into a no-op.** If the re-mapped transfer would buy a player the route already
  owns (e.g. a real GW9 Isak→Haaland becomes Haaland→Haaland), the transfer doesn't happen. The route
  then saves a free transfer or a hit.
- **Illegal re-mapped transfers are Skipped Transfers.** A re-mapped transfer can fail on budget
  (the route's own selling prices, §6) or the 3-per-club limit (`game_settings.squad_team_limit`).
  It is then skipped and flagged ("would not have been possible"), and the stand-in mapping
  continues.
- **Convergence.** When the stand-in map becomes empty, the route has the same Squad as the
  Actual Route. Points can still differ through bank and free transfers. The UI shows this as the
  branch merging back into the trunk.

**Freeze.** After the reverted Decision, no further transfers happen on the route. In the example,
GW9 and GW12 are both dropped. This answers "what if I'd stopped transferring there". Chips still
play in their real GWs. A Wildcard's transfers are dropped (it becomes a no-op). A Free Hit still
uses the real Free Hit squad for that one GW, because it never changes the permanent Squad.

Under both policies, chips replay in their real GW unless the chip itself is the reverted
Decision.

### 2a. Comparison Window

Every comparison is scored over a user-chosen **Comparison Window** `[fromGW, toGW]`, which
defaults to GW1 → the latest finished GW. Example: GW5–GW9 to judge only the GW5 decision's
lifetime.

- Routes are always simulated from GW1, so bank, free transfers and selling prices stay correct.
  The window only changes **which GW points are summed** for Route totals and Route Deltas.
- Routes whose Decision lies outside the window are hidden by default. A branch that diverged
  before the window still affects its points inside it, so an option shows those routes too.
- **GW / Season span** (2026-12-13, owner request). A simpler, per-branch window for the Story view
  and Analyst. **Season** (default) scores each branch from its Decision GW to the latest finished
  GW, the behaviour so far. **GW** scores each branch only in the GW its Decision was made
  (`[startGw, startGw]`), which answers "did that move pay off that week?". URL: `&span=gw`.

### 3. Lineup on a counterfactual squad: slot inheritance

**Input is the manager's chosen Lineup, not FPL's final one.** `entry/{id}/event/{gw}/picks/` returns
picks *after* auto-subs: the subbed-in player already sits in the XI with `multiplier: 1`, and the
subbed-out player is on the bench with `multiplier: 0` (verified on a 2026/27 sample). To get the
chosen Lineup, swap each `automatic_subs[]` pair (`element_in` ↔ `element_out`) back. Captaincy uses
the `is_captain` / `is_vice_captain` flags, never `multiplier`. Applying auto-subs a second time on
top of `picks[]` double-counts.

FPL transfers are position-for-position, so when a transfer is reverted the retained player **inherits
the exact pick slot** of the player who would have been bought: same `position` (1–15, i.e. XI vs bench
order), same `multiplier`, and the same `is_vice_captain` flag. Every other pick keeps the manager's
real choices. Under Follow-the-slot, the stand-in keeps that slot in every later GW: same `position`
and same vice-captain flag, for as long as it stands in for the player you actually owned. This keeps the
counterfactual "your decisions, minus one", rather than inventing new decisions. Hindsight-optimal lineups are a separate **Lens**, not a route (see ADR 0001).

**Exception: the captain fallback (the armband does not follow the slot).** Slot inheritance used to
pass the armband on too. Reddit feedback (r/FantasyPL, 2026-12-10): *"I sold A for B and captained B. My
branch shouldn't make A captain, since I wouldn't have captained a player I almost sold."* So on any
route GW where the Manager's real captain (`chosenLineup` `is_captain`) is **not in the route's owned
squad** (a stand-in holds his slot):

- the Manager's real vice-captain becomes captain, and the stand-in becomes vice-captain (the two
  swap captaincy flags);
- if the real vice-captain is **also** not owned (replaced by a stand-in), the inherited captain stays.
  This is rare, and the engine does not invent a third choice;
- if the real captain *is* owned, nothing moves, and a vice-captain flag held by a stand-in stays
  inherited;
- the ordinary vice-captain takeover when the captain doesn't play (§4) still applies **after** the
  swap, so if the fallback captain didn't play, the new vice-captain (the stand-in) takes the
  armband; Triple Captain multiplies the new captain;
- it applies to every route GW, whether a stand-in comes from a reverted transfer, a Follow-the-slot
  re-mapping or a Freeze, and to a **reverted Free Hit** GW that replays the previous GW's Lineup
  through the stand-ins. A real (non-reverted) Free Hit squad is never touched, nor is the Actual
  Route (it has no stand-ins, so reconciliation is unchanged);
- the engine flags every GW where the swap happened with `RouteGameweek.captainMovedToVice`.

This is still "your decisions, minus one": the vice-captain was the Manager's own second choice for
the armband.

### 4. Scoring a route gameweek

For each route and finished GW:

1. Player GW points = `event/{gw}/live` → `elements[].stats.total_points` (already sums double GWs;
   a blank GW is 0 with `minutes = 0`).
2. **Auto-subs** are re-simulated (FPL rules), since a different squad changes them:
   - a starter who did not play is replaced by the first bench player (bench order `position` 12→15)
     who did play and keeps a valid formation. "Did not play" comes from the live endpoint's
     `can_auto_sub_out` / `can_auto_sub_in` flags (seen on 2026/27 data). If they are absent, use
     `minutes == 0` summed over the GW's fixtures; a player whose fixture was postponed also has 0.
     A valid formation is:
     exactly 1 GK, ≥3 DEF, ≥2 MID, ≥1 FWD. The bench GK can only replace the starting GK.
   - if the captain did not play, the vice-captain gets the captain multiplier; if neither played,
     nobody does.
3. Chips: **Bench Boost** → all 15 score, no auto-subs; **Triple Captain** → captain multiplier 3;
   **Free Hit** → that GW's squad is the Free Hit squad on every route (unless the Free Hit is the
   reverted decision) and the route's pre-Free-Hit squad is restored next GW; **Wildcard** → see §4b.

### 4b. Reverting a Wildcard: "used your free transfers instead" (2026-12-13)

Reddit feedback (r/FantasyPL): *"I used the WC to get Gross, but would likely have used a free
transfer for it."* Treating "no Wildcard" as "no transfers that week" underrates the alternative, so:

- **Net set.** The transfers list records every swap made during a Wildcard week (26–56 rows seen
  on real teams). The Wildcard's transfers are the **net** change, pre-Wildcard squad vs
  post-Wildcard squad, paired position for position.
- **No Wildcard (Follow-the-slot, the default):** the manager makes k of those net transfers, where
  k = the free transfers this Route has that GW (cap 5). Which k is chosen **without points
  hindsight**: rank by how long the manager kept the incoming player on the Actual Route after the
  Wildcard (still owned = longest), then by higher price paid, then by lower player id. They're
  applied in that order with the normal rules (budget at selling prices, club limit); an illegal one
  is skipped and the next tried. No hits. Later GWs replay as usual.
- **"…plus one −4 hit"** variant: k + 1 transfers and a 4-point hit. Analyst view only.
- **Freeze** variant: unchanged (no transfers that GW, then no transfers at all).
- The Wildcard GW of these routes records the plan (kept, dropped, skipped, FTs, hits) so the UI
  can say *"you'd have used your 2 free transfers on Gross and X (the players you kept longest)"*.
- **Your pick** (2026-12-13): the user can choose which of the Wildcard's net transfers they'd still
  have made (`RouteKey.wildcardPick`, the incoming players). Exactly those are applied, in rank
  order, with the normal legality rules; any beyond the Route's free transfers cost −4 hits. The
  route is simulated on demand in the browser. URL: `&wc=<gw>:<player ids>`.
4. Route GW points = Σ(points × multiplier over the scoring XI) − hits.

### 4a. Lenses: Best Captain and Best 11 (2026-12-13)

A Lens re-scores a Route GW with **the same squad** and hindsight picks. It never creates a Route,
never changes squads, bank, FTs or hits, and never affects reconciliation (§7). The simulator stores
each GW's lens results (`RouteGameweek.lens`); the UI swaps them in with `applyLens`.

- **Best Captain**: the armband goes to the top scorer among the players who actually scored that GW
  (the XI after auto-subs; all 15 on Bench Boost). ×3 on Triple Captain.
- **Best 11**: the scoring XI is the best valid formation (exactly 1 GK, ≥3 DEF, ≥2 MID, ≥1 FWD,
  from `rules.formation`) out of the 15, with no auto-subs. The manager's real captaincy rule still
  applies (captain if in that XI and played, else vice-captain, else nobody), and the XI is chosen to
  maximise points including that bonus. On Bench Boost all 15 already score, so it changes nothing.
- **Both**: the best XI by raw points with the armband on its top scorer: the most a squad could
  have scored that GW.
- A lens applies to every Route, the Actual Route included, so Route Deltas compare like with like
  (lens vs lens). That strips captaincy and bench luck out of a transfer's verdict. The gap between the
  lensed and real Actual Route is "points left on the table".
- Hits are unchanged: lensed net = lensed gross − hits.

### 5. Free transfers and hits are recomputed per route

Reverting a transfer can remove a −4. Each route keeps its own free-transfer bank:

- GW1: unlimited (squad selection). From GW2: +1 FT per GW, capped at
  `1 + game_settings.max_extra_free_transfers` (currently 5).
- Wildcard / Free Hit GWs don't consume FTs and the banked FTs are kept. On a route that reverts
  the Wildcard, its kept transfers (§4b) use FTs like normal transfers.
- Extra transfers cost 4 points each (verify against `game_config` each season).
- Season-specific top-ups (e.g. a one-off FT boost announced mid-season) are modelled as a per-season
  config entry, not hard-coded.

### 6. Prices and selling value

FPL selling price = purchase price + floor(half the rise, in £0.1m units); falls are taken in full
(`game_settings.transfers_sell_on_fee = 0.5`). Each route tracks the purchase price of every owned
player. Purchase prices on replayed transfers use the real `element_in_cost`; a retained player's
value at GW k comes from the per-GW price archive (ADR 0002 §6). GWs that finished before a
Manager's first visit are backfilled from `element-summary/{id}` → `history[].value`.

### 7. Reconciliation invariant

The simulator run with an empty Decision Set must reproduce `entry/{id}/history` **exactly** for every
GW. `current[].points` is gross GW points (before hits), `event_transfers_cost` is the hit, and
`total_points` is the running total net of hits (verified: points 75, cost 4, total rises by 71). Any mismatch is a simulator bug, never "close enough".
This is the primary regression test.

## Implementation notes, verified against real data (2026-12-10)

Verified on the owner's test team ("Manager A"), GW1–14, which includes Bench Boost GW1, Triple Captain GW3, Free Hit GW14
and 13 transfers:

- the reconciliation is exact (points, hits, running total);
- the final-lineup multipliers equal FPL's in every GW;
- the Actual Route's bank equals FPL's in every non-Free-Hit GW.

The same check passes on a Snapshot built by the deployed ingestion path.

- **Free Hit in the data.**
  - `entry/{id}/transfers/` lists Free Hit transfers as **ordinary rows** (12 in GW14) with no chip
    marker. Identify them through `history.chips[].event`.
  - `history.current[gw].event_transfers` is 0 that GW, and `bank` is the Free Hit squad's bank.
  - Free Hit rows never touch the permanent Squad, bank or purchase prices.
- **A reverted Free Hit** plays the route's own permanent Squad that GW, with the route's
  *previous-GW* chosen Lineup (same slots and captaincy). Free transfers still accrue +1 and none are
  consumed.
- **Stand-ins as a bijection.** The stand-in map is a bijection from the actual Squad to the route
  Squad. A route's Lineup is the Manager's real chosen Lineup of that GW with each player mapped
  through it, so slot inheritance covers position, multiplier and the vice-captain flag. The captain
  flag is the exception: after the mapping, `applyCaptainFallback` (src/engine/simulate.ts) moves the
  armband to the real vice-captain when the real captain isn't owned (§3). A reverted Free Hit
  replays the previous GW's *unswapped* mapped Lineup and applies the fallback to it, the same as any
  other GW. Freeze uses the same machinery, with every later transfer skipped (reason `frozen`).
- **Transfers are validated as a set.** A GW's re-mapped transfers are first validated together, as
  FPL does. Only if the set is infeasible are they applied one by one, skipping on `budget` or
  `club-limit`.
  - Rebuys and transfers whose incoming player the route already owns are skipped as
    `already-owned`, which saves the free transfer.
  - Transfers belonging to the reverted Decision are dropped silently.
- **Effective captain.** The captain multiplier goes to the captain if they're in the scoring XI,
  otherwise to the vice-captain if they're in the scoring XI, otherwise to nobody. This runs on the
  Lineup *after* the captain fallback.
- **Captain fallback, effect on the demo (Manager A, GW1–14).** The Actual Route is unchanged (913).
  Of the 38 first-level branches, 11 moved, all upward by 2–12 points: the GW4 transfer family
  (+12, in 3 GWs) and the GW11/GW12 transfers (+2, in 1 GW).
  `ScoredPick.slot` is the **final** slot after auto-subs.
- **Auto-sub flags.** `can_auto_sub_out` equals `minutes == 0` and `can_auto_sub_in` equals
  `minutes > 0` in all 9,267 live rows checked. The flags are preferred, with minutes as the fallback.
- **Selling price.** The best proxy is the element-summary `value` of the same GW, which reproduced
  10 of 11 real sales.
  - So when a route sells the same player at the same purchase price as the Actual Route, it uses the
    **real `element_out_cost`**. Otherwise it uses the formula.
  - GW1 purchase prices are `value(GW1)`. They sum to exactly 1000 for Manager A.
- **The hit cost is not in the API** (neither `game_settings` nor `game_config`). It's a per-season
  constant in `src/snapshot/season-config.ts`.
- **Unverified on real data, covered by synthetic tests only:**
  - how a vice-captain takeover shows in `picks[].multiplier`;
  - Wildcards;
  - hits;
  - the free-transfer cap at 5;
  - free-transfer accrual in a Free Hit GW (+1 assumed).

  Re-check each as soon as real data contains it.

## Consequences

- Route totals are explainable: every point difference can be traced to a specific swapped player,
  captaincy inheritance, auto-sub, hit, or skipped transfer — the UI should expose this breakdown.
- Known approximations (documented in-app): intra-GW price changes between real transfer time and the
  deadline; Free Hit squads aren't re-optimised for counterfactual budgets; manager decisions after a
  divergence are assumed unchanged even though in reality they'd have reacted.
- Season rules drift (2025/26 added defensive contribution points and two sets of chips; FT caps change).
  Scoring is taken from the API's `total_points`, so we never re-implement the points formula — only
  squad/lineup/transfer rules, which are parameterised per season.

## Considered options

- **Full binary tree** — rejected (combinatorial explosion, unreadable).
- **Freeze as the only policy.** Kept as a second policy but not the default, because it mixes "that
  one transfer" with "all later decisions".
- **Skip-if-impossible replay** (re-apply later transfers only if the exact sold player is owned).
  Rejected: in the example above it never buys João Pedro, so the Route Delta mixes the GW5 decision with
  an unrelated missed transfer. Follow-the-slot isolates the decision instead.
- **Re-optimising lineups/captain on counterfactual routes** — rejected for routes (it would credit
  the route with hindsight the manager never had); offered as a Lens instead.
