import { useEffect, useRef, useState } from "react";

/** The ⋯ menu on a chat in the sidebar. */
export function ChatMenu({ actions }: { actions: { label: string; danger?: boolean; run: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector('[role="menu"]')?.scrollIntoView({ block: "nearest" });
    const close = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    // Capture: Esc closes the menu only, not a file or a running turn.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  return (
    <span className="sess-menu-wrap" ref={box}>
      <button className="sess-more" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} title="Chat options" aria-label="Chat options">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
      </button>
      {open ? (
        <div className="chip-menu sess-menu" role="menu">
          {actions.map((a) => (
            <button key={a.label} role="menuitem" className={a.danger ? "danger" : undefined} onClick={() => (setOpen(false), a.run())}>{a.label}</button>
          ))}
        </div>
      ) : null}
    </span>
  );
}
