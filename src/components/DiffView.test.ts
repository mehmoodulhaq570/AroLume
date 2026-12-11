import { describe, expect, it } from "vitest";
import { diffCounts, patchHunks, relPath, toHunks } from "./DiffView";

const kinds = (h: { lines: { kind: string }[] }) => h.lines.map((l) => l.kind);

describe("patchHunks", () => {
  it("numbers lines from Claude Code's structuredPatch", () => {
    const [h] = patchHunks([{ oldStart: 4, oldLines: 3, newStart: 4, newLines: 3, lines: [" ## One", "-Some text.", "+Changed.", " end", "\\ No newline at end of file"] }])!;
    expect(h.lines.map((l) => [l.kind, l.n, l.text])).toEqual([["ctx", 4, "## One"], ["del", 5, "Some text."], ["add", 5, "Changed."], ["ctx", 6, "end"]]);
    expect([h.added, h.removed]).toEqual([1, 1]);
    expect(patchHunks(undefined)).toBeNull();
    expect(patchHunks([])).toBeNull();
  });
});

describe("toHunks", () => {
  it("returns null for tools that do not edit", () => {
    expect(toHunks("Read", { file_path: "a" })).toBeNull();
    expect(toHunks("Edit", null)).toBeNull();
  });

  it("diffs a one-line Edit", () => {
    const [h] = toHunks("Edit", { old_string: "a", new_string: "b" })!;
    expect(h.lines).toEqual([
      { kind: "del", text: "a" },
      { kind: "add", text: "b", n: undefined },
    ]);
    expect([h.added, h.removed]).toEqual([1, 1]);
  });

  it("trims shared lines and keeps two lines of context with gaps", () => {
    const old = ["1", "2", "3", "4", "x", "5", "6", "7", "8"].join("\n");
    const now = ["1", "2", "3", "4", "y", "5", "6", "7", "8"].join("\n");
    const [h] = toHunks("Edit", { old_string: old, new_string: now })!;
    expect(kinds(h)).toEqual(["gap", "ctx", "ctx", "del", "add", "ctx", "ctx", "gap"]);
    expect(h.lines.filter((l) => l.kind === "ctx").map((l) => l.text)).toEqual(["3", "4", "5", "6"]);
  });

  it("numbers the lines of a new file and adds no empty line for the final newline", () => {
    const [h] = toHunks("Write", { content: "a\nb\n" })!;
    expect(h.lines).toEqual([
      { kind: "add", text: "a", n: 1 },
      { kind: "add", text: "b", n: 2 },
    ]);
    expect([h.added, h.removed]).toEqual([2, 0]);
  });

  it("gives one hunk per MultiEdit edit, and counts them together", () => {
    const hunks = toHunks("MultiEdit", {
      edits: [
        { old_string: "a", new_string: "b" },
        { old_string: "c", new_string: "c\nd" },
      ],
    })!;
    expect(hunks).toHaveLength(2);
    expect(kinds(hunks[1])).toEqual(["ctx", "add"]);
    expect(diffCounts(hunks)).toEqual({ added: 2, removed: 1 });
  });

  it("treats a missing new_string as deleting the text", () => {
    const [h] = toHunks("Edit", { old_string: "gone" })!;
    expect([h.added, h.removed]).toEqual([0, 1]);
  });
});

describe("relPath", () => {
  it("makes paths inside the project relative, with forward slashes", () => {
    expect(relPath("C:\\proj\\src\\a.ts", "C:\\proj")).toBe("src/a.ts");
    expect(relPath("C:/proj/src/a.ts", "C:\\proj\\")).toBe("src/a.ts");
  });

  it("ignores case of the drive and folder, as Windows does", () => {
    expect(relPath("c:\\PROJ\\a.ts", "C:\\proj")).toBe("a.ts");
  });

  it("leaves paths outside the project, or a look-alike folder, unchanged", () => {
    expect(relPath("C:\\other\\a.ts", "C:\\proj")).toBe("C:\\other\\a.ts");
    expect(relPath("C:\\project2\\a.ts", "C:\\proj")).toBe("C:\\project2\\a.ts");
    expect(relPath("a.ts", null)).toBe("a.ts");
  });
});
