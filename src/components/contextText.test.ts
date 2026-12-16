import { describe, expect, it } from "vitest";
import { ringTone } from "./contextText";

describe("ringTone", () => {
  it("changes colour at 60% and 85%", () => {
    expect(ringTone(0)).toBe("ok");
    expect(ringTone(0.59)).toBe("ok");
    expect(ringTone(0.6)).toBe("warn");
    expect(ringTone(0.84)).toBe("warn");
    expect(ringTone(0.85)).toBe("full");
    expect(ringTone(1)).toBe("full");
  });
});
