import { describe, expect, it } from "vitest";
import { filterSummary } from "./filterSummary";

const base = {
  window: { from: 1, to: 14 },
  latestGw: 14,
  policies: { "follow-slot": true, freeze: false },
  kinds: { transfer: true, "transfer-set": true, chip: true },
  topN: null,
};

describe("filter summary line", () => {
  it("the defaults read Season · Follow-the-slot · All", () => {
    expect(filterSummary(base)).toBe("Season \u00B7 Follow-the-slot \u00B7 All");
  });
  it("names a narrower window, both policies, a subset of types and a top-N", () => {
    expect(filterSummary({ ...base, window: { from: 10, to: 14 }, policies: { "follow-slot": true, freeze: true }, kinds: { transfer: true, "transfer-set": false, chip: false }, topN: 5 })).toBe(
      "GW10\u201314 \u00B7 Follow-the-slot + Freeze \u00B7 Single transfers \u00B7 Top 5",
    );
  });
});
