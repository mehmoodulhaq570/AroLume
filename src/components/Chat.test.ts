import { describe, expect, it } from "vitest";
import type { Item } from "../claude/useClaude";
import { lastPlanFile } from "./Chat";

let n = 0;
const write = (file_path: string, content: unknown): Item => ({
  kind: "tool",
  key: `k${n++}`,
  toolId: `t${n}`,
  name: "Write",
  partialInput: "",
  input: { file_path, content },
  status: "done",
  result: null,
});

describe("lastPlanFile (plan text when ExitPlanMode arrives empty)", () => {
  it("returns the content of the last Write to plans/*.md", () => {
    const items = [write("C:\\Users\\me\\.claude\\plans\\old.md", "old plan"), write("/home/me/.claude/plans/new.md", "new plan")];
    expect(lastPlanFile(items)).toBe("new plan");
  });

  it("ignores Writes to other files, even later ones", () => {
    const items = [write("C:\\x\\plans\\p.md", "the plan"), write("C:\\x\\src\\a.md", "not a plan"), write("C:\\x\\plans\\notes.txt", "no")];
    expect(lastPlanFile(items)).toBe("the plan");
  });

  it("ignores a .md file in a subfolder of plans/", () => {
    expect(lastPlanFile([write("C:\\x\\plans\\sub\\p.md", "nested")])).toBe("");
  });

  it("returns empty text when there is no plan file or no content", () => {
    expect(lastPlanFile([])).toBe("");
    expect(lastPlanFile([write("C:\\x\\plans\\p.md", undefined)])).toBe("");
  });
});
