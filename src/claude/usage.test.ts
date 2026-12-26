import { describe, expect, it } from "vitest";
import { toLimits } from "./usage";

describe("toLimits", () => {
  it("shows what is left and skips missing windows", () => {
    const got = toLimits({ rate_limits: { five_hour: null, seven_day: { utilization: 32, resets_at: "2026-12-28T19:00:00+00:00" } } });
    expect(got).toEqual([{ label: "Weekly limit", left: 68, resetsAt: "2026-12-28T19:00:00+00:00" }]);
  });
  it("never goes below zero", () => {
    expect(toLimits({ rate_limits: { five_hour: { utilization: 104 } } })[0].left).toBe(0);
  });
  it("is empty without plan limits", () => {
    expect(toLimits({ rate_limits_available: false, rate_limits: null })).toEqual([]);
  });
});
