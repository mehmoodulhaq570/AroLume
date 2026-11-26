import { useLayoutEffect, useRef, useState } from "react";
import type { Status } from "../claude/useClaude";

interface Props {
  status: Status;
  model: string | null;
  contextTokens: number;
  onSend: (text: string) => void;
  onStop: () => void;
}

const fmtTokens = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

export function Composer({ status, model, contextTokens, onSend, onStop }: Props) {
  const [text, setText] = useState("");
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

  const submit = () => {
    if (!canSend) return;
    onSend(text.trim());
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
        <label className="sr" htmlFor="prompt">Message Claude</label>
        <textarea
          id="prompt"
          ref={ref}
          rows={2}
          value={text}
          autoFocus
          placeholder={status === "exited" ? "Session ended. Start a new session." : "Ask Claude…  (Enter to send, Shift+Enter for a new line)"}
          disabled={status === "exited" || status === "idle"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="composer-bar">
          <span className="pill">{model ?? "…"}</span>
          <span className="muted grow-left">
            {contextTokens > 0 ? `${fmtTokens(contextTokens)} tokens in context` : ""}
          </span>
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
