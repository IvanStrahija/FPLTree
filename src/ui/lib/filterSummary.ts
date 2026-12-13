// The one-line summary of the Analyst filters, shown on the collapsed "Filters" panel on phones.

import type { ComparisonWindow, ReplayPolicy } from "../../engine/types";
import type { BranchKind } from "./routes";
import { POLICY_LABEL } from "./format";

const KIND_SHORT: Record<BranchKind, string> = { transfer: "Single transfers", "transfer-set": "Transfer sets", chip: "Chips" };

export interface FilterState {
  window: ComparisonWindow;
  latestGw: number;
  policies: Record<ReplayPolicy, boolean>;
  kinds: Record<BranchKind, boolean>;
  topN: number | null;
}

/** e.g. "Season · Follow-the-slot · All": the window, the policies on, then how many branches are shown. */
export function filterSummary(f: FilterState): string {
  const full = f.window.from === 1 && f.window.to === f.latestGw;
  const win = full ? "Season" : f.window.from === f.window.to ? `GW${f.window.from}` : `GW${f.window.from}\u2013${f.window.to}`;
  const pol = (Object.keys(POLICY_LABEL) as ReplayPolicy[]).filter((p) => f.policies[p]).map((p) => POLICY_LABEL[p]);
  const kinds = (Object.keys(KIND_SHORT) as BranchKind[]).filter((k) => f.kinds[k]);
  const parts = [win, pol.length > 0 ? pol.join(" + ") : "No policy"];
  if (kinds.length < 3) parts.push(kinds.length > 0 ? kinds.map((k) => KIND_SHORT[k]).join(" + ") : "No types");
  parts.push(f.topN === null ? "All" : `Top ${f.topN}`);
  return parts.join(" \u00B7 ");
}
