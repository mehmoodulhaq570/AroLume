import { useCallback, useEffect, useReducer, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/* eslint-disable @typescript-eslint/no-explicit-any */

export type ToolStatus = "running" | "done" | "error";

export type Item =
  | { kind: "user"; key: string; text: string }
  | { kind: "text"; key: string; text: string; streaming: boolean }
  | { kind: "thinking"; key: string; text: string; streaming: boolean }
  | {
      kind: "tool";
      key: string;
      toolId: string;
      name: string;
      partialInput: string;
      input: Record<string, any> | null;
      status: ToolStatus;
      result: string | null;
    }
  | { kind: "notice"; key: string; text: string; tone: "info" | "error" };

export type Status = "idle" | "starting" | "ready" | "busy" | "exited";

export interface ClaudeState {
  status: Status;
  gen: number;
  sessionId: string | null;
  model: string | null;
  items: Item[];
  contextTokens: number;
  costUsd: number;
  stderrTail: string[];
  msgId: string | null;
}

const initial: ClaudeState = {
  status: "idle",
  gen: 0,
  sessionId: null,
  model: null,
  items: [],
  contextTokens: 0,
  costUsd: 0,
  stderrTail: [],
  msgId: null,
};

type Action =
  | { type: "starting"; gen: number }
  | { type: "spawned"; gen: number }
  | { type: "events"; events: { gen: number; data: any }[] }
  | { type: "exit"; gen: number }
  | { type: "user"; text: string }
  | { type: "notice"; text: string; tone: "info" | "error" };

let keySeq = 0;
const nextKey = (p: string) => `${p}-${++keySeq}`;

function toolResultText(content: any): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((c) => (c?.type === "text" ? c.text : c?.type === "image" ? "[image]" : ""))
      .join("\n");
  }
  return "";
}

function updateItem(items: Item[], key: string, fn: (it: any) => Item): Item[] {
  const i = items.findIndex((it) => it.key === key);
  if (i < 0) return items;
  const copy = items.slice();
  copy[i] = fn(items[i]);
  return copy;
}

function applyEvent(s: ClaudeState, data: any): ClaudeState {
  switch (data?.type) {
    case "system":
      if (data.subtype === "init") {
        return {
          ...s,
          sessionId: data.session_id ?? s.sessionId,
          model: data.model ?? s.model,
          status: s.status === "starting" ? "ready" : s.status,
        };
      }
      return s;

    case "stream_event": {
      if (data.parent_tool_use_id) return s; // subagent output: shown in a later step
      const ev = data.event;
      if (ev.type === "message_start") {
        const u = ev.message?.usage ?? {};
        const ctx =
          (u.input_tokens ?? 0) +
          (u.cache_creation_input_tokens ?? 0) +
          (u.cache_read_input_tokens ?? 0);
        return { ...s, msgId: ev.message?.id ?? nextKey("msg"), contextTokens: ctx || s.contextTokens };
      }
      const key = `${s.msgId}:${ev.index}`;
      if (ev.type === "content_block_start") {
        const b = ev.content_block;
        if (b.type === "text") {
          return { ...s, items: [...s.items, { kind: "text", key, text: b.text ?? "", streaming: true }] };
        }
        if (b.type === "thinking") {
          return { ...s, items: [...s.items, { kind: "thinking", key, text: "", streaming: true }] };
        }
        if (b.type === "tool_use" || b.type === "server_tool_use") {
          return {
            ...s,
            items: [
              ...s.items,
              {
                kind: "tool",
                key,
                toolId: b.id,
                name: b.name,
                partialInput: "",
                input: null,
                status: "running",
                result: null,
              },
            ],
          };
        }
        return s;
      }
      if (ev.type === "content_block_delta") {
        const d = ev.delta;
        if (d.type === "text_delta") {
          return { ...s, items: updateItem(s.items, key, (it) => ({ ...it, text: it.text + d.text })) };
        }
        if (d.type === "thinking_delta") {
          return { ...s, items: updateItem(s.items, key, (it) => ({ ...it, text: it.text + d.thinking })) };
        }
        if (d.type === "input_json_delta") {
          return {
            ...s,
            items: updateItem(s.items, key, (it) => ({ ...it, partialInput: it.partialInput + d.partial_json })),
          };
        }
        return s;
      }
      if (ev.type === "content_block_stop") {
        return {
          ...s,
          items: updateItem(s.items, key, (it) => {
            if (it.kind === "tool") {
              let input = it.input;
              try {
                input = it.partialInput ? JSON.parse(it.partialInput) : {};
              } catch {
                /* keep partial */
              }
              return { ...it, input };
            }
            return { ...it, streaming: false };
          }),
        };
      }
      return s;
    }

    case "assistant": {
      // Full message. Use it to make sure tool inputs are complete.
      if (data.parent_tool_use_id) return s;
      let items = s.items;
      for (const b of data.message?.content ?? []) {
        if (b.type === "tool_use") {
          const it = items.find((x) => x.kind === "tool" && x.toolId === b.id);
          if (it) items = updateItem(items, it.key, (x) => ({ ...x, input: b.input }));
        }
      }
      return items === s.items ? s : { ...s, items };
    }

    case "user": {
      if (data.parent_tool_use_id) return s;
      let items = s.items;
      const content = data.message?.content;
      if (!Array.isArray(content)) return s;
      for (const b of content) {
        if (b.type !== "tool_result") continue;
        const it = items.find((x) => x.kind === "tool" && x.toolId === b.tool_use_id);
        if (it) {
          items = updateItem(items, it.key, (x) => ({
            ...x,
            status: b.is_error ? "error" : "done",
            result: toolResultText(b.content),
          }));
        }
      }
      return { ...s, items };
    }

    case "result": {
      const items = s.items.map((it) =>
        it.kind === "tool" && it.status === "running" ? { ...it, status: "error" as const } : it,
      );
      const extra: Item[] =
        data.is_error && data.subtype !== "success"
          ? [{ kind: "notice", key: nextKey("n"), text: `Turn ended: ${data.subtype}`, tone: "error" }]
          : data.is_error && data.result
            ? [{ kind: "notice", key: nextKey("n"), text: String(data.result), tone: "error" }]
            : [];
      return {
        ...s,
        status: "ready",
        costUsd: s.costUsd + (data.total_cost_usd ?? 0),
        sessionId: data.session_id ?? s.sessionId,
        items: [...items, ...extra],
      };
    }

    case "_stderr":
      return { ...s, stderrTail: [...s.stderrTail, data.text].slice(-8) };

    default:
      return s;
  }
}

function reducer(s: ClaudeState, a: Action): ClaudeState {
  switch (a.type) {
    case "starting":
      return { ...initial, status: "starting", gen: a.gen };
    case "spawned":
      // The CLI sends its init event only after the first message, so the
      // session is ready as soon as the process is running.
      return a.gen === s.gen && s.status === "starting" ? { ...s, status: "ready" } : s;
    case "events": {
      let next = s;
      for (const e of a.events) if (e.gen === s.gen) next = applyEvent(next, e.data);
      return next;
    }
    case "exit": {
      if (a.gen !== s.gen) return s;
      const tail = s.stderrTail.filter((l) => l.trim()).join("\n");
      return {
        ...s,
        status: "exited",
        items: [
          ...s.items,
          {
            kind: "notice",
            key: nextKey("n"),
            text: tail ? `Claude stopped.\n${tail}` : "Claude stopped. Start a new session to continue.",
            tone: tail ? "error" : "info",
          },
        ],
      };
    }
    case "user":
      return {
        ...s,
        status: "busy",
        items: [...s.items, { kind: "user", key: nextKey("u"), text: a.text }],
      };
    case "notice":
      return { ...s, items: [...s.items, { kind: "notice", key: nextKey("n"), text: a.text, tone: a.tone }] };
  }
}

/** Owns one Claude Code session and turns its stream-json events into chat items. */
export function useClaude() {
  const [state, dispatch] = useReducer(reducer, initial);
  const queue = useRef<{ gen: number; data: any }[]>([]);
  const frame = useRef<number | null>(null);
  const genRef = useRef(0);

  useEffect(() => {
    // Batch events per animation frame so fast token streams don't re-render per token.
    const flush = () => {
      frame.current = null;
      const events = queue.current;
      queue.current = [];
      if (events.length) dispatch({ type: "events", events });
    };
    const unEvent = listen<{ gen: number; data: any }>("claude://event", (e) => {
      queue.current.push(e.payload);
      if (frame.current === null) frame.current = requestAnimationFrame(flush);
    });
    const unExit = listen<{ gen: number }>("claude://exit", (e) => {
      flush();
      dispatch({ type: "exit", gen: e.payload.gen });
    });
    return () => {
      unEvent.then((f) => f());
      unExit.then((f) => f());
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, []);

  const start = useCallback(async (cwd: string, opts: { model?: string; resume?: string } = {}) => {
    const gen = ++genRef.current;
    dispatch({ type: "starting", gen });
    try {
      await invoke("start_session", { sessionGen: gen, cwd, model: opts.model, resume: opts.resume });
      dispatch({ type: "spawned", gen });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, []);

  const send = useCallback(async (text: string) => {
    dispatch({ type: "user", text });
    try {
      await invoke("send_message", { text });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, []);

  const interrupt = useCallback(async () => {
    try {
      await invoke("interrupt");
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, []);

  return { state, start, send, interrupt };
}
