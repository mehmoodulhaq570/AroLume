import { describe, expect, it } from "vitest";
import { historyItems } from "./useClaude";

const user = (content: unknown) => ({ type: "user", message: { role: "user", content } });
const assistant = (content: unknown[]) => ({ type: "assistant", message: { role: "assistant", content } });

describe("historyItems", () => {
  it("turns user and assistant text into chat items", () => {
    const items = historyItems([user("  Hello  "), assistant([{ type: "text", text: "Hi there" }])]);
    expect(items.map((i) => i.kind)).toEqual(["user", "text"]);
    expect(items[0]).toMatchObject({ kind: "user", text: "Hello" });
    expect(items[1]).toMatchObject({ kind: "text", text: "Hi there", streaming: false });
  });

  it("skips user text that is a CLI tag, and empty text", () => {
    const items = historyItems([user("<command-name>/clear</command-name>"), user("   "), user([{ type: "text", text: "real" }])]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "user", text: "real" });
  });

  it("leaves out thinking blocks", () => {
    const items = historyItems([assistant([{ type: "thinking", thinking: "hmm" }, { type: "text", text: "done" }])]);
    expect(items.map((i) => i.kind)).toEqual(["text"]);
  });

  it("matches tool results to their tool by id", () => {
    const items = historyItems([
      assistant([{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "a.ts" } }]),
      assistant([{ type: "tool_use", id: "t2", name: "Bash", input: { command: "false" } }]),
      user([{ type: "tool_result", tool_use_id: "t1", content: "file text" }]),
      user([{ type: "tool_result", tool_use_id: "t2", content: [{ type: "text", text: "exit 1" }], is_error: true }]),
    ]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ kind: "tool", name: "Read", status: "done", result: "file text", input: { file_path: "a.ts" } });
    expect(items[1]).toMatchObject({ kind: "tool", name: "Bash", status: "error", result: "exit 1" });
  });

  it("ignores a tool result with no matching tool", () => {
    const items = historyItems([user([{ type: "tool_result", tool_use_id: "nope", content: "x" }])]);
    expect(items).toEqual([]);
  });

  it("survives junk lines", () => {
    expect(historyItems([null, {}, { type: "summary" }, { message: { content: 5 } }])).toEqual([]);
  });

  it("gives every item a unique key", () => {
    const items = historyItems([user("a"), user("b"), assistant([{ type: "text", text: "c" }])]);
    expect(new Set(items.map((i) => i.key)).size).toBe(3);
  });
});
