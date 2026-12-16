import { describe, expect, it } from "vitest";
import { ago, marks, rank } from "./QuickOpen";

describe("rank", () => {
  const files = ["notes/plan.md", "README.md", "docs/setup.md"];
  it("returns the first ones for an empty query", () => {
    expect(rank(files, " ", 2)).toEqual(["notes/plan.md", "README.md"]);
  });
  it("prefers name matches, then shorter paths", () => {
    expect(rank(["a/b/readme.md", "README.md", "src/x.ts"], "read", 5)).toEqual(["README.md", "a/b/readme.md"]);
  });
  it("keeps input order on ties when asked", () => {
    expect(rank(["long/path/a.md", "b.md"], "md", 5, true)).toEqual(["long/path/a.md", "b.md"]);
    expect(rank(["long/path/a.md", "b.md"], "md", 5)).toEqual(["b.md", "long/path/a.md"]);
  });
});

describe("ago", () => {
  const now = 1_000_000_000_000;
  const t = (s: number) => now / 1000 - s;
  it("formats ages", () => {
    expect(ago(t(10), now)).toBe("now");
    expect(ago(t(300), now)).toBe("5m");
    expect(ago(t(3 * 3600), now)).toBe("3h");
    expect(ago(t(2 * 86400), now)).toBe("2d");
    expect(ago(t(14 * 86400), now)).toBe("2w");
    expect(ago(t(60 * 86400), now)).toBe("2mo");
    expect(ago(t(400 * 86400), now)).toBe("1y");
    expect(ago(0, now)).toBe("");
  });
});

describe("marks", () => {
  const m = (f: string, q: string) => [...marks(f, q)].sort((a, b) => a - b);
  it("marks a run in the file name first", () => {
    expect(m("read/readme.md", "read")).toEqual([5, 6, 7, 8]);
  });
  it("falls back to letters in order", () => {
    expect(m("src/App.tsx", "sat")).toEqual([0, 4, 8]);
  });
  it("marks nothing when there is no match or no query", () => {
    expect(m("a.md", "zz")).toEqual([]);
    expect(m("a.md", " ")).toEqual([]);
  });
});
