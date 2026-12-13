# FPL Season Visualizer

A retrospective tool that turns one FPL manager's season into a tree of routes, starting from their
Gameweek 1 squad, so they can compare what they did with what alternative decisions would have scored.

## Language

### Season & game

**Gameweek (GW)**:
One FPL scoring round (1–38), called an `event` in the official API.
_Avoid_: round, week, event (except when quoting the API)

**Manager**:
The person whose FPL team is being analysed, identified by an entry ID.
_Avoid_: user (ambiguous with app user), player (reserved for footballers), team (ambiguous with club)

**Player**:
A footballer who can be selected in FPL, called an `element` in the API.
_Avoid_: element (except when quoting the API), asset

**Club**:
A Premier League side. Used for the 3-per-club limit.
_Avoid_: team (ambiguous with the manager's FPL team)

**Squad**:
The manager's 15 Players at a gameweek deadline.
_Avoid_: team

**Lineup**:
How the Squad is arranged for a GW: starting XI, bench order, captain and vice-captain.
_Avoid_: picks (API term), formation

**Chip**:
A one-off boost: Wildcard, Free Hit, Bench Boost or Triple Captain. Since 2025/26 each chip can be
played twice, once in each half of the season.

**Wildcard Plan**:
On a route that reverts a Wildcard, the free-transfer version of it: which of the Wildcard's net
transfers were kept (the incoming players held longest), dropped, or skipped as illegal
(adr/0003 §4b).

**Hit**:
The 4-point deduction for each transfer beyond the available free transfers.
_Avoid_: penalty, cost

### Routes

**Decision**:
One choice the manager actually made: a single transfer or a chip play in a given GW.

**Decision Point**:
A GW in which the manager made at least one Decision. The tree can branch only here.

**Route**:
One complete path through the season, from the GW1 Squad to the last finished GW, with its own Squad,
bank, free transfers and points in every GW.
_Avoid_: branch (use for the visual only), timeline, scenario

**Actual Route**:
The Route the manager actually took. The trunk of the tree.
_Avoid_: real team, main line

**Divergent Route**:
A Route identical to its parent until one Decision is reverted, then simulated to the end.

**Decision Set**:
The set of actual Decisions reverted to produce a Route. Together with the Replay Policy, it
identifies the Route; the empty set is the Actual Route.

**Replay Policy**:
The rule for what happens to later real transfers on a Divergent Route. There are two: Follow-the-slot
and Freeze.

**Follow-the-slot**:
The default Replay Policy. The kept player becomes a Stand-in for the player you would have bought,
and later real transfers are re-mapped through that Stand-in.
_Avoid_: replay, carry-over

**Stand-in**:
On a Divergent Route, the player occupying the slot that a different player holds on the Actual
Route.

**Freeze**:
The Replay Policy under which no further transfers happen after the reverted Decision. A Freeze from
GW1 is the season baseline: "never made a transfer".
_Avoid_: hold, set-and-forget (fine in UI copy, not in code)

**Skipped Transfer**:
A later real transfer that could not be re-mapped on a Divergent Route because it would have been
illegal there (not enough budget, club limit).

**Convergence**:
The GW at which a Divergent Route's Squad becomes identical to the Actual Route's again.

**Comparison Window**:
The GW range `[from, to]` over which Route totals and Route Deltas are summed. Routes are always
simulated from GW1.

**Route Delta**:
A Route's total points minus the Actual Route's total over the same GWs.
_Avoid_: regret (fine in UI copy), difference

### Analysis

**Lens**:
A hindsight view that changes how a Squad's GW is judged, not what Squad it is: best captain, optimal
XI, bench order. Lenses never create Routes. Shipped: **Best Captain** and **Best 11** (adr/0003 §4a),
applied to every Route at once.
_Avoid_: optimisation, what-if (too broad)

**Snapshot**:
A stored copy of a Manager's season data and the per-GW player data it needs, taken before FPL wipes
the season at its summer reset.
