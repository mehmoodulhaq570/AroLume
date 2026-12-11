import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ModelInfo, PermissionMode, SlashCommand, Status } from "../claude/useClaude";
import { Chip } from "./Chip";
import { matchCommands, slashAt } from "./slash";

/** Used until the CLI sends its own list. */
const FALLBACK_MODELS = [
  { value: "", label: "Default model" },
  { value: "opus", label: "Opus" },
  { value: "sonnet", label: "Sonnet" },
  { value: "haiku", label: "Haiku" },
];

/** Menu options from the CLI's model list: its main models first, older ones under "More models". */
export function modelOptions(models: ModelInfo[]): { value: string; label: string; description?: string; group?: string }[] {
  if (!models.length) return FALLBACK_MODELS;
  const main = models.filter((m) => !m.more);
  const more = models.filter((m) => m.more);
  return [
    ...main.map((m) => ({ value: m.value, label: m.label, description: m.description || undefined })),
    ...more.map((m) => ({ value: m.value, label: m.label, group: "More models" })),
  ];
}
const MCP_OPTIONS = [
  { value: "off", label: "MCP off", description: "Saves RAM. Claude starts no MCP servers." },
  { value: "on", label: "MCP on", description: "Claude starts your MCP and plugin servers." },
] as const;
const MODES: { value: PermissionMode; label: string }[] = [
  { value: "default", label: "Ask before edits" },
  { value: "acceptEdits", label: "Accept edits" },
  { value: "plan", label: "Plan mode" },
];

/** The @word right before the caret, if any. */
function mentionAt(text: string, caret: number) {
  const m = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
  return m ? { start: caret - m[2].length - 1, query: m[2] } : null;
}

function rank(files: string[], query: string): string[] {
  const q = query.toLowerCase();
  const scored: [number, string][] = [];
  for (const f of files) {
    const l = f.toLowerCase();
    const base = l.slice(l.lastIndexOf("/") + 1);
    const i = l.indexOf(q);
    if (i < 0) continue;
    scored.push([base.startsWith(q) ? 0 : base.includes(q) ? 1 : 2, f]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length);
  return scored.slice(0, 8).map((x) => x[1]);
}

interface Props {
  status: Status;
  model: string | null;
  modelPick: string;
  canPickModel: boolean;
  onModel: (m: string) => void;
  mode: PermissionMode;
  onMode: (m: PermissionMode) => void;
  /** MCP servers for this project. Off saves RAM; changing it restarts Claude and keeps the chat. */
  mcp?: boolean;
  onMcp?: (on: boolean) => void;
  cwd: string | null;
  contextTokens: number;
  /** The model's context window; 0 when not known yet. */
  contextWindow?: number;
  onSend: (text: string) => void;
  onStop: () => void;
  /** Text picked in the file view, sent along with the next message. */
  attachment?: { label: string; prefix: string } | null;
  onClearAttachment?: () => void;
  /** Slash commands for the / menu. */
  commands?: SlashCommand[];
  /** Models the CLI offers; the built-in short list is used until it answers. */
  models?: ModelInfo[];
}

/** Used until the CLI reports the model's real window after the first turn. */
export const CONTEXT_MAX = 200_000;

/** "claude-sonnet-5-5" -> "Sonnet 5.5" */
export function prettyModel(id: string): string {
  const m = /^claude-(?:(\d+)-(\d+)-)?([a-z]+)(?:-(\d+)(?:-(\d+))?)?/.exec(id);
  if (!m) return id;
  const name = m[3][0].toUpperCase() + m[3].slice(1);
  const ver = m[4] ? (m[5] ? `${m[4]}.${m[5]}` : m[4]) : m[1] ? (m[2] ? `${m[1]}.${m[2]}` : m[1]) : "";
  return ver ? `${name} ${ver}` : name;
}

/** 950 -> "950", 18_400 -> "18k", 1_000_000 -> "1M" */
export const fmtTokens = (n: number) =>
  n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);

export function Composer({ status, model, modelPick, canPickModel, onModel, mode, onMode, mcp = false, onMcp, cwd, contextTokens, contextWindow = 0, onSend, onStop, attachment, onClearAttachment, commands = [], models = [] }: Props) {
  const uid = useId();
  const ctxMax = contextWindow || CONTEXT_MAX;
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const loaded = useRef<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const busy = status === "busy";
  const canSend = status === "ready" && text.trim().length > 0;

  // Grow with the text, up to a limit.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 240) + "px";
  }, [text]);

  const mention = mentionAt(text, caret);
  const choices = mention && mention.start !== dismissed ? rank(files, mention.query) : [];
  const menuOpen = choices.length > 0;
  // The / menu: only while the first word of the message is being typed.
  const [slashOff, setSlashOff] = useState(false);
  const slash = slashAt(text, caret);
  const cmdChoices = slash !== null && !slashOff ? matchCommands(commands, slash) : [];
  const cmdOpen = cmdChoices.length > 0;
  const cmdList = useRef<HTMLUListElement>(null);
  useEffect(() => {
    cmdList.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index, cmdOpen]);

  /** Tab fills in the command; Enter also sends it when it takes no arguments. */
  const pickCommand = (c: SlashCommand, send: boolean) => {
    if (send && !c.argumentHint && status === "ready") {
      onSend("/" + c.name);
      setText("");
      setIndex(0);
      return;
    }
    const next = "/" + c.name + " ";
    setText(next);
    setCaret(next.length);
    setIndex(0);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(next.length, next.length);
    });
  };

  // Load the file list the first time @ is typed in a folder.
  if (mention && cwd && loaded.current !== cwd) {
    loaded.current = cwd;
    invoke<string[]>("list_files", { root: cwd }).then(setFiles).catch(() => setFiles([]));
  }

  const pick = (file: string) => {
    if (!mention) return;
    const next = text.slice(0, mention.start) + "@" + file + " " + text.slice(caret);
    const pos = mention.start + file.length + 2;
    setText(next);
    setCaret(pos);
    setIndex(0);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  };

  const submit = () => {
    if (!canSend) return;
    onSend((attachment?.prefix ?? "") + text.trim());
    onClearAttachment?.();
    setText("");
  };

  return (
    <div className="composer-wrap">
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {cmdOpen ? (
          <ul className="mention slash-menu" role="listbox" aria-label="Commands" ref={cmdList}>
            {cmdChoices.map((c, n) => (
              <li
                key={c.name}
                role="option"
                aria-selected={n === index}
                className={n === index ? "on" : ""}
                title={c.description}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pickCommand(c, true);
                }}
              >
                <span className="slash-name">/{c.name}{c.argumentHint ? <span className="slash-hint"> {c.argumentHint}</span> : null}</span>
                <span className="slash-desc">{c.description}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {menuOpen ? (
          <ul className="mention" role="listbox" aria-label="Files">
            {choices.map((f, n) => (
              <li
                key={f}
                role="option"
                aria-selected={n === index}
                className={n === index ? "on" : ""}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(f);
                }}
              >
                <span className="mention-name">{f.slice(f.lastIndexOf("/") + 1)}</span>
                <span className="mention-dir">{f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : ""}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {attachment ? (
          <div className="attach">
            <span className="attach-chip" title="Sent with your next message">
              <span>▤ {attachment.label}</span>
              <button type="button" onClick={onClearAttachment} aria-label="Remove">✕</button>
            </span>
          </div>
        ) : null}
        <label className="sr" htmlFor={uid}>Message Claude</label>
        <textarea
          id={uid}
          className="prompt"
          ref={ref}
          rows={2}
          value={text}
          placeholder={status === "exited" ? "Session ended. Start a new session." : status === "asleep" ? "Waking up…" : "Ask Claude…  (Enter to send, Shift+Enter for a new line, / for commands)"}
          disabled={status === "exited" || status === "idle" || status === "asleep"}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            setIndex(0);
            setDismissed(null);
            if (!e.target.value.startsWith("/")) setSlashOff(false);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (cmdOpen) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => (i + (e.key === "ArrowDown" ? 1 : cmdChoices.length - 1)) % cmdChoices.length);
                return;
              }
              if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
                e.preventDefault();
                pickCommand(cmdChoices[Math.min(index, cmdChoices.length - 1)], e.key === "Enter");
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setSlashOff(true);
                return;
              }
            }
            if (menuOpen) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => (i + (e.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pick(choices[Math.min(index, choices.length - 1)]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setDismissed(mention!.start);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="composer-bar">
          <Chip
            label="Model"
            value={modelPick}
            options={modelOptions(models)}
            onChange={onModel}
            disabled={!canPickModel || busy}
            title={model ? `Running: ${model}` : "Model"}
            text={modelPick === "" && model ? prettyModel(model) : undefined}
            icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z" /></svg>}
          />
          <Chip
            label="Permission mode"
            value={mode}
            options={MODES}
            onChange={onMode}
            tone={mode !== "default" ? "accent" : "plain"}
            icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={mode === "default" ? "var(--ok)" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>}
          />
          {onMcp ? (
            <Chip
              label="MCP servers"
              value={mcp ? "on" : "off"}
              options={[...MCP_OPTIONS]}
              onChange={(v) => onMcp(v === "on")}
              disabled={busy}
              title={mcp ? "MCP servers are on for this project" : "MCP servers are off for this project, which saves RAM"}
              tone={mcp ? "accent" : "plain"}
              icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4" /></svg>}
            />
          ) : null}
          <span className="grow-left" />
          {contextTokens > 0 ? (
            <span className="meter" title={`${contextTokens.toLocaleString()} tokens in context`}>
              <span className="meter-bar"><span className="meter-fill" style={{ width: `${Math.min(100, (contextTokens / ctxMax) * 100)}%` }} /></span>
              {fmtTokens(contextTokens)} / {fmtTokens(ctxMax)}
            </span>
          ) : null}
          {busy ? (
            <button type="button" className="send" aria-label="Stop" title="Stop (Esc)" onClick={onStop}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
            </button>
          ) : (
            <button type="submit" className="send" aria-label="Send" disabled={!canSend}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" /></svg>
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
