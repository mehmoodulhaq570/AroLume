import { useEffect, useRef } from "react";
import type { Item, PermissionDecision, PermissionRequest, Status } from "../claude/useClaude";
import { Markdown } from "./Markdown";
import { ToolRow } from "./ToolRow";
import { PermissionCard } from "./PermissionCard";
import { PlanCard } from "./PlanCard";
import { QuestionCard } from "./QuestionCard";

interface Props {
  items: Item[];
  status: Status;
  pending: PermissionRequest[];
  onAnswer: (req: PermissionRequest, d: PermissionDecision) => void;
}

/** ExitPlanMode can arrive with no plan text; Claude has just written it to a file under `plans/`. */
function lastPlanFile(items: Item[]): string {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "tool" && it.name === "Write" && /[\\/]plans[\\/][^\\/]+\.md$/.test(String(it.input?.file_path ?? ""))) {
      return typeof it.input?.content === "string" ? it.input.content : "";
    }
  }
  return "";
}

export function Chat({ items, status, pending, onAnswer }: Props) {
  const scroller = useRef<HTMLElement>(null);
  const stick = useRef(true);

  // Follow new output, unless the user scrolled up to read.
  const onScroll = () => {
    const el = scroller.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [items, pending]);

  const last = items[items.length - 1];
  const awaiting = new Set(pending.map((p) => p.toolUseId));
  const waiting = status === "busy" && pending.length === 0 && (!last || last.kind === "user" || (last.kind === "tool" && last.status !== "running"));

  return (
    <section className="chat" aria-label="Conversation" ref={scroller} onScroll={onScroll}>
      <div className="chat-inner">
        {items.length === 0 && status !== "starting" ? (
          <div className="empty">
            <h2>What should we work on?</h2>
            <p>Claude can read and change files in this folder.</p>
          </div>
        ) : null}
        {status === "starting" ? <div className="empty"><p>Starting Claude…</p></div> : null}
        {items.map((it) => {
          switch (it.kind) {
            case "user":
              return <div key={it.key} className="bubble">{it.text}</div>;
            case "text":
              return <Markdown key={it.key} text={it.text} />;
            case "thinking":
              return (
                <details key={it.key} className="thinking">
                  <summary>{it.streaming ? "Thinking…" : "Thought"}</summary>
                  <div className="thinking-body">{it.text}</div>
                </details>
              );
            case "tool":
              return <ToolRow key={it.key} tool={it} awaiting={awaiting.has(it.toolId)} />;
            case "notice":
              return <div key={it.key} className={`notice notice-${it.tone}`}>{it.text}</div>;
          }
        })}
        {pending.map((req) => (
          req.toolName === "AskUserQuestion" ? (
            <QuestionCard key={req.requestId} req={req} onAnswer={onAnswer} />
          ) : req.toolName === "ExitPlanMode" ? (
            <PlanCard key={req.requestId} req={req} onAnswer={onAnswer} fallbackPlan={lastPlanFile(items)} />
          ) : (
            <PermissionCard key={req.requestId} req={req} onAnswer={onAnswer} />
          )
        ))}
        {waiting ? <div className="working" aria-live="polite">Working…</div> : null}
      </div>
    </section>
  );
}
