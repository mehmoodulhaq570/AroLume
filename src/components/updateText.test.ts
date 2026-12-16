import { describe, expect, it } from "vitest";
import { percent } from "./updateText";

describe("percent", () => {
  it("is null when the size is unknown", () => {
    expect(percent(10, 0)).toBeNull();
  });
  it("rounds down and stays within 0..100", () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(5, 4)).toBe(100);
    expect(percent(0, 10)).toBe(0);
  });
});
