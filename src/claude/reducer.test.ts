import { describe, expect, it } from "vitest";
import { contextWindowOf, initial, reducer, type ClaudeState, type Item } from "./useClaude";
import { fmtTokens, modelOptions } from "../components/Composer";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Feed CLI events (the stream-json lines) to the reducer, as the app does. */
const feed = (s: ClaudeState, ...events: any[]) => reducer(s, { type: "events", events: events.map((data) => ({ gen: s.gen, data })) });
const stream = (event: any, parent: string | null = null) => ({ type: "stream_event", event, parent_tool_use_id: parent });
const tools = (s: ClaudeState) => s.items.filter((i): i is Extract<Item, { kind: "tool" }> => i.kind === "tool");

/** A started session with one user message sent. */
function busy(): ClaudeState {
  let s = reducer(initial, { type: "starting", gen: 1 });
  s = reducer(s, { type: "spawned", gen: 1 });
  s = reducer(s, { type: "user", text: "hi" });
  return feed(s, stream({ type: "message_start", message: { id: "m1", usage: { input_tokens: 100, cache_read_input_tokens: 50 } } }));
}

describe("reducer: start", () => {
  it("leaves starting when Claude can't start", () => {
    const s = reducer(initial, { type: "starting", gen: 1 });
    const f = reducer(s, { type: "failed", gen: 1, text: "Could not start claude" });
    expect(f.status).toBe("exited");
    expect(f.items).toMatchObject([{ kind: "notice", tone: "error", text: "Could not start claude" }]);
    // A failure of an older start does not touch the one that replaced it.
    expect(reducer(reducer(s, { type: "starting", gen: 2 }), { type: "failed", gen: 1, text: "x" }).status).toBe("starting");
  });
});

describe("reducer: live events", () => {
  it("builds streamed text from deltas", () => {
    let s = busy();
    s = feed(
      s,
      stream({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
      stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hel" } }),
      stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "lo" } }),
      stream({ type: "content_block_stop", index: 0 }),
    );
    const text = s.items.find((i) => i.kind === "text");
    expect(text).toMatchObject({ text: "Hello", streaming: false });
    expect(s.contextTokens).toBe(150);
  });

  it("parses a tool's streamed input and fills in its result", () => {
    let s = busy();
    s = feed(
      s,
      stream({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t1", name: "Read" } }),
      stream({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"file_path":' } }),
      stream({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '"a.md"}' } }),
      stream({ type: "content_block_stop", index: 1 }),
    );
    expect(tools(s)[0]).toMatchObject({ name: "Read", input: { file_path: "a.md" }, status: "running" });
    s = feed(s, { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "line 1\nline 2" }] } });
    expect(tools(s)[0]).toMatchObject({ status: "done", result: "line 1\nline 2" });
  });

  it("keeps the image a tool returned", () => {
    const img = { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } };
    const s = feed(
      busy(),
      stream({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t1", name: "Read" } }),
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [img] }] } },
    );
    expect(tools(s)[0]).toMatchObject({ status: "done", result: "", images: ["data:image/png;base64,AAAA"] });
  });

  it("lists a helper agent's tool calls under the Agent call and marks them done", () => {
    let s = busy();
    s = feed(
      s,
      stream({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "agent1", name: "Agent" } }),
      stream({ type: "content_block_stop", index: 0 }),
      { type: "assistant", parent_tool_use_id: "agent1", message: { content: [{ type: "tool_use", id: "s1", name: "Read", input: { file_path: "README.md" } }] } },
      { type: "assistant", parent_tool_use_id: "agent1", message: { content: [{ type: "tool_use", id: "s2", name: "Grep", input: { pattern: "x" } }] } },
      { type: "user", parent_tool_use_id: "agent1", message: { content: [{ type: "tool_result", tool_use_id: "s1", content: "ok" }] } },
    );
    const agent = tools(s)[0];
    expect(agent.steps?.map((x) => [x.name, x.status])).toEqual([["Read", "done"], ["Grep", "running"]]);
    // The helper's own text and stream events do not become chat items.
    expect(tools(s)).toHaveLength(1);
  });

  it("shows a helper agent's message as a text step", () => {
    let s = busy();
    s = feed(
      s,
      stream({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "agent1", name: "Agent" } }),
      { type: "assistant", parent_tool_use_id: "agent1", message: { id: "h1", content: [{ type: "text", text: "Found it." }] } },
      { type: "assistant", parent_tool_use_id: "agent1", message: { id: "h1", content: [{ type: "text", text: "Found it." }] } },
    );
    expect(tools(s)[0].steps).toEqual([expect.objectContaining({ text: "Found it.", status: "done" })]);
  });

  it("adds the helper's saved messages when its Agent call is done, without repeating steps", () => {
    let s = busy();
    s = feed(
      s,
      stream({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "agent1", name: "Agent" } }),
      { type: "assistant", parent_tool_use_id: "agent1", message: { id: "h1", content: [{ type: "tool_use", id: "s1", name: "Read", input: {} }] } },
    );
    s = reducer(s, {
      type: "helper",
      gen: s.gen,
      toolId: "agent1",
      lines: [
        { type: "assistant", message: { id: "h1", content: [{ type: "tool_use", id: "s1", name: "Read", input: {} }] } },
        { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "s1", content: "ok" }] } },
        { type: "assistant", message: { id: "h2", content: [{ type: "text", text: "Report." }] } },
      ],
    });
    expect(tools(s)[0].steps?.map((x) => [x.name, x.status, x.text])).toEqual([["Read", "done", undefined], ["", "done", "Report."]]);
    // Lines for an older process are dropped.
    expect(reducer(s, { type: "helper", gen: s.gen - 1, toolId: "agent1", lines: [] })).toBe(s);
  });

  it("ignores helper output for an Agent call it does not know", () => {
    const s = busy();
    const next = feed(s, { type: "assistant", parent_tool_use_id: "nope", message: { content: [{ type: "tool_use", id: "s1", name: "Read", input: {} }] } });
    expect(next.items).toEqual(s.items);
  });

  it("closes tools and helper steps that were still running when the turn ends", () => {
    let s = busy();
    s = feed(
      s,
      stream({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "agent1", name: "Agent" } }),
      { type: "assistant", parent_tool_use_id: "agent1", message: { content: [{ type: "tool_use", id: "s1", name: "Read", input: {} }] } },
      { type: "result", subtype: "success", is_error: false },
    );
    expect(tools(s)[0].status).toBe("error");
    expect(tools(s)[0].steps?.[0].status).toBe("error");
    expect(s.status).toBe("ready");
  });

  it("shows Stopped., not an error, after the user pressed Stop", () => {
    let s = reducer(busy(), { type: "stopping" });
    s = feed(s, { type: "result", subtype: "error_during_execution", is_error: true });
    const notes = s.items.filter((i) => i.kind === "notice");
    expect(notes).toEqual([expect.objectContaining({ text: "Stopped.", tone: "info" })]);
    expect(s.stopping).toBe(false);
  });

  it("still reports a real error when the user did not press Stop", () => {
    const s = feed(busy(), { type: "result", subtype: "error_max_turns", is_error: true });
    expect(s.items[s.items.length - 1]).toMatchObject({ kind: "notice", tone: "error", text: "Turn ended: error_max_turns" });
  });

  it("shows the output of a command such as /context, which never streams", () => {
    const s = feed(busy(), { type: "assistant", message: { model: "<synthetic>", content: [{ type: "text", text: "## Context Usage" }] } });
    expect(s.items[s.items.length - 1]).toMatchObject({ kind: "text", text: "## Context Usage", streaming: false });
  });

  it("keeps the command list from the CLI's answer and from later changes", () => {
    let s = feed(busy(), { type: "control_response", response: { subtype: "success", request_id: "cmds-1", response: { commands: [{ name: "compact", description: "Free up context" }, { name: "doctor" }] } } });
    expect(s.commands.map((c) => c.name)).toEqual(["compact"]);
    s = feed(s, { type: "system", subtype: "commands_changed", commands: [{ name: "context" }, { name: "my-skill", argumentHint: "<file>" }] });
    expect(s.commands.map((c) => [c.name, c.argumentHint])).toEqual([["context", ""], ["my-skill", "<file>"]]);
    // A new session in the same folder keeps the list until the new one arrives.
    expect(reducer(s, { type: "starting", gen: 9 }).commands).toHaveLength(2);
  });

  it("keeps the CLI's model list, main models first and older ones under More models", () => {
    const models = [
      { value: "default", displayName: "Default (recommended)", description: "Opus 5.5 · Best for everyday tasks" },
      { value: "fable", displayName: "Fable 5.2", description: "For your toughest challenges" },
      { value: "claude-opus-4-8", displayName: "Opus 4.8", description: "Older", overflow: true },
    ];
    const s = feed(busy(), { type: "control_response", response: { subtype: "success", request_id: "cmds-1", response: { commands: [], models } } });
    expect(s.models.map((m) => [m.value, m.label, m.more])).toEqual([["", "Default (recommended)", false], ["fable", "Fable 5.2", false], ["claude-opus-4-8", "Opus 4.8", true]]);
    expect(reducer(s, { type: "starting", gen: 9 }).models).toHaveLength(3);
    const opts = modelOptions(s.models);
    expect(opts[1]).toEqual({ value: "fable", label: "Fable 5.2", description: "For your toughest challenges" });
    expect(opts[2]).toEqual({ value: "claude-opus-4-8", label: "Opus 4.8", group: "More models" });
    expect(modelOptions([]).map((o) => o.label)).toEqual(["Default model", "Opus", "Sonnet", "Haiku"]);
  });

  it("takes the context window from the result, preferring the session's own model", () => {
    const usage = { "claude-haiku-5-5": { contextWindow: 200_000 }, "claude-opus-5-5": { contextWindow: 1_000_000 } };
    expect(contextWindowOf(usage, "claude-haiku-5-5")).toBe(200_000);
    expect(contextWindowOf(usage, null)).toBe(1_000_000);
    expect(contextWindowOf(undefined, "x")).toBe(0);
    const s = feed(busy(), { type: "result", subtype: "success", modelUsage: usage });
    expect(s.contextWindow).toBe(1_000_000);
    expect(fmtTokens(1_000_000)).toBe("1M");
    expect(fmtTokens(18_400)).toBe("18k");
  });

  it("drops events from an older process", () => {
    const s = busy();
    const next = reducer(s, { type: "events", events: [{ gen: s.gen - 1, data: { type: "result", subtype: "success", is_error: false } }] });
    expect(next.status).toBe("busy");
  });
});
