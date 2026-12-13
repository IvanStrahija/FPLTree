// Pure simulation engine (adr/0003). No I/O; must not import from worker/ or react.
// Public API below is the CONTRACT used by the UI and tests; implementations live in sibling modules.

export * from "./types";

/** Every revertible Decision in the Snapshot, ascending by gameweek. */
export { listDecisions } from "./decisions";
export { chipDecisionId, transferDecisionId, transferSetDecisionId } from "./decisions";

/** Simulate one Route through every finished GW in the Snapshot. Deterministic and pure. */
export { simulate, routeKeyId, sellingPrice } from "./simulate";

/**
 * Eager first level of the tree (adr/0003 §1): the Actual Route, one Divergent Route per Decision
 * per ReplayPolicy, and a Freeze Route from every GW.
 */
export { buildTree, windowTotal, reconcile } from "./tree";

export { scoreLineup } from "./scoring";
export { computeLenses } from "./lens";
