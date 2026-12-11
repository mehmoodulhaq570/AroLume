import { useEffect, useMemo, useRef, useState } from "react";

export type PastSession = { id: string; title: string; ago: string };

/** /resume: pick a past session of this folder. Same look and keys as Ctrl+P. */
export function ResumePicker({ sessions, onPick, onClose }: { sessions: PastSession[]; onPick: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    return (query ? sessions.filter((s) => s.title.toLowerCase().includes(query)) : sessions).slice(0, 15);
  }, [q, sessions]);

  const pick = (s: PastSession | undefined) => {
    if (s) onPick(s.id);
  };

  return (
    <div className="qo-veil" onMouseDown={onClose}>
      <div className="qo resume" role="dialog" aria-label="Resume a session" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          className="qo-in"
          value={q}
          placeholder="Resume a past session"
          onChange={(e) => {
            setQ(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (results.length) setIndex((i) => (i + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(results[Math.min(index, results.length - 1)]);
            }
          }}
        />
        <ul className="qo-list">
          {results.length === 0 ? <li className="qo-empty">{q ? "No matching sessions" : "No past sessions in this folder"}</li> : null}
          {results.map((s, n) => (
            <li key={s.id} className={n === index ? "on" : ""} onMouseEnter={() => setIndex(n)} onMouseDown={(e) => { e.preventDefault(); pick(s); }}>
              <span className="qo-name">{s.title}</span>
              <span className="qo-dir">{s.ago}</span>
            </li>
          ))}
        </ul>
        <div className="qo-ft"><span>↑↓ move</span><span>Enter resume</span><span>Esc close</span></div>
      </div>
    </div>
  );
}
