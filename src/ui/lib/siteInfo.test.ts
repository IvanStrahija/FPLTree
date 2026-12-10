import { describe, expect, it } from "vitest";
import { FEEDBACK_URL, isAtCapacity } from "./siteInfo";

describe("site info", () => {
  it("treats a busy error that mentions capacity as 'at capacity'", () => {
    expect(isAtCapacity("busy", "FPLTree is at capacity for today, try again tomorrow")).toBe(true);
    expect(isAtCapacity("busy", "At Capacity")).toBe(true);
  });
  it("does not for other busy errors or other codes", () => {
    expect(isAtCapacity("busy", "FPLTree is busy right now. Try again in a few minutes.")).toBe(false);
    expect(isAtCapacity("server", "capacity")).toBe(false);
  });
  it("feedback opens the GitHub issue chooser", () => {
    expect(FEEDBACK_URL).toBe("https://github.com/IvanStrahija/FPLTree/issues/new/choose");
  });
});
