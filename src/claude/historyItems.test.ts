import { describe, expect, it } from "vitest";
import { compactText, historyItems } from "./useClaude";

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
    const items = historyItems([user("<system-reminder>note</system-reminder>"), user("   "), user([{ type: "text", text: "real" }])]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "user", text: "real" });
  });

  it("keeps the images a prompt was sent with", () => {
    const img = { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } };
    const items = historyItems([user([img, { type: "text", text: "look" }]), user([img])]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ kind: "user", text: "look", images: ["data:image/png;base64,AAAA"] });
    expect(items[1]).toMatchObject({ kind: "user", text: "", images: ["data:image/png;base64,AAAA"] });
  });

  it("does not show an image inside a tool result as a prompt", () => {
    const img = { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } };
    const items = historyItems([user([{ type: "tool_result", tool_use_id: "t1", content: [img] }])]);
    expect(items.filter((i) => i.kind === "user")).toHaveLength(0);
  });

  it("keeps the images in a tool result apart from its text", () => {
    const img = { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } };
    const items = historyItems([
      assistant([{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "a.png" } }]),
      user([{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "a picture" }, img] }]),
    ]);
    expect(items[0]).toMatchObject({ kind: "tool", result: "a picture", images: ["data:image/png;base64,AAAA"] });
  });

  it("shows thinking that has text, and skips thinking stored without it", () => {
    const items = historyItems([
      assistant([{ type: "thinking", thinking: "hmm" }, { type: "text", text: "done" }]),
      assistant([{ type: "thinking", thinking: "", signature: "x" }]),
    ]);
    expect(items.map((i) => i.kind)).toEqual(["thinking", "text"]);
    expect(items[0]).toMatchObject({ text: "hmm", streaming: false });
  });

  it("shows a slash command and its output", () => {
    const items = historyItems([
      user("<command-name>/context</command-name>\n  <command-message>context</command-message>\n  <command-args></command-args>"),
      { type: "system", subtype: "local_command", content: "<local-command-stdout>## Context Usage\n\n8%</local-command-stdout>" },
      user("<command-name>/compact</command-name><command-args>keep the plan</command-args>"),
      { type: "system", subtype: "local_command", content: "<local-command-stdout></local-command-stdout>" },
    ]);
    expect(items.map((i) => [i.kind, (i as any).text])).toEqual([
      ["user", "/context"],
      ["text", "## Context Usage\n\n8%"],
      ["user", "/compact keep the plan"],
    ]);
  });

  it("puts a helper agent's tools and messages under its Agent call", () => {
    const helper = (type: string, content: unknown[], id = "h1") => ({ type, parent_tool_use_id: "agent1", message: { id, content } });
    const items = historyItems([
      assistant([{ type: "tool_use", id: "agent1", name: "Agent", input: { description: "Look" } }]),
      user([{ type: "tool_result", tool_use_id: "agent1", content: "summary" }]),
      helper("assistant", [{ type: "tool_use", id: "s1", name: "Read", input: { file_path: "a.md" } }]),
      helper("user", [{ type: "tool_result", tool_use_id: "s1", content: "nope", is_error: true }]),
      helper("assistant", [{ type: "text", text: "All done." }], "h2"),
      { type: "assistant", parent_tool_use_id: "unknown", message: { content: [{ type: "text", text: "lost" }] } },
    ]);
    expect(items).toHaveLength(1);
    const steps = (items[0] as any).steps;
    expect(steps.map((x: any) => [x.name, x.status, x.text])).toEqual([["Read", "error", undefined], ["", "done", "All done."]]);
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

  it("shows a prompt stopped before Claude answered, then Stopped", () => {
    const queue = (content: string) => ({ type: "queue-operation", operation: "enqueue", content });
    const items = historyItems([queue("Write an essay"), { type: "queue-operation", operation: "dequeue" }, user([{ type: "text", text: "[Request interrupted by user]" }])]);
    expect(items.map((i) => i.kind)).toEqual(["user", "notice"]);
    expect(items[0]).toMatchObject({ text: "Write an essay" });
    expect(items[1]).toMatchObject({ text: "Stopped.", tone: "info" });
  });

  it("does not repeat a queued prompt that was also stored as a user line", () => {
    const queue = { type: "queue-operation", operation: "enqueue", content: "Hi" };
    const items = historyItems([queue, user("Hi"), assistant([{ type: "text", text: "Part" }]), user([{ type: "text", text: "[Request interrupted by user]" }])]);
    expect(items.map((i) => i.kind)).toEqual(["user", "text", "notice"]);
  });

  it("shows a /compact marker as a notice with the token change", () => {
    const boundary = { type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual", preTokens: 55625, postTokens: 18104 } };
    const items = historyItems([user("Hi"), boundary]);
    expect(items[1]).toMatchObject({ kind: "notice", text: "Conversation compacted (55.6k → 18.1k tokens)." });
    const cmd = user("<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args></command-args>");
    const order = historyItems([user("Hi"), boundary, cmd]).map((i) => i.kind);
    expect(order[1]).not.toBe("notice");
    expect(order[order.length - 1]).toBe("notice");
    expect(compactText({ pre_tokens: 9000 })).toBe("Conversation compacted (was 9.0k tokens).");
    expect(compactText(undefined)).toBe("Conversation compacted.");
  });
});
