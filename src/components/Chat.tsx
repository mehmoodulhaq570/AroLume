import { useEffect, useRef, useState } from "react";
import type { Item, PermissionDecision, PermissionRequest, Status } from "../claude/useClaude";
import { AppIcon } from "./AppIcon";
import { Markdown } from "./Markdown";
import { LOOKUP_TOOLS, ToolGroup, ToolRow, type Tool } from "./ToolRow";
import { PermissionCard } from "./PermissionCard";
import { PlanCard } from "./PlanCard";
import { QuestionCard } from "./QuestionCard";
import { editsByTurn, SummaryCard } from "./SummaryCard";

interface Props {
  items: Item[];
  status: Status;
  pending: PermissionRequest[];
  onAnswer: (req: PermissionRequest, d: PermissionDecision) => void;
  folderName: string;
  cwd: string | null;
  onStarter: (text: string) => void;
  /** False while a file view covers the chat. */
  shown?: boolean;
  /** Opens the Changes panel from a reply's summary card. */
  onOpenChanges?: () => void;
  /** Size of a resumed chat, counted from disk; 0 hides the notice. */
  resumedTokens?: number;
  onCompact?: () => void;
  onNewChat?: () => void;
  /** Start Claude again after it stopped or could not start. */
  onRetry?: () => Promise<void>;
}

const STARTERS = [
  { title: "Explain this project", sub: "Walk through the files and how they fit.", prompt: "Explain this project: what it does, the main files and how they fit together." },
  { title: "Find and fix a bug", sub: "Describe it, Claude tracks it down.", prompt: "I want to find and fix a bug. Ask me what is going wrong, then track it down." },
  { title: "Write tests", sub: "Claude picks what to cover.", prompt: "Look at this project and write tests for the most important code. Tell me your plan first." },
];

function ClaudeLabel() {
  return (
    <div className="claude-label">
      <span className="claude-mark">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5" /><line x1="12" y1="19" x2="20" y2="19" /></svg>
      </span>
      Claude
    </div>
  );
}

/** ExitPlanMode can arrive with no plan text; Claude has just written it to a file under `plans/`. */
export function lastPlanFile(items: Item[]): string {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "tool" && it.name === "Write" && /[\\/]plans[\\/][^\\/]+\.md$/.test(String(it.input?.file_path ?? ""))) {
      return typeof it.input?.content === "string" ? it.input.content : "";
    }
  }
  return "";
}

/** Resumed chats at least this big get a notice about the cost of the next message. */
const BIG_CHAT_TOKENS = 100_000;

export function Chat({ items, status, pending, onAnswer, folderName, cwd, onStarter, shown = true, onOpenChanges, resumedTokens = 0, onCompact, onNewChat, onRetry }: Props) {
  const scroller = useRef<HTMLElement>(null);
  const stick = useRef(true);
  // Scrolled away from the end, and whether more arrived since.
  const [away, setAway] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [bigClosed, setBigClosed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  // Follow new output, unless the user scrolled up to read.
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    stick.current = gap < 80;
    setAway(gap > 200);
    if (gap < 80) setFresh(false);
  };
  // A hidden chat (file view open) can't scroll, so catch up when it is shown again.
  useEffect(() => {
    const el = scroller.current;
    if (el && shown && stick.current) el.scrollTop = el.scrollHeight;
    else if (!stick.current) setFresh(true);
  }, [items, pending, shown, status]); // status: the reply's summary card appears when Claude finishes

  const toEnd = () => {
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    setFresh(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  // End jumps to the latest message, unless the cursor is in text that has content.
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "End" || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      const typing = t instanceof HTMLInputElement || (t instanceof HTMLTextAreaElement && t.value !== "") || t?.isContentEditable;
      if (typing || t?.closest(".term-panel, .fv")) return;
      e.preventDefault();
      toEnd();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown]);

  const last = items[items.length - 1];
  const awaiting = new Set(pending.map((p) => p.toolUseId));
  const waiting = status === "busy" && pending.length === 0 && (!last || last.kind === "user" || (last.kind === "tool" && last.status !== "running"));

  // One block per item; two or more lookups in a row become one line. A "Claude" label opens each reply.
  const blocks: { key: string; label: boolean; node: React.ReactNode }[] = [];
  let afterUser = true;
  // A card after each finished reply that changed files.
  const edits = editsByTurn(items, cwd, status !== "busy");
  const card = (key: string) => {
    const files = edits.get(key);
    if (files) blocks.push({ key: `sum:${key}`, label: false, node: <SummaryCard files={files} onOpenChanges={onOpenChanges} /> });
  };
  for (let i = 0; i < items.length; i++) {
    if (i > 0) card(items[i - 1].key);
    const it = items[i];
    if (it.kind === "user") {
      blocks.push({
        key: it.key,
        label: false,
        node: (
          <div className="bubble">
            {it.images?.length ? (
              <div className="bubble-imgs">
                {it.images.map((src, n) => <img key={n} src={src} alt={`Image ${n + 1}`} />)}
              </div>
            ) : null}
            {it.text}
          </div>
        ),
      });
      afterUser = true;
      continue;
    }
    if (it.kind === "notice") {
      blocks.push({ key: it.key, label: false, node: <div className={`notice notice-${it.tone}`}>{it.text}</div> });
      continue;
    }
    const label = afterUser;
    afterUser = false;
    if (it.kind === "text") {
      blocks.push({ key: it.key, label, node: <Markdown text={it.text} /> });
    } else if (it.kind === "thinking") {
      blocks.push({
        key: it.key,
        label,
        node: (
          <details className="thinking">
            <summary>{it.streaming ? "Thinking…" : "Thought"}</summary>
            <div className="thinking-body">{it.text}</div>
          </details>
        ),
      });
    } else {
      const lookup = (x: Item) => x.kind === "tool" && LOOKUP_TOOLS.has(x.name) && !awaiting.has(x.toolId);
      if (lookup(it)) {
        const run: Tool[] = [it as Tool];
        while (i + 1 < items.length && lookup(items[i + 1])) run.push(items[++i] as Tool);
        if (run.length > 1) {
          blocks.push({ key: run[0].key, label, node: <ToolGroup tools={run} cwd={cwd} /> });
          continue;
        }
      }
      blocks.push({ key: it.key, label, node: <ToolRow tool={it} awaiting={awaiting.has(it.toolId)} cwd={cwd} /> });
    }
  }
  if (last) card(last.key);

  return (
    <div className="chat-box">
    <section className="chat" aria-label="Conversation" ref={scroller} onScroll={onScroll}>
      <div className="chat-inner">
        {items.length === 0 && status !== "starting" ? (
          <div className="empty">
            <div className="empty-logo">
              <AppIcon size={56} />
            </div>
            <h2>What should we work on in {folderName}?</h2>
            <p>Claude can read and change files in this folder. You approve each change.</p>
            <div className="starters">
              {STARTERS.map((s) => (
                <button key={s.title} className="starter" onClick={() => onStarter(s.prompt)}>
                  <span className="starter-title">{s.title}</span>
                  <span className="starter-sub">{s.sub}</span>
                </button>
              ))}
            </div>
            <div className="tips">
              <kbd>Enter</kbd> send · <kbd>Shift+Enter</kbd> new line · <kbd>@</kbd> add a file · <kbd>/</kbd> commands · <kbd>Esc</kbd> stop
            </div>
          </div>
        ) : null}
        {status === "starting" ? <div className="empty"><p>Starting Claude…</p></div> : null}
        {blocks.map((b) => (
          <div key={b.key} className="turn-part">
            {b.label ? <ClaudeLabel /> : null}
            {b.node}
          </div>
        ))}
        {status === "exited" && onRetry ? (
          <div>
            <button type="button" className="perm-btn" disabled={retrying} onClick={() => { setRetrying(true); onRetry().finally(() => setRetrying(false)); }}>
              {retrying ? "Starting…" : "Try again"}
            </button>
          </div>
        ) : null}
        {pending.map((req) => (
          req.toolName === "AskUserQuestion" ? (
            <QuestionCard key={req.requestId} req={req} onAnswer={onAnswer} />
          ) : req.toolName === "ExitPlanMode" ? (
            <PlanCard key={req.requestId} req={req} onAnswer={onAnswer} fallbackPlan={lastPlanFile(items)} />
          ) : (
            <PermissionCard key={req.requestId} req={req} onAnswer={onAnswer} cwd={cwd} />
          )
        ))}
        {waiting ? <div className="working" aria-live="polite">Working…</div> : null}
        {resumedTokens >= BIG_CHAT_TOKENS && !bigClosed && status === "ready" ? (
          <div className="big-chat" role="status">
            <span>
              This chat is about <b>{Math.round(resumedTokens / 1000)}k tokens</b>. Your next message sends all of it to Claude. Nothing has been sent yet.
            </span>
            <span className="big-chat-actions">
              {onCompact ? <button type="button" className="fv-btn" onClick={() => { setBigClosed(true); onCompact(); }}>Compact first (/compact)</button> : null}
              {onNewChat ? <button type="button" className="fv-btn" onClick={onNewChat}>Start a new chat</button> : null}
              <button type="button" className="fv-btn plain" onClick={() => setBigClosed(true)}>Dismiss</button>
            </span>
          </div>
        ) : null}
      </div>
    </section>
    {away ? (
      <button type="button" className="jump" onClick={toEnd} title="Jump to the latest message (End)">
        {fresh ? <span className="jump-dot" aria-hidden="true" /> : null}
        {fresh ? "New messages" : "Latest"}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><polyline points="19 12 12 19 5 12" /></svg>
        <kbd>End</kbd>
      </button>
    ) : null}
    </div>
  );
}
