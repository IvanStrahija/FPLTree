// Kept free of runtime imports (type-only imports are erased) so that Node can run it directly
// from scripts/ (`node scripts/record-fixture.ts`) without a bundler.

import type { RawFplBundle } from "./index";

interface RawPicksLike {
  picks?: { element: number }[];
  automatic_subs?: { element_in: number; element_out: number }[];
}

interface RawTransferLike {
  element_in: number;
  element_out: number;
}

/** Player ids whose element-summary is needed: everyone in any picks or transfers of the bundle. */
export function playersNeeded(bundle: Omit<RawFplBundle, "elementSummaries">): number[] {
  const ids = new Set<number>();
  for (const raw of Object.values(bundle.picks)) {
    const p = raw as RawPicksLike | null;
    for (const pick of p?.picks ?? []) ids.add(pick.element);
    for (const sub of p?.automatic_subs ?? []) {
      ids.add(sub.element_in);
      ids.add(sub.element_out);
    }
  }
  for (const t of (bundle.transfers as RawTransferLike[] | null) ?? []) {
    ids.add(t.element_in);
    ids.add(t.element_out);
  }
  return [...ids].sort((a, b) => a - b);
}
