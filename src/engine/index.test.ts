import { describe, expect, it } from "vitest";
import { sumPoints } from "./index";

describe("engine", () => {
  it("sums points", () => {
    expect(sumPoints([1, 2, 3])).toBe(6);
    expect(sumPoints([])).toBe(0);
  });
});
