import { useEffect, useRef, useState } from "react";
import type { Limit } from "../claude/usage";

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `Resets ${d.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
};

const Bar = ({ left }: { left: number }) => (
  <span className={`um-bar${left <= 25 ? " low" : ""}`} aria-hidden="true"><i style={{ width: `${left}%` }} /></span>
);

/** Status bar button with the tightest plan limit; a click shows all of them. */
export function UsageMeter({ limits }: { limits: Limit[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), setOpen(false));
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  if (!limits.length) return null;
  const low = limits.reduce((a, b) => (b.left < a.left ? b : a));
  return (
    <span className="um" ref={root}>
      <button className="sb-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Plan usage limits">
        Limit <Bar left={low.left} /> {low.left}% left
      </button>
      {open ? (
        <div className="um-pop" role="dialog" aria-label="Plan usage limits">
          {limits.map((l) => (
            <div key={l.label}>
              <b>{l.label}</b>: {l.left}% left
              <Bar left={l.left} />
              <small>{when(l.resetsAt)}</small>
            </div>
          ))}
        </div>
      ) : null}
    </span>
  );
}
