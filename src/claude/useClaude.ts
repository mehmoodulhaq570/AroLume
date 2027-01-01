import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toLimits, type Limit } from "./usage";

/* eslint-disable @typescript-eslint/no-explicit-any */

export type ToolStatus = "running" | "done" | "error" | "denied";

export type Item =
  | { kind: "user"; key: string; text: string; images?: string[] }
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
      /** Data URLs of the images in the result, e.g. from reading a PNG. */
      images?: string[];
      /** Tool calls made by a helper agent this call started (Agent/Task tool). */
      steps?: SubStep[];
      /** Edit/Write result's structuredPatch: the hunks with real line numbers. */
      patch?: any[];
    }
  | { kind: "notice"; key: string; text: string; tone: "info" | "error" };

/** One tool call inside a helper agent's run. */
export interface SubStep {
  id: string;
  name: string;
  input: Record<string, any> | null;
  status: ToolStatus;
  /** Set for a message the helper wrote, rather than a tool it used. */
  text?: string;
}

/** Tool calls and messages in one helper-agent message, as steps. */
function stepsFrom(message: any, status: ToolStatus): SubStep[] {
  const content = message?.content;
  if (!Array.isArray(content)) return [];
  const out: SubStep[] = [];
  content.forEach((b: any, i: number) => {
    if (b?.type === "tool_use" && b.id) out.push({ id: String(b.id), name: String(b.name ?? "Tool"), input: b.input ?? null, status });
    else if (b?.type === "text" && typeof b.text === "string" && b.text.trim())
      out.push({ id: `${message.id ?? nextKey("m")}:${i}`, name: "", input: null, status: "done", text: b.text.trim() });
  });
  return out;
}

/** Mark helper steps done or failed from the tool results in a user message. */
function finishSteps(steps: SubStep[], content: any): SubStep[] {
  if (!Array.isArray(content)) return steps;
  const results = content.filter((b: any) => b?.type === "tool_result");
  if (!results.length) return steps;
  return steps.map((st) => {
    const r = results.find((b: any) => b.tool_use_id === st.id);
    return r ? { ...st, status: r.is_error ? "error" : "done" } : st;
  });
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

export type PermissionMode = "default" | "acceptEdits" | "plan" | "bypassPermissions";

export const isPermissionMode = (m: unknown): m is PermissionMode =>
  m === "default" || m === "acceptEdits" || m === "plan" || m === "bypassPermissions";

/** An image attached to a message: media type and base64 data, plus a data URL to show it. */
export interface Attachment {
  mediaType: string;
  data: string;
  url: string;
  name: string;
}

/** A slash command the CLI accepts, from its command list. */
export interface SlashCommand {
  name: string;
  description: string;
  argumentHint: string;
  aliases: string[];
}

/** Commands that only work in the CLI's own terminal screen. */
const TERMINAL_ONLY = ["doctor", "color", "focus", "reload-plugins"];

export function toCommands(list: any, terminalOnly: string[] = TERMINAL_ONLY): SlashCommand[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((c: any) => typeof c?.name === "string" && c.name && !c.name.startsWith("__") && !terminalOnly.includes(c.name))
    .map((c: any) => ({
      name: c.name,
      description: String(c.menuDescription || c.description || ""),
      argumentHint: String(c.argumentHint || ""),
      aliases: Array.isArray(c.aliases) ? c.aliases.filter((a: any) => typeof a === "string") : [],
    }));
}

/** A model the CLI offers. `value` is passed to --model; "" means the CLI's default. */
export interface ModelInfo {
  value: string;
  label: string;
  description: string;
  /** Older models the CLI keeps out of its main list. */
  more: boolean;
  /** Effort levels the model takes; empty when it has no effort setting. */
  efforts: string[];
  /** The model can run in fast mode. */
  fast: boolean;
}

/** The `models` list of the CLI's initialize answer. */
export function toModels(list: any): ModelInfo[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((m: any) => typeof m?.value === "string" && m.value)
    .map((m: any) => ({
      value: m.value === "default" ? "" : m.value,
      label: String(m.displayName || m.value),
      description: String(m.description || ""),
      more: m.overflow === true,
      efforts: m.supportsEffort === false || !Array.isArray(m.supportedEffortLevels) ? [] : m.supportedEffortLevels.filter((e: any) => typeof e === "string"),
      fast: m.supportsFastMode === true,
    }));
}

/** Context window of the session's model from a result's `modelUsage` (keyed by model id). Helper agents may add other models, so the session's own model wins; else the largest. */
export function contextWindowOf(usage: any, model: string | null): number {
  if (!usage || typeof usage !== "object") return 0;
  const own = model ? usage[model]?.contextWindow : undefined;
  if (typeof own === "number" && own > 0) return own;
  let best = 0;
  for (const u of Object.values<any>(usage)) if (typeof u?.contextWindow === "number" && u.contextWindow > best) best = u.contextWindow;
  return best;
}

/** The structuredPatch of an Edit/Write result. The result object has no tool id, so only use it when the message holds a single tool result. */
function patchOf(result: any, content: any): any[] | undefined {
  const p = result?.structuredPatch;
  if (!Array.isArray(p) || !p.length) return undefined;
  const n = Array.isArray(content) ? content.filter((b: any) => b?.type === "tool_result").length : 0;
  return n === 1 ? p : undefined;
}

/** Text of a CLI tag such as <command-name>, or null. */
const tag = (text: string, name: string) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1] ?? null;

export interface ClaudeState {
  status: Status;
  gen: number;
  sessionId: string | null;
  model: string | null;
  items: Item[];
  contextTokens: number;
  /** contextTokens was counted from the saved chat; Claude hasn't confirmed it yet. */
  contextEstimated: boolean;
  costUsd: number;
  limits: Limit[];
  /** The model's context window from the CLI's last result; 0 until the first turn ends. */
  contextWindow: number;
  stderrTail: string[];
  msgId: string | null;
  pending: PermissionRequest[];
  /** The user pressed Stop/Esc; the next result is a normal stop, not an error. */
  stopping: boolean;
  /** Slash commands for the / menu. */
  commands: SlashCommand[];
  /** Models for the model menu; empty until the CLI answers. */
  models: ModelInfo[];
  /** Fast mode as the CLI reports it ("on", "off", ...) and why it is off; null until it answers. */
  fastMode: { state: string; reason: string } | null;
}

export const initial: ClaudeState = {
  status: "idle",
  gen: 0,
  sessionId: null,
  model: null,
  items: [],
  contextTokens: 0,
  contextEstimated: false,
  costUsd: 0,
  limits: [],
  contextWindow: 0,
  stderrTail: [],
  msgId: null,
  pending: [],
  stopping: false,
  commands: [],
  models: [],
  fastMode: null,
};

export type Action =
  | { type: "starting"; gen: number }
  | { type: "failed"; gen: number; text: string }
  | { type: "spawned"; gen: number }
  | { type: "asleep"; gen: number }
  | { type: "events"; events: { gen: number; data: any }[] }
  | { type: "exit"; gen: number }
  | { type: "user"; text: string; images?: string[] }
  | { type: "answered"; requestId: string; deniedToolId: string | null }
  | { type: "history"; gen: number; items: Item[]; sessionId: string; tokens?: number }
  | { type: "helper"; gen: number; toolId: string; lines: any[] }
  | { type: "notice"; text: string; tone: "info" | "error" }
  | { type: "stopping" }
  | { type: "lists"; commands: SlashCommand[]; models: ModelInfo[]; contextWindow: number };

let keySeq = 0;
const nextKey = (p: string) => `${p}-${++keySeq}`;

function toolResultText(content: any): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((c) => !blockImages([c]).length)
      .map((c) => (c?.type === "text" ? c.text : c?.type === "image" ? "[image]" : ""))
      .join("\n");
  }
  return "";
}

/** Chat items for a stored session. Thinking is left out; tool results are matched by id. */
/** "Conversation compacted (55.6k → 18.1k tokens)". Live events use snake_case, saved lines camelCase. */
export function compactText(meta: any): string {
  const pre = meta?.pre_tokens ?? meta?.preTokens;
  const post = meta?.post_tokens ?? meta?.postTokens;
  const k = (n: number) => `${(n / 1000).toFixed(1)}k`;
  if (typeof pre === "number" && typeof post === "number") return `Conversation compacted (${k(pre)} → ${k(post)} tokens).`;
  if (typeof pre === "number") return `Conversation compacted (was ${k(pre)} tokens).`;
  return "Conversation compacted.";
}

/** Data URLs of the base64 image blocks in a user message or a tool result. */
function blockImages(blocks: any[]): string[] {
  return blocks
    .filter((b) => b?.type === "image" && b.source?.type === "base64" && typeof b.source.data === "string" && typeof b.source.media_type === "string")
    .map((b) => `data:${b.source.media_type};base64,${b.source.data}`);
}

/** Context size of a saved chat: the last reply's input plus its output, or the size after the last /compact. */
export function savedContextTokens(lines: any[]): number {
  let ctx = 0;
  for (const l of lines) {
    if (l?.isSidechain) continue;
    if (l?.type === "assistant" && l.message?.usage) {
      const u = l.message.usage;
      const n = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0);
      if (n > 0) ctx = n;
    } else if (l?.type === "system" && l.subtype === "compact_boundary") {
      const meta = l.compact_metadata ?? l.compactMetadata;
      const post = meta?.post_tokens ?? meta?.postTokens;
      if (typeof post === "number") ctx = post;
    }
  }
  return ctx;
}

export function historyItems(lines: any[]): Item[] {
  const items: Item[] = [];
  const tools = new Map<string, Extract<Item, { kind: "tool" }>>();
  // A prompt stopped before Claude answered is stored only as a queue entry, not as a user line.
  let queued: string | null = null;
  for (const line of lines) {
    if (line?.type === "system" && line.subtype === "compact_boundary") {
      items.push({ kind: "notice", key: nextKey("n"), text: compactText(line.compactMetadata), tone: "info" });
      continue;
    }
    if (line?.type === "system") {
      const out = typeof line.content === "string" ? (tag(line.content, "local-command-stdout") ?? tag(line.content, "local-command-stderr")) : null;
      if (out?.trim()) items.push({ kind: "text", key: nextKey("t"), text: out.trim(), streaming: false });
      continue;
    }
    if (line?.type === "queue-operation") {
      if (line.operation === "enqueue" && typeof line.content === "string" && line.content.trim()) queued = line.content.trim();
      continue;
    }
    const content = line?.message?.content;
    // A helper agent's lines (added after the main ones): steps under its Agent call.
    if (line?.parent_tool_use_id) {
      const t = tools.get(String(line.parent_tool_use_id));
      if (t && line.type === "assistant") {
        const add = stepsFrom(line.message, "done").filter((x) => !t.steps?.some((y) => y.id === x.id));
        t.steps = [...(t.steps ?? []), ...add];
      } else if (t?.steps && line.type === "user") t.steps = finishSteps(t.steps, content);
      continue;
    }
    const blocks: any[] = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
    // Images the user attached sit next to the prompt's text in the same message.
    const images = line?.type === "user" ? blockImages(blocks) : [];
    if (images.length && !blocks.some((b) => b?.type === "text" && typeof b.text === "string" && b.text.trim())) {
      queued = null;
      items.push({ kind: "user", key: nextKey("u"), text: "", images });
      continue;
    }
    for (const b of blocks) {
      if (b?.type === "thinking" && line.type === "assistant") {
        if (typeof b.thinking === "string" && b.thinking.trim()) items.push({ kind: "thinking", key: nextKey("th"), text: b.thinking, streaming: false });
        continue;
      }
      if (b?.type === "text" && typeof b.text === "string" && b.text.trim()) {
        if (line.type === "user") {
          const text = b.text.trim();
          const cmd = tag(text, "command-name");
          if (cmd) {
            const args = tag(text, "command-args")?.trim();
            items.push({ kind: "user", key: nextKey("u"), text: args ? `${cmd} ${args}` : cmd });
            queued = null;
            continue;
          }
          if (text.startsWith("<")) continue;
          if (text.startsWith("[Request interrupted by user")) {
            if (queued) items.push({ kind: "user", key: nextKey("u"), text: queued });
            queued = null;
            items.push({ kind: "notice", key: nextKey("n"), text: "Stopped.", tone: "info" });
            continue;
          }
          queued = null;
          items.push(images.length ? { kind: "user", key: nextKey("u"), text, images } : { kind: "user", key: nextKey("u"), text });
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
          if (Array.isArray(b.content)) t.images = blockImages(b.content);
          if (b.is_error) t.status = "error";
          const patch = patchOf(line.toolUseResult, content);
          if (patch) t.patch = patch;
        }
      }
    }
  }
  // The CLI saves the compact marker before the "/compact" line; show the command first.
  for (let i = 0; i + 1 < items.length; i++) {
    const a = items[i], b = items[i + 1];
    if (a.kind === "notice" && a.text.startsWith("Conversation compacted") && b.kind === "user" && b.text.startsWith("/compact")) [items[i], items[i + 1]] = [b, a];
  }
  return items;
}

/** A helper agent called tools or wrote a message: list it under the Agent/Task call that started it. */
function addSubSteps(s: ClaudeState, parentId: string, message: any): ClaudeState {
  const add = stepsFrom(message, "running");
  if (!add.length) return s;
  const parent = s.items.find((x) => x.kind === "tool" && x.toolId === parentId);
  if (!parent) return s;
  return {
    ...s,
    items: updateItem(s.items, parent.key, (it) => {
      const steps: SubStep[] = it.steps ? it.steps.slice() : [];
      for (const st of add) if (!steps.some((x) => x.id === st.id)) steps.push(st);
      return { ...it, steps };
    }),
  };
}

/** A helper agent's tool finished: mark its step done or failed. */
function finishSubSteps(s: ClaudeState, parentId: string, content: any): ClaudeState {
  const parent = s.items.find((x) => x.kind === "tool" && x.toolId === parentId);
  if (!parent || parent.kind !== "tool" || !parent.steps) return s;
  const steps = finishSteps(parent.steps, content);
  return steps === parent.steps ? s : { ...s, items: updateItem(s.items, parent.key, (it) => ({ ...it, steps })) };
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
    case "control_response": {
      if (data.response?.request_id === "usage")
        return data.response.subtype === "success" ? { ...s, limits: toLimits(data.response.response) } : s;
      const list = data.response?.response?.commands;
      const models = toModels(data.response?.response?.models);
      if (!Array.isArray(list)) return s;
      const r = data.response.response;
      const fastMode = typeof r.fast_mode_state === "string" ? { state: r.fast_mode_state, reason: String(r.fast_mode_disabled_reason ?? "") } : s.fastMode;
      return { ...s, commands: toCommands(list), models: models.length ? models : s.models, fastMode };
    }

    case "system":
      if (data.subtype === "commands_changed" && Array.isArray(data.commands)) return { ...s, commands: toCommands(data.commands) };
      if (data.subtype === "compact_boundary") {
        const meta = data.compact_metadata ?? data.compactMetadata;
        const post = meta?.post_tokens ?? meta?.postTokens;
        return {
          ...s,
          items: [...s.items, { kind: "notice", key: nextKey("n"), text: compactText(meta), tone: "info" }],
          contextTokens: typeof post === "number" ? post : s.contextTokens,
          contextEstimated: false,
        };
      }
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
        return { ...s, msgId: ev.message?.id ?? nextKey("msg"), contextTokens: ctx || s.contextTokens, contextEstimated: ctx ? false : s.contextEstimated };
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
      if (data.parent_tool_use_id) return addSubSteps(s, data.parent_tool_use_id, data.message);
      // Output of a command such as /context: the CLI makes it up, so it never streams.
      if (data.message?.model === "<synthetic>") {
        const text = (data.message?.content ?? [])
          .filter((b: any) => b?.type === "text" && typeof b.text === "string")
          .map((b: any) => b.text)
          .join("\n\n")
          .trim();
        return text ? { ...s, items: [...s.items, { kind: "text", key: nextKey("t"), text, streaming: false }] } : s;
      }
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
          const patch = patchOf(data.tool_use_result ?? data.toolUseResult, content);
          items = updateItem(items, it.key, (x) => ({
            ...x,
            status: x.status === "denied" ? "denied" : b.is_error ? "error" : "done",
            result: toolResultText(b.content),
            images: Array.isArray(b.content) ? blockImages(b.content) : undefined,
            ...(patch ? { patch } : {}),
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
        contextWindow: contextWindowOf(data.modelUsage, s.model) || s.contextWindow,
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
      // The command list is the same for a new session in the same folder: keep it until the new one comes.
      // The window is a property of the model and current models share it, so keep it until the next result says otherwise.
      return { ...initial, status: "starting", gen: a.gen, commands: s.commands, models: s.models, contextWindow: s.contextWindow };
    case "asleep":
      return { ...s, status: "asleep", gen: a.gen, pending: [], msgId: null };
    case "helper": {
      // The helper's saved messages, read once its Agent call is done. Adds what live events missed.
      if (a.gen !== s.gen) return s;
      const parent = s.items.find((x) => x.kind === "tool" && x.toolId === a.toolId);
      if (!parent || parent.kind !== "tool") return s;
      let steps = parent.steps ?? [];
      for (const line of a.lines) {
        if (line?.type === "assistant") steps = [...steps, ...stepsFrom(line.message, "done").filter((x) => !steps.some((y) => y.id === x.id))];
        else if (line?.type === "user") steps = finishSteps(steps, line.message?.content);
      }
      return { ...s, items: updateItem(s.items, parent.key, (it) => ({ ...it, steps })) };
    }
    case "history":
      return a.gen === s.gen ? { ...s, items: a.items, sessionId: a.sessionId, contextTokens: a.tokens ?? s.contextTokens, contextEstimated: !!a.tokens } : s;
    case "spawned":
      // The CLI sends its init event only after the first message, so the
      // session is ready as soon as the process is running.
      return a.gen === s.gen && s.status === "starting" ? { ...s, status: "ready" } : s;
    case "failed":
      // Claude could not be started, so no exit event follows. Leave "starting", or the chat waits forever.
      return a.gen === s.gen ? { ...s, status: "exited", pending: [], items: [...s.items, { kind: "notice", key: nextKey("n"), text: a.text, tone: "error" }] } : s;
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
        items: [...s.items, a.images?.length ? { kind: "user", key: nextKey("u"), text: a.text, images: a.images } : { kind: "user", key: nextKey("u"), text: a.text }],
      };
    case "answered": {
      const pending = s.pending.filter((p) => p.requestId !== a.requestId);
      const t = a.deniedToolId ? s.items.find((x) => x.kind === "tool" && x.toolId === a.deniedToolId) : undefined;
      const items = t ? updateItem(s.items, t.key, (x) => ({ ...x, status: "denied" })) : s.items;
      return { ...s, pending, items };
    }
    case "notice":
      return { ...s, items: [...s.items, { kind: "notice", key: nextKey("n"), text: a.text, tone: a.tone }] };
    case "lists":
      return { ...s, commands: a.commands, models: a.models, contextWindow: a.contextWindow };
    case "stopping":
      return s.status === "busy" ? { ...s, stopping: true } : s;
  }
}

/** One state per chat, so a chat you left keeps receiving its reply. */
export type Chats = Record<string, ClaudeState>;
export function chatsReducer(s: Chats, x: { key: string; a?: Action }): Chats {
  if (!x.a) {
    const { [x.key]: _gone, ...rest } = s;
    return rest;
  }
  // Late events of a closed chat must not bring it back.
  if (!s[x.key] && x.a.type !== "starting" && x.a.type !== "asleep" && x.a.type !== "notice") return s;
  const next = reducer(s[x.key] ?? initial, x.a);
  return next === s[x.key] ? s : { ...s, [x.key]: next };
}

/** Claude is still replying or waiting for an answer: leaving the chat must not stop it. */
export const isWorking = (s?: ClaudeState) => !!s && (s.status === "busy" || s.pending.length > 0);

/**
 * Owns the Claude Code sessions of one project and turns their stream-json events into chat items.
 * One chat is shown. A chat left while working stays in `background` with its own process.
 */
export function useClaude(project: string) {
  const [chats, dispatchChat] = useReducer(chatsReducer, {});
  // Process keys are "<project>#<n>"; `stop_session` with the bare project id stops them all.
  const [chatKey, setChatKey] = useState(`${project}#0`);
  const keyRef = useRef(chatKey);
  const chatCount = useRef(0);
  const chatsRef = useRef(chats);
  chatsRef.current = chats;
  const state = chats[chatKey] ?? initial;
  const dispatch = useCallback((a: Action, key = keyRef.current) => dispatchChat({ key, a }), []);
  const queue = useRef<{ key: string; gen: number; data: any }[]>([]);
  const frame = useRef<number | null>(null);
  // Start from the clock so a reloaded page never reuses the number of an older process.
  const genRef = useRef(Date.now());
  // Where each chat runs. The login folder ("" = default) is where its history is read from.
  const homes = useRef(new Map<string, { gen: number; cwd: string; account: string }>());

  const close = useCallback(async (key: string) => {
    homes.current.delete(key);
    dispatchChat({ key });
    await invoke("stop_session", { project: key }).catch(() => {});
  }, []);

  /** Show another chat. The one left behind keeps running only if it is working. */
  const show = useCallback((key: string) => {
    const old = keyRef.current;
    if (old === key) return;
    keyRef.current = key;
    setChatKey(key);
    if (!isWorking(chatsRef.current[old])) close(old);
  }, [close]);

  useEffect(() => {
    // Batch events per animation frame so fast token streams don't re-render per token.
    const flush = () => {
      frame.current = null;
      const events = queue.current;
      queue.current = [];
      for (const key of new Set(events.map((e) => e.key))) dispatch({ type: "events", events: events.filter((e) => e.key === key) }, key);
    };
    // The CLI often saves thinking blocks without their text, so keep the text that streams in.
    const trackers = new Map<string, { session: string; message: string; blocks: Map<number, string> }>();
    const keepThinking = (d: any, think: { session: string; message: string; blocks: Map<number, string> }) => {
      if (d?.type === "system" && d.subtype === "init" && d.session_id) think.session = d.session_id;
      if (d?.type !== "stream_event" || d.parent_tool_use_id) return;
      const ev = d.event;
      if (ev?.type === "message_start") {
        think.message = ev.message?.id ?? "";
        think.blocks.clear();
      } else if (ev?.type === "content_block_start" && ev.content_block?.type === "thinking") think.blocks.set(ev.index, ev.content_block.thinking ?? "");
      else if (ev?.type === "content_block_delta" && ev.delta?.type === "thinking_delta" && think.blocks.has(ev.index))
        think.blocks.set(ev.index, think.blocks.get(ev.index) + (ev.delta.thinking ?? ""));
      else if (ev?.type === "content_block_stop" && think.blocks.has(ev.index)) {
        const text = think.blocks.get(ev.index)!;
        think.blocks.delete(ev.index);
        if (text.trim() && think.session && think.message)
          invoke("save_thinking", { session: think.session, message: think.message, text }).catch(() => {});
      }
    };
    // When an Agent call finishes, read its helper's saved messages (live events leave out its text).
    const agents = new Set<string>();
    const watchHelpers = (d: any, gen: number, key: string, session: string) => {
      if (d?.parent_tool_use_id) return;
      const ev = d?.type === "stream_event" ? d.event : null;
      if (ev?.type === "content_block_start" && ev.content_block?.type === "tool_use" && (ev.content_block.name === "Agent" || ev.content_block.name === "Task"))
        agents.add(ev.content_block.id);
      if (d?.type !== "user" || !Array.isArray(d.message?.content)) return;
      for (const b of d.message.content) {
        if (b?.type !== "tool_result" || !agents.has(b.tool_use_id)) continue;
        agents.delete(b.tool_use_id);
        const tool = b.tool_use_id;
        const home = homes.current.get(key);
        if (home && session)
          invoke<any[]>("load_helper", { cwd: home.cwd, session, tool, account: home.account })
            .then((lines) => dispatch({ type: "helper", gen, toolId: tool, lines }, key))
            .catch(() => {});
      }
    };
    // The Rust side shows it only when the window is not in front.
    const alert = (key: string, what: string, detail?: string) => {
      const chat = chatsRef.current[key];
      const first = chat?.items.find((i) => i.kind === "user");
      const cwd = homes.current.get(key)?.cwd ?? "";
      const body = [first?.kind === "user" ? first.text.slice(0, 60) : "", detail?.slice(0, 120)].filter(Boolean).join("\n");
      invoke("notify", { key, session: chat?.sessionId ?? null, title: `${cwd.split(/[\\/]/).filter(Boolean).pop() ?? "AroLume"} ${what}`, body }).catch(() => {});
    };
    const unEvent = listen<{ project: string; gen: number; data: any }>("claude://event", (e) => {
      const key = e.payload.project;
      if (!key.startsWith(`${project}#`)) return;
      const d = e.payload.data;
      const current = homes.current.get(key)?.gen === e.payload.gen;
      if (current) {
        const think = trackers.get(key) ?? { session: "", message: "", blocks: new Map<number, string>() };
        trackers.set(key, think);
        keepThinking(d, think);
        watchHelpers(d, e.payload.gen, key, think.session);
      }
      if (d?.type === "control_request" && d.request?.subtype !== "can_use_tool" && current) {
        // Never leave the CLI waiting on a request we can't handle.
        invoke("control_response", {
          project: key,
          requestId: d.request_id,
          error: `AroLume does not support "${d.request?.subtype}" yet`,
        }).catch(() => {});
      }
      if (current && d?.type === "result") {
        invoke("get_usage", { project: key }).catch(() => {});
        alert(key, "finished");
      } else if (current && d?.type === "control_request" && d.request?.subtype === "can_use_tool") {
        const { tool_name, display_name, input } = d.request;
        const what = typeof input?.command === "string" ? input.command : typeof input?.file_path === "string" ? input.file_path : "";
        alert(key, "needs you", tool_name === "AskUserQuestion" ? "Claude has a question" : `Permission: ${display_name ?? tool_name} ${what}`.trim());
      }
      queue.current.push({ key, gen: e.payload.gen, data: d });
      if (frame.current === null) frame.current = requestAnimationFrame(flush);
    });
    const unExit = listen<{ project: string; gen: number }>("claude://exit", (e) => {
      if (!e.payload.project.startsWith(`${project}#`)) return;
      flush();
      dispatch({ type: "exit", gen: e.payload.gen }, e.payload.project);
    });
    return () => {
      unEvent.then((f) => f());
      unExit.then((f) => f());
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [project]);

  const start = useCallback(async (cwd: string, opts: { model?: string; resume?: string; mode?: PermissionMode; mcp?: boolean; account?: string; effort?: string; fast?: boolean } = {}) => {
    const account = opts.account ?? "";
    // Chats of another folder are not listed here, so they cannot stay open.
    for (const [k, h] of homes.current) if (k !== keyRef.current && h.cwd !== cwd) close(k);
    const running = opts.resume && Object.keys(chatsRef.current).find((k) => k !== keyRef.current && chatsRef.current[k].sessionId === opts.resume);
    if (running) return show(running);
    const old = chatsRef.current[keyRef.current];
    // A new or different chat gets its own process while this one works. A restart of the same chat replaces it.
    if (isWorking(old) && homes.current.get(keyRef.current)?.cwd === cwd && (!opts.resume || opts.resume !== old?.sessionId)) {
      keyRef.current = `${project}#${++chatCount.current}`;
      setChatKey(keyRef.current);
    }
    const key = keyRef.current;
    const gen = ++genRef.current;
    homes.current.set(key, { gen, cwd, account });
    dispatch({ type: "starting", gen }, key);
    // The command and model lists are the same in the same folder.
    if (old) dispatch({ type: "lists", commands: old.commands, models: old.models, contextWindow: old.contextWindow }, key);
    if (opts.resume) {
      try {
        const lines = await invoke<any[]>("load_session", { cwd, id: opts.resume, account });
        dispatch({ type: "history", gen, items: historyItems(lines), sessionId: opts.resume, tokens: savedContextTokens(lines) }, key);
      } catch (e) {
        dispatch({ type: "notice", text: `Could not load the old messages: ${e}`, tone: "error" }, key);
      }
    }
    // Left or replaced while the history loaded.
    if (homes.current.get(key)?.gen !== gen) return;
    try {
      await invoke("start_session", { project: key, sessionGen: gen, cwd, model: opts.model, resume: opts.resume, permissionMode: opts.mode, mcp: opts.mcp ?? false, account, effort: opts.effort, fast: opts.fast ?? false });
      dispatch({ type: "spawned", gen }, key);
      invoke("list_commands", { project: key }).catch(() => {});
      invoke("get_usage", { project: key }).catch(() => {});
    } catch (e) {
      dispatch({ type: "failed", gen, text: String(e) }, key);
    }
  }, [project, close, show, dispatch]);

  /** Stop the process but keep the chat. The session can be resumed later. */
  const sleep = useCallback(async () => {
    const key = keyRef.current;
    const gen = ++genRef.current;
    const home = homes.current.get(key);
    if (home) home.gen = gen;
    dispatch({ type: "asleep", gen }, key);
    await invoke("stop_session", { project: key }).catch(() => {});
  }, [dispatch]);

  const send = useCallback(async (text: string, images: Attachment[] = [], key = keyRef.current) => {
    dispatch({ type: "user", text, images: images.map((i) => i.url) }, key);
    try {
      await invoke("send_message", { project: key, text, images: images.map(({ mediaType, data }) => ({ mediaType, data })) });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" }, key);
    }
  }, [dispatch]);

  const interrupt = useCallback(async () => {
    dispatch({ type: "stopping" });
    try {
      await invoke("interrupt", { project: keyRef.current });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, [dispatch]);

  const setMode = useCallback(async (mode: PermissionMode) => {
    try {
      await invoke("set_permission_mode", { project: keyRef.current, mode });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, [dispatch]);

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
      await invoke("control_response", { project: keyRef.current, requestId: req.requestId, response });
    } catch (e) {
      dispatch({ type: "notice", text: String(e), tone: "error" });
    }
  }, [dispatch]);

  const notice = useCallback((text: string, tone: "info" | "error" = "info") => dispatch({ type: "notice", text, tone }), [dispatch]);

  const background = Object.entries(chats)
    .filter(([k]) => k !== chatKey)
    .map(([key, s]) => ({ key, state: s }));

  return { state, chatKey, background, show, close, start, sleep, send, interrupt, respond, setMode, notice };
}
