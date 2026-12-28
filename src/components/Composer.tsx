import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Attachment, ModelInfo, PermissionMode, SlashCommand, Status } from "../claude/useClaude";
import { accountName, currentAccount, type Account } from "../accounts";
import { ContextRing } from "./ContextRing";
import { contextMax } from "./contextText";
import { Chip } from "./Chip";
import { effortLabel, effortLevels, effortOptions, fastOffText, modelInfo } from "./effort";
import { IMAGE_MAX_COUNT, IMAGE_TYPES, imageProblem, readImage } from "./images";
import { matchCommands, slashAt } from "./slash";

/** Used until the CLI sends its own list. */
const FALLBACK_MODELS = [
  { value: "", label: "Default model" },
  { value: "opus", label: "Opus" },
  { value: "sonnet", label: "Sonnet" },
  { value: "haiku", label: "Haiku" },
];

/** Menu options from the CLI's model list: its main models first, older ones under "More models". */
/** Chip label: "Default (recommended)" -> "Default". The menu keeps the full text. */
export function shortRec(label: string): string {
  return label.replace(/\s*\(recommended\)\s*$/i, "");
}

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
export const MODES: { value: PermissionMode; label: string; description: string; danger?: boolean }[] = [
  { value: "default", label: "Ask before edits", description: "Asks before every edit and command." },
  { value: "acceptEdits", label: "Accept edits", description: "Edits files without asking. Still asks for commands." },
  { value: "plan", label: "Plan mode", description: "Reads and plans only. Changes nothing." },
  { value: "bypassPermissions", label: "Allow everything", description: "Edits and runs commands without asking. Only for projects you trust.", danger: true },
];

/** Shift+Tab: the next mode in the list, wrapping around. */
export const nextMode = (m: PermissionMode): PermissionMode => MODES[(MODES.findIndex((x) => x.value === m) + 1) % MODES.length].value;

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
  /** contextTokens was counted from a saved chat and not yet confirmed by Claude. */
  contextEstimated?: boolean;
  /** The model's context window; 0 when not known yet. */
  contextWindow?: number;
  onSend: (text: string, images?: Attachment[]) => void;
  onStop: () => void;
  /** While Claude works: Enter adds the message to the queue. */
  onQueue?: (text: string, images: Attachment[]) => void;
  /** While Claude works: Ctrl+Enter stops the turn and sends this message first. */
  onSendNow?: (text: string, images: Attachment[]) => void;
  /** Logins on this PC and the one this project uses ("" = default). */
  accounts?: Account[];
  account?: string;
  onAccount?: (id: string) => void;
  canPickAccount?: boolean;
  /** Text picked in the file view, sent along with the next message. */
  attachment?: { label: string; prefix: string } | null;
  onClearAttachment?: () => void;
  /** Slash commands for the / menu. */
  commands?: SlashCommand[];
  /** Models the CLI offers; the built-in short list is used until it answers. */
  models?: ModelInfo[];
  /** Effort level ("" = the CLI's own setting) and fast mode. Changing them restarts Claude and keeps the chat. */
  effort?: string;
  onEffort?: (e: string) => void;
  fast?: boolean;
  onFast?: (on: boolean) => void;
  /** Fast mode as the CLI reports it. */
  fastMode?: { state: string; reason: string } | null;
}

export { CONTEXT_MAX, contextMax } from "./contextText";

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

export function Composer({ status, model, modelPick, canPickModel, onModel, mode, onMode, mcp = false, onMcp, cwd, contextTokens, contextEstimated = false, contextWindow = 0, onSend, onStop, onQueue, onSendNow, attachment, onClearAttachment, commands = [], models = [], accounts = [], account = "", onAccount, canPickAccount = true, effort = "", onEffort, fast = false, onFast, fastMode = null }: Props) {
  const uid = useId();
  const ctxMax = contextMax(contextTokens, contextWindow);
  const [text, setText] = useState("");
  const [images, setImages] = useState<Attachment[]>([]);
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const pasted = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const shownAccount = currentAccount(accounts, account);
  const [caret, setCaret] = useState(0);
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const loaded = useRef<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const busy = status === "busy";
  // Effort levels and fast mode of the picked model; the chip hides for a model without effort.
  const info = modelInfo(models, modelPick);
  const levels = effortLevels(info);
  const fastOk = info ? info.fast : true;
  const fastOff = fastOffText(fastMode);
  // Shorter chip labels whenever the full row does not fit, so the send button stays in the box.
  // The row's width depends on what is shown (account, context ring, Send now), so measure it.
  const form = useRef<HTMLFormElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  // The bar's left part holds the settings chips and gives up space; the right part (ring, Send now,
  // send) has a fixed size. Levels for the left part: 0 full labels, 1 short labels, 2 icons only.
  // needs[l] is the width the left part needed at level l, so we only step back once it fits again.
  const needs = useRef([0, 0]);
  const [fitLevel, setFitLevel] = useState(0);
  const narrow = fitLevel >= 1;
  const icons = fitLevel >= 2;
  const fit = useCallback(() => {
    const b = bar.current;
    if (!b) return;
    setFitLevel((l) => {
      if (l < 2 && b.scrollWidth > b.clientWidth + 1) {
        needs.current[l] = b.scrollWidth;
        return l + 1;
      }
      if (l > 0 && b.clientWidth >= needs.current[l - 1]) return l - 1;
      return l;
    });
  }, []);
  useLayoutEffect(fit);
  useEffect(() => {
    const el = form.current;
    if (!el) return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);
  const canSend = status === "ready" && (text.trim().length > 0 || images.length > 0);

  /** Attach image files from paste, drop or the + button. Other files are refused with a note. */
  const addImages = async (files: File[]) => {
    const problems: string[] = [];
    const ok: File[] = [];
    for (const f of files) {
      const p = imageProblem(f);
      if (p) problems.push(p);
      else ok.push(f);
    }
    const room = IMAGE_MAX_COUNT - images.length;
    if (ok.length > room) problems.push(`Up to ${IMAGE_MAX_COUNT} images per message.`);
    const read = await Promise.all(
      ok.slice(0, Math.max(0, room)).map((f) => readImage(f, `Pasted ${++pasted.current}`).catch((e) => (problems.push(String(e.message ?? e)), null))),
    );
    const added = read.filter((x): x is Attachment => x !== null);
    if (added.length) setImages((cur) => [...cur, ...added].slice(0, IMAGE_MAX_COUNT));
    setImageNote(problems.length ? problems.join(" ") : null);
  };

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

  const hasContent = text.trim().length > 0 || images.length > 0;
  const queueing = busy && !!onQueue;

  const submit = (now = false) => {
    if (queueing) {
      if (!hasContent) return;
      const msg = (attachment?.prefix ?? "") + text.trim();
      if (now && onSendNow) onSendNow(msg, images);
      else onQueue!(msg, images);
      onClearAttachment?.();
      setText("");
      setImages([]);
      setImageNote(null);
      return;
    }
    if (!canSend) return;
    onSend((attachment?.prefix ?? "") + text.trim(), images);
    onClearAttachment?.();
    setText("");
    setImages([]);
    setImageNote(null);
  };

  return (
    <div className="composer-wrap">
      <form
        ref={form}
        className={`composer${dropping ? " dropping" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setDropping(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDropping(false);
          addImages([...e.dataTransfer.files]);
        }}
      >
        {dropping ? <div className="drop-hint" aria-hidden="true">Drop images to add them</div> : null}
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
        {images.length ? (
          <div className="thumbs">
            {images.map((img, n) => (
              <span key={img.url.length + ":" + n + ":" + img.name} className="thumb" title={img.name}>
                <img src={img.url} alt={img.name} />
                <button type="button" className="thumb-x" aria-label={`Remove ${img.name}`} onClick={() => setImages((cur) => cur.filter((_, i) => i !== n))}>✕</button>
              </span>
            ))}
          </div>
        ) : null}
        {imageNote ? <div className="image-note" role="status">{imageNote}</div> : null}
        <label className="sr" htmlFor={uid}>Message Claude</label>
        <textarea
          id={uid}
          className="prompt"
          ref={ref}
          rows={2}
          value={text}
          placeholder={status === "exited" ? "Claude is not running. Press Try again, or start a new session." : status === "asleep" ? "Waking up…" : queueing ? "Add to the queue…  (Enter to queue, Ctrl+Enter to stop Claude and send this now)" : "Ask Claude…  (Enter to send, Shift+Enter for a new line, / for commands)"}
          disabled={status === "exited" || status === "idle" || status === "asleep"}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            setIndex(0);
            setDismissed(null);
            if (!e.target.value.startsWith("/")) setSlashOff(false);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onPaste={(e) => {
            const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
            if (!files.length) return;
            e.preventDefault();
            addImages(files);
          }}
          onKeyDown={(e) => {
            // Shift+Tab switches the permission mode, as in Claude Code.
            if (e.key === "Tab" && e.shiftKey && !cmdOpen && !menuOpen) {
              e.preventDefault();
              onMode(nextMode(mode));
              return;
            }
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
              submit(e.ctrlKey || e.metaKey);
            }
          }}
        />
        <div className="composer-bar">
          <div className="bar-left" ref={bar}>
          <button type="button" className="chip icon-only" aria-label="Add images" title="Add images (or paste with Ctrl+V, or drop them here)" onClick={() => fileInput.current?.click()} disabled={status === "exited" || status === "idle"}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg>
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={IMAGE_TYPES.join(",")}
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length) addImages(files);
            }}
          />
          {onAccount && accounts.length > 1 && shownAccount ? (
            <Chip
              label="Account"
              value={shownAccount.id}
              options={accounts.map((a) => ({ value: a.id, label: a.email ?? a.dir, description: `${a.plan ? a.plan + " · " : ""}${a.dir}${a.id === "" ? " (default)" : ""}`, group: "Account for this project" }))}
              onChange={onAccount}
              disabled={!canPickAccount}
              wrapClass={icons ? "chip-acct chip-iconish" : "chip-acct"}
              text={
                icons ? (
                  ""
                ) : (
                  <>
                    {narrow && shownAccount.plan ? null : <span className="chip-name">{accountName(shownAccount)}</span>}
                    {shownAccount.plan ? <span className="chip-plan">{shownAccount.plan}</span> : null}
                  </>
                )
              }
              title={`Signed in as ${shownAccount.email ?? "unknown"} (${shownAccount.dir}). Switching starts a new chat.`}
              tone={shownAccount.id ? "accent" : "plain"}
              icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></svg>}
            />
          ) : null}
          <Chip
            label="Model"
            value={modelPick}
            options={modelOptions(models)}
            onChange={onModel}
            disabled={!canPickModel || busy}
            title={model ? `Running: ${model}` : "Model"}
            wrapClass="chip-model"
            text={
              <span className="chip-name">
                {((name: string) => (icons ? name.split(" ")[0] : name))(
                  modelPick === "" && model ? prettyModel(model) : shortRec(modelOptions(models).find((o) => o.value === modelPick)?.label ?? "Model"),
                )}
              </span>
            }
            icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z" /></svg>}
          />
          {onEffort && levels.length ? (
            <Chip
              label="Effort"
              value={levels.includes(effort) ? effort : ""}
              options={effortOptions(levels)}
              onChange={onEffort}
              disabled={busy}
              title="How much Claude thinks. Applies from your next message; the chat stays."
              tone={effort && levels.includes(effort) ? "accent" : "plain"}
              wrapClass={icons ? "chip-iconish" : undefined}
              text={icons ? "" : narrow ? effortLabel(levels.includes(effort) ? effort : "") : <>Effort <span className="chip-v">{effortLabel(levels.includes(effort) ? effort : "")}</span></>}
              icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 9 9h-9z" fill="currentColor" /></svg>}
              footer={
                onFast && fastOk ? (
                  <>
                    <button type="button" role="switch" aria-checked={fast} className={`fast-tog${fast ? " on" : ""}`} onClick={() => onFast(!fast)}>
                      <span className="fast-sw" aria-hidden="true" />
                      <span>
                        <b><span className="bolt">⚡</span> Fast mode</b>
                        <span className="chip-desc">Faster output from the same model. Costs more per token.</span>
                      </span>
                    </button>
                    {fast && fastOff ? <div className="fast-note">{fastOff}</div> : null}
                    <div className="fast-note">Applies from your next message. The chat stays.</div>
                  </>
                ) : (
                  <div className="fast-note">Applies from your next message. The chat stays.</div>
                )
              }
            />
          ) : null}
          {onFast && fastOk && fast ? (
            <button
              type="button"
              className={`chip fast-chip${fastOff ? " off" : ""}`}
              disabled={busy}
              title={fastOff ? `${fastOff} Click to turn fast mode off.` : "Fast mode is on. Click to turn it off."}
              onClick={() => onFast(false)}
            >
              <span className="bolt" aria-hidden="true">⚡</span>
              {narrow ? null : fastOff ? "Fast (off)" : "Fast"}
            </button>
          ) : null}
          <Chip
            label="Permission mode"
            value={mode}
            options={MODES}
            onChange={onMode}
            title="Permission mode (Shift+Tab to switch)"
            wrapClass={icons ? "chip-iconish" : undefined}
            text={icons ? "" : narrow && mode === "bypassPermissions" ? "Allow all" : undefined}
            tone={mode === "bypassPermissions" ? "danger" : mode !== "default" ? "accent" : "plain"}
            icon={
              mode === "bypassPermissions" ? (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>
              ) : (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={mode === "default" ? "var(--ok)" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
              )
            }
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
              wrapClass={icons ? "chip-iconish" : undefined}
              text={icons ? "" : narrow ? (mcp ? "On" : "Off") : undefined}
              icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4" /></svg>}
            />
          ) : null}
          </div>
          <div className="bar-right">
          {contextTokens > 0 ? (
            <ContextRing
              tokens={contextTokens}
              max={ctxMax}
              estimated={contextEstimated}
              fmt={fmtTokens}
              onCompact={status === "ready" ? () => onSend("/compact") : undefined}
            />
          ) : null}
          {queueing && hasContent && onSendNow ? (
            <button type="button" className="chip icon-only send-now" aria-label="Send now" title="Send now: stop Claude and send this message (Ctrl+Enter)" onClick={() => submit(true)}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4l10 8-10 8zM19 5v14" /></svg>
            </button>
          ) : null}
          {queueing && hasContent ? (
            <button type="submit" className="send" aria-label="Add to queue" title="Add to the queue (Enter). Esc stops Claude.">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" /></svg>
            </button>
          ) : busy ? (
            <button type="button" className="send" aria-label="Stop" title="Stop (Esc)" onClick={onStop}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
            </button>
          ) : (
            <button type="submit" className="send" aria-label="Send" disabled={!canSend}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" /></svg>
            </button>
          )}
          </div>
        </div>
      </form>
    </div>
  );
}
