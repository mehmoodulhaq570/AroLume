import { useCallback, useEffect, useReducer, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/* eslint-disable @typescript-eslint/no-explicit-any */

export type ToolStatus = "running" | "done" | "error" | "denied";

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
      /** Tool calls made by a helper agent this call started (Agent/Task tool). */
      steps?: SubStep[];
    }
  | { kind: "notice"; key: string; text: string; tone: "info" | "error" };

/** One tool call inside a helper agent's run. */
export interface SubStep {
  id: string;
  name: string;
  input: Record<string, any> | null;
  status: ToolStatus;
}

/** "asleep": the process was stopped to save memory; the session can be resumed. */
export type Status = "idle" | "starting" | "ready" | "busy" | "exited" | "asleep";

/** A permission rule change the CLI suggests, e.g. "allow `git status` in this project". */
export type PermissionSuggestion = Record<string, any> & { type: string };

/** The CLI asking whether a tool may run. */
export interface PermissionRequest {
  requestId: string;
  toolName: string;
  displayName: string;
  input: Record<string, any>;
  description: string | null;
  suggestions: PermissionSuggestion[];
  toolUseId: string | null;
}

export type PermissionDecision =
  | { behavior: "allow"; always?: boolean; input?: Record<string, any>; permissions?: PermissionSuggestion[] }
  | { behavior: "deny"; message?: string };

export type PermissionMode = "default" | "acceptEdits" | "plan";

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
  pending: PermissionRequest[];
  /** The user pressed Stop/Esc; the next result is a normal stop, not an error. */
  stopping: boolean;
}

export const initial: ClaudeState = {
  status: "idle",
  gen: 0,
  sessionId: null,
  model: null,
  items: [],
  contextTokens: 0,
  costUsd: 0,
  stderrTail: [],
  msgId: null,
  pending: [],
  stopping: false,
};

export type Action =
  | { type: "starting"; gen: number }
  | { type: "spawned"; gen: number }
  | { type: "asleep"; gen: number }
  | { type: "events"; events: { gen: number; data: any }[] }
  | { type: "exit"; gen: number }
  | { type: "user"; text: string }
  | { type: "answered"; requestId: string; deniedToolId: string | null }
  | { type: "history"; gen: number; items: Item[]; sessionId: string }
  | { type: "notice"; text: string; tone: "info" | "error" }
  | { type: "stopping" };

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

/** Chat items for a stored session. Thinking is left out; tool results are matched by id. */
export function historyItems(lines: any[]): Item[] {
  const items: Item[] = [];
  const tools = new Map<string, Extract<Item, { kind: "tool" }>>();
  // A prompt stopped before Claude answered is stored only as a queue entry, not as a user line.
  let queued: string | null = null;
  for (const line of lines) {
    if (line?.type === "queue-operation") {
      if (line.operation === "enqueue" && typeof line.content === "string" && line.content.trim()) queued = line.content.trim();
      continue;
    }
    const content = line?.message?.content;
    const blocks: any[] = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
    for (const b of blocks) {
      if (b?.type === "text" && typeof b.text === "string" && b.text.trim()) {
        if (line.type === "user") {
          const text = b.text.trim();
          if (text.startsWith("<")) continue;
          if (text.startsWith("[Request interrupted by user")) {
            if (queued) items.push({ kind: "user", key: nextKey("u"), text: queued });
            queued = null;
            items.push({ kind: "notice", key: nextKey("n"), text: "Stopped.", tone: "info" });
            continue;
          }
          queued = null;
          items.push({ kind: "user", key: nextKey("u"), text });
        } else {
          items.push({ kind: "text", key: nextKey("t"), text: b.text, streaming: false });
        }
      } else if (b?.type === "tool_use" && line.type === "assistant") {
        const t: Extract<Item, { kind: "tool" }> = {
          kind: "tool",
          key: nextKey("tool"),
          toolId: String(b.id ?? ""),
          name: String(b.name ?? "Tool"),
          partialInput: "",
          input: b.input ?? null,
          status: "done",
          result: null,
        };
        tools.set(t.toolId, t);
        items.push(t);
      } else if (b?.type === "tool_result") {
        const t = tools.get(String(b.tool_use_id ?? ""));
        if (t) {
          t.result = toolResultText(b.content) || null;
          if (b.is_error) t.status = "error";
        }
      }
    }
  }
  return items;
}

/** A helper agent called tools: list them under the Agent/Task call that started it. */
function addSubSteps(s: ClaudeState, parentId: string, content: any): ClaudeState {
  if (!Array.isArray(content)) return s;
  const uses = content.filter((b: any) => b?.type === "tool_use" && b.id);
  if (!uses.length) return s;
  const parent = s.items.find((x) => x.kind === "tool" && x.toolId === parentId);
  if (!parent) return s;
  return {
    ...s,
    items: updateItem(s.items, parent.key, (it) => {
      const steps: SubStep[] = it.steps ? it.steps.slice() : [];
      for (const b of uses) {
        if (!steps.some((x) => x.id === b.id)) steps.push({ id: String(b.id), name: String(b.name ?? "Tool"), input: b.input ?? null, status: "running" });
      }
      return { ...it, steps };
    }),
  };
}

/** A helper agent's tool finished: mark its step done or failed. */
function finishSubSteps(s: ClaudeState, parentId: string, content: any): ClaudeState {
  if (!Array.isArray(content)) return s;
  const results = content.filter((b: any) => b?.type === "tool_result");
  if (!results.length) return s;
  const parent = s.items.find((x) => x.kind === "tool" && x.toolId === parentId);
  if (!parent || parent.kind !== "tool" || !parent.steps) return s;
  return {
    ...s,
    items: updateItem(s.items, parent.key, (it) => ({
      ...it,
      steps: it.steps.map((st: SubStep) => {
        const r = results.find((b: any) => b.tool_use_id === st.id);
        return r ? { ...st, status: r.is_error ? "error" : "done" } : st;
      }),
    })),
  };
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
      if (data.parent_tool_use_id) return addSubSteps(s, data.parent_tool_use_id, data.message?.content);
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
      if (data.parent_tool_use_id) return finishSubSteps(s, data.parent_tool_use_id, data.message?.content);
      let items = s.items;
      const content = data.message?.content;
      if (!Array.isArray(content)) return s;
      for (const b of content) {
        if (b.type !== "tool_result") continue;
        const it = items.find((x) => x.kind === "tool" && x.toolId === b.tool_use_id);
        if (it) {
          items = updateItem(items, it.key, (x) => ({
            ...x,
            status: x.status === "denied" ? "denied" : b.is_error ? "error" : "done",
            result: toolResultText(b.content),
          }));
        }
      }
      return { ...s, items };
    }

    case "result": {
      // The turn is over, so nothing still runs (e.g. after Stop): mark leftovers as not finished.
      const items = s.items.map((it) => {
        if (it.kind !== "tool") return it;
        const steps = it.steps?.some((x) => x.status === "running")
          ? it.steps.map((x) => (x.status === "running" ? { ...x, status: "error" as const } : x))
          : it.steps;
        return it.status === "running" ? { ...it, status: "error" as const, steps } : steps !== it.steps ? { ...it, steps } : it;
      });
      const extra: Item[] =
        s.stopping
          ? [{ kind: "notice", key: nextKey("n"), text: "Stopped.", tone: "info" }]
          : data.is_error && data.subtype !== "success"
          ? [{ kind: "notice", key: nextKey("n"), text: `Turn ended: ${data.subtype}`, tone: "error" }]
          : data.is_error && data.result
            ? [{ kind: "notice", key: nextKey("n"), text: String(data.result), tone: "error" }]
            : [];
      return {
        ...s,
        status: "ready",
        stopping: false,
        pending: [],
        costUsd: s.costUsd + (data.total_cost_usd ?? 0),
        sessionId: data.session_id ?? s.sessionId,
        items: [...items, ...extra],
      };
    }

    case "control_request": {
      const r = data.request ?? {};
      if (r.subtype !== "can_use_tool") return s; // answered with an error by the listener
      const req: PermissionRequest = {
        requestId: data.request_id,
        toolName: r.tool_name,
        displayName: r.display_name ?? r.tool_name,
        input: r.input ?? {},
        description: r.description ?? null,
        suggestions: Array.isArray(r.permission_suggestions) ? r.permission_suggestions : [],
        toolUseId: r.tool_use_id ?? null,
      };
      return { ...s, pending: [...s.pending, req] };
    }

    case "_stderr":
      return { ...s, stderrTail: [...s.stderrTail, data.text].slice(-8) };

    default:
      return s;
  }
}

export function reducer(s: ClaudeState, a: Action): ClaudeState {
  switch (a.type) {
    case "starting":
      return { ...initial, status: "starting", gen: a.gen };
    case "asleep":
      return { ...s, status: "asleep", gen: a.gen, pending: [], msgId: null };
    case "history":
      return a.gen === s.gen ? { ...s, items: a.items, sessionId: a.sessionId } : s;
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
        pending: [],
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
    case "answered": {
      const pending = s.pending.filter((p) => p.requestId !== a.requestId);
      const t = a.deniedToolId ? s.items.find((x) => x.kind === "tool" && x.toolId === a.deniedToolId) : undefined;
      const items = t ? updateItem(s.items, t.key, (x) => ({ ...x, status: "denied" })) : s.items;
      return { ...s, pending, items };
    }
    case "notice":
      return { ...s, items: [...s.items, { kind: "notice", key: nextKey("n"), text: a.text, tone: a.tone }] };
    case "stopping":
      return s.status === "busy" ? { ...s, stopping: true } : s;
  }
}

/** Owns the Claude Code session of one project and turns its stream-json events into chat items. */
export function useClaude(project: string) {
  const [state, dispatch] = useReducer(reducer, initial);
  const queue = useRef<{ gen: number; data: any }[]>([]);
  const frame = useRef<number | null>(null);
  // Start from the clock so a reloaded page never reuses the number of an older process.
  const genRef = useRef(Date.now());

  useEffect(() => {
    // Batch events per animation frame so fast token streams don't re-render per token.
    const flush = () => {
      frame.current = null;
      const events = queue.current;
      queue.current = [];
      if (events.length) dispatch({ type: "events", events });
    };
    const unEvent = listen<{ project: string; gen: number; data: any }>("claude://event", (e) => {
      if (e.payload.project !== project) return;
      const d = e.payload.data;
      if (d?.type === "control_request" && d.request?.subtype !== "can_use_tool" && e.payload.gen === genRef.current) {
        // Never leave the CLI waiting on a request we can't handle.
        invoke("control_response", {
          project,
          requestId: d.request_id,
          error: `Ember does not support "${d.request?.subtype}" yet`,
        }).catch(() => {});
      }
      queue.current.push(e.payload);
      if (frame.current === null) frame.current = requestAnimationFrame(flush);
    });
    const unExit = listen<{ project: string; gen: number }>("claude://exit", (e) => {
      if (e.payload.project !== project) return;
      flush();
      dispatch({ type: "exit", gen: e.payload.gen });
    });
    return () => {
      unEvent.then((f) => f());
      unExit.then((f) => f());
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [project]);

  const start = useCallback(async (cwd: string, opts: { model?: string; resume?: string; mode?: PermissionMode } = {}) => {
    const gen = ++genRef.current;
    dispatch({ type: "starting", gen });
    if (opts.resume) {
      try {
        const lines = await invoke<any[]>("load_session", { cwd, id: opts.resume });
        dispatch({ type: "history", gen, items: historyItems(lines), sessionId: opts.resume });
      } catch (e) {
        dispatch({ type: "notice", text: `Could not load the old messages: ${e}`, tone: "error" });
      }
    }
    try {
      await invoke("start_session", { project, sessionGen: gen, cwd, model: opts.model, resume: opts.resume, permissionMode: opts.mode });
      dispatch({ type: "spawned", gen });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, [project]);

  /** Stop the process but keep the chat. The session can be resumed later. */
  const sleep = useCallback(async () => {
    dispatch({ type: "asleep", gen: ++genRef.current });
    await invoke("stop_session", { project }).catch(() => {});
  }, [project]);

  const send = useCallback(async (text: string) => {
    dispatch({ type: "user", text });
    try {
      await invoke("send_message", { project, text });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, [project]);

  const interrupt = useCallback(async () => {
    dispatch({ type: "stopping" });
    try {
      await invoke("interrupt", { project });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, [project]);

  const setMode = useCallback(async (mode: PermissionMode) => {
    try {
      await invoke("set_permission_mode", { project, mode });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, [project]);

  /** Answer a permission prompt. "Always" applies the CLI's own suggested rules. */
  const respond = useCallback(async (req: PermissionRequest, decision: PermissionDecision) => {
    dispatch({
      type: "answered",
      requestId: req.requestId,
      deniedToolId: decision.behavior === "deny" ? req.toolUseId : null,
    });
    const response =
      decision.behavior === "allow"
        ? {
            behavior: "allow",
            updatedInput: decision.input ?? req.input,
            ...(decision.permissions
              ? { updatedPermissions: decision.permissions }
              : decision.always && req.suggestions.length
                ? { updatedPermissions: req.suggestions }
                : {}),
          }
        : { behavior: "deny", message: decision.message?.trim() || "The user denied this. Ask how they want to proceed." };
    try {
      await invoke("control_response", { project, requestId: req.requestId, response });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, [project]);

  return { state, start, sleep, send, interrupt, respond, setMode };
}
