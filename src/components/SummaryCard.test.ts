import { describe, expect, it } from "vitest";
import type { Item } from "../claude/useClaude";
import { editsByTurn } from "./SummaryCard";
import { canDiscard, tabRows, type Change } from "./ChangesPanel";

const user = (key: string): Item => ({ kind: "user", key, text: "hi" });
const text = (key: string): Item => ({ kind: "text", key, text: "done", streaming: false });
const edit = (key: string, file: string, oldS: string, newS: string, status: "done" | "error" = "done"): Item => ({
  kind: "tool", key, toolId: key, name: "Edit", partialInput: "", status, result: null,
  input: { file_path: file, old_string: oldS, new_string: newS },
});

describe("editsByTurn", () => {
  it("puts one card at the end of each reply that edited files", () => {
    const items = [
      user("u1"), edit("e1", "C:\\p\\src\\a.ts", "x", "y"), edit("e2", "C:\\p\\src\\a.ts", "1\n2", "3"), text("t1"),
      user("u2"), text("t2"),
      user("u3"), edit("e3", "C:\\p\\b.md", "a", "b"), text("t3"),
    ];
    const m = editsByTurn(items, "C:\\p", true);
    expect([...m.keys()]).toEqual(["t1", "t3"]);
    expect(m.get("t1")).toEqual([{ path: "src/a.ts", added: 2, removed: 3 }]);
    expect(m.get("t3")).toEqual([{ path: "b.md", added: 1, removed: 1 }]);
  });

  it("waits until Claude is done before showing the last reply's card", () => {
    const items = [user("u1"), edit("e1", "C:\\p\\a.ts", "x", "y")];
    expect(editsByTurn(items, "C:\\p", false).size).toBe(0);
    expect(editsByTurn(items, "C:\\p", true).get("e1")).toHaveLength(1);
  });

  it("skips edits that failed", () => {
    const items = [user("u1"), edit("e1", "C:\\p\\a.ts", "x", "y", "error"), text("t1")];
    expect(editsByTurn(items, "C:\\p", true).size).toBe(0);
  });
});

describe("Changes panel rows", () => {
  const c = (path: string, status: string, staged = false): Change => ({ path, status, staged, added: 0, removed: 0 });

  it("This session shows only files Claude touched", () => {
    const all = [c("a.ts", "M"), c("b.ts", "M"), c("c.ts", "U")];
    expect(tabRows(all, new Set(["b.ts"]), "session").map((x) => x.path)).toEqual(["b.ts"]);
    expect(tabRows(all, new Set(["b.ts"]), "all")).toHaveLength(3);
  });

  it("undo is offered only for files the last commit has", () => {
    expect(canDiscard(c("a", "M"))).toBe(true);
    expect(canDiscard(c("a", "D"))).toBe(true);
    expect(canDiscard(c("a", "U"))).toBe(false);
    expect(canDiscard(c("a", "A"))).toBe(false);
  });
});
