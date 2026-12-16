import { describe, expect, it } from "vitest";
import { missingHint, splitRecommended } from "./questionText";

describe("splitRecommended", () => {
  it("strips the (Recommended) suffix", () => {
    expect(splitRecommended("Use v2 (Recommended)")).toEqual({ text: "Use v2", recommended: true });
    expect(splitRecommended("Use v2 (recommended) ")).toEqual({ text: "Use v2", recommended: true });
  });
  it("leaves other labels alone", () => {
    expect(splitRecommended("Use v2")).toEqual({ text: "Use v2", recommended: false });
    expect(splitRecommended("(Recommended)")).toEqual({ text: "(Recommended)", recommended: false });
  });
});

describe("missingHint", () => {
  it("names what is missing", () => {
    expect(missingHint([], true)).toBe("");
    expect(missingHint([1], false)).toBe("Pick an answer to send");
    expect(missingHint([2], true)).toBe("Answer question 2 to send");
    expect(missingHint([1, 3], true)).toBe("Answer questions 1 and 3 to send");
    expect(missingHint([1, 2, 4], true)).toBe("Answer questions 1, 2 and 4 to send");
  });
});
