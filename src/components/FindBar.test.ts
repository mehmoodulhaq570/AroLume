import { describe, expect, it } from "vitest";
import { findOffsets } from "./FindBar";

describe("findOffsets", () => {
  it("finds every match, ignoring case", () => {
    expect(findOffsets("Item one, item two, ITEM", "item")).toEqual([0, 10, 20]);
  });

  it("does not count overlapping matches twice", () => {
    expect(findOffsets("aaaa", "aa")).toEqual([0, 2]);
  });

  it("returns nothing for an empty query or no match", () => {
    expect(findOffsets("abc", "")).toEqual([]);
    expect(findOffsets("abc", "x")).toEqual([]);
  });

  it("stops at the limit", () => {
    expect(findOffsets("x".repeat(10), "x", 3)).toEqual([0, 1, 2]);
  });

  it("keeps offsets right after characters whose lower case is longer", () => {
    const text = "İstanbul item";
    const [i] = findOffsets(text, "item");
    expect(text.slice(i, i + 4)).toBe("item");
  });
});
