import { describe, expect, it } from "vitest";
import { contextMax, ringTone } from "./contextText";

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

describe("contextMax", () => {
  it("uses the real window when known", () => {
    expect(contextMax(300_000, 400_000)).toBe(400_000);
  });
  it("guesses 200k, or 1M once the chat is bigger than 200k", () => {
    expect(contextMax(50_000, 0)).toBe(200_000);
    expect(contextMax(223_000, 0)).toBe(1_000_000);
  });
});
