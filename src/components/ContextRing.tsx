import { useEffect, useRef, useState } from "react";
import { ringTone } from "./contextText";

interface Props {
  tokens: number;
  max: number;
  /** Count read from the saved chat, not yet confirmed by Claude. */
  estimated?: boolean;
  /** Show only the used tokens next to the ring. */
  short?: boolean;
  fmt: (n: number) => string;
  /** Runs /compact; left out when Claude can't take a message right now. */
  onCompact?: () => void;
}

/** Context use as a small ring that fills clockwise. Hover or click shows the numbers and "Compact now". */
export function ContextRing({ tokens, max, estimated, short, fmt, onCompact }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const ratio = max > 0 ? Math.min(1, tokens / max) : 0;
  const pct = Math.round(ratio * 100);
  const tone = ringTone(ratio);
  const approx = estimated ? "~" : "";

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);

  return (
    <span className={`ctx${open ? " open" : ""}`} ref={root}>
      <button type="button" className="ctx-btn" aria-label={`Context: ${approx}${pct}% used`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className={`ring ${tone}`} style={{ ["--p" as string]: Math.max(ratio * 100, tokens > 0 ? 2 : 0) }} aria-hidden="true" />
        {approx}
        {fmt(tokens)}
        {short ? null : ` / ${fmt(max)}`}
      </button>
      <span className="ctx-card" role="status">
        <b>
          Context: {approx}
          {tokens.toLocaleString()} of {max.toLocaleString()} tokens ({pct}%)
        </b>
        <span>{estimated ? "Counted from the saved chat. Your next message sends all of it to Claude." : "Claude compacts the chat by itself near the limit."}</span>
        {onCompact ? (
          <button
            type="button"
            className="ctx-compact"
            onClick={() => {
              setOpen(false);
              onCompact();
            }}
          >
            Compact now
          </button>
        ) : null}
      </span>
    </span>
  );
}
