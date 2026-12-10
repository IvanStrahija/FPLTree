---
status: accepted
date: 2026-12-10
---

# 0001 — Product scope: a retrospective route tree, not a planner

## Context

Most FPL tools look forward: projections, transfer planners, solvers (FPL Review, LiveFPL, Solio,
FPL Copilot). Community hindsight tools exist (e.g. livefpltables' per-transfer "net transfer points",
alpscode's hindsight-optimal squad), but they score transfers in isolation. They don't carry state
forward along an alternative path: bank, free transfers, hits, chips, selling prices and later
transfers that depended on the earlier one. The demand is real ("what if I never sold X for Y?"
threads on r/FantasyPL).

## Decision

The product is **purely retrospective**. Its single entry point is a Manager ID. Its main view is a
**route tree**:

- The **root** is the Manager's GW1 Squad.
- The **Actual Route** runs along the x-axis (GW1 → latest finished GW).
- At every **Decision Point** a **Divergent Route** branches off ("what if I hadn't made this
  transfer / played this chip") and runs to the end with its own cumulative points.
- Each route ends in a **total** and a **Route Delta** against the Actual Route, so the end of the tree
  answers "where would I be on each route?".
- Any Divergent Route can be forked again by reverting more Decisions on it (see ADR 0003 for the
  rules).

It is usable **after every finished GW** (a partial tree to date), not only at season end.

**Two levels of detail (owner's decision, 2026-12-10):**

- **Default: simple canvas.** After entering a team ID, the visitor sees a calm, pannable canvas.
  - It starts from their GW1 squad, drawn as an FPL-style pitch.
  - The Actual Route continues as pitch cards at each Decision Point, each labelled with its
    gameweek(s).
  - Connectors say in plain words what happened ("GW4: Wirtz → Palmer", "GW3: Triple Captain").
  - Branches ("If you'd kept Wirtz") end in a ghost card showing ± points. A click expands the
    branch into its own path.
  - Only Follow-the-slot routes appear here.
- **Analyst view:** the data-heavy dashboard, one toggle away. It has filters, both Replay
  Policies, the Comparison Window, the cumulative chart and the decision table.

The site is public: a visitor enters their FPL team ID (the Manager ID) and gets their own tree.
Clicking any GW on any Route opens a **GW detail view**:

- the Lineup the Manager picked and the final one after auto-subs (which players came on and off);
- captain and vice-captain, and who actually scored the captain points;
- chip played, transfers and hits that GW;
- points per player.

On Divergent Routes, the same view shows the simulated Lineup, with the differences from the Actual
Route highlighted.

Secondary, non-route analysis (**Lenses**) supports "what can I improve?":

- captaincy: points left on the table compared with the best captain in the XI;
- bench: points lost to bench order or auto-sub misses;
- per-transfer scorecard: gain or loss over 1, 3 and 6 GWs and to the end of the season;
- hits: whether each hit paid back;
- chip timing: what the chip scored compared with the best GW it could have been played in.

## Out of scope

- No predictions, projections or recommended transfers for upcoming GWs.
- No login or `my-team` (auth) endpoints. Everything comes from public entry endpoints.
- No arbitrary "what if I'd bought Player Z" routes in v1. Routes only revert real Decisions.
  Custom hypothetical transfers are a candidate for v2, because they need a player picker and budget
  checks but no new simulation rules.
- No mini-league or multi-manager comparison in v1. A candidate for later, since the same engine
  applies per Manager.

## Consequences

- The simulator (ADR 0003) is the heart of the product and must reconcile exactly with FPL's
  recorded points on the Actual Route.
- Because FPL wipes Manager data at the summer reset, end-of-season analysis needs data captured
  before the reset (see ADR 0002).
