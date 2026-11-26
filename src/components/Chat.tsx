import { useEffect, useRef } from "react";
import type { Item, Status } from "../claude/useClaude";
import { Markdown } from "./Markdown";
import { ToolRow } from "./ToolRow";

export function Chat({ items, status }: { items: Item[]; status: Status }) {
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
  }, [items]);

  const last = items[items.length - 1];
  const waiting = status === "busy" && (!last || last.kind === "user" || (last.kind === "tool" && last.status !== "running"));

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
              return <ToolRow key={it.key} tool={it} />;
            case "notice":
              return <div key={it.key} className={`notice notice-${it.tone}`}>{it.text}</div>;
          }
        })}
        {waiting ? <div className="working" aria-live="polite">Working…</div> : null}
      </div>
    </section>
  );
}
