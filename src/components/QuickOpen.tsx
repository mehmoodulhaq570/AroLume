import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

/** Letters of `q` appear in order in `f`. Lower score is better. */
function score(f: string, q: string): number {
  const l = f.toLowerCase();
  const base = l.slice(l.lastIndexOf("/") + 1);
  if (base.startsWith(q)) return 0;
  if (base.includes(q)) return 1;
  if (l.includes(q)) return 2;
  let i = 0;
  for (const c of l) if (c === q[i] && ++i === q.length) return 3;
  return -1;
}

/** Ctrl+P: find any file in the project by name. */
export function QuickOpen({ cwd, recent, onPick, onClose }: { cwd: string; recent: string[]; onPick: (path: string) => void; onClose: () => void }) {
  const [files, setFiles] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    invoke<string[]>("list_files", { root: cwd }).then(setFiles).catch(() => setFiles([]));
    input.current?.focus();
  }, [cwd]);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return recent.slice(0, 12);
    const scored: [number, string][] = [];
    for (const f of files) {
      const s = score(f, query);
      if (s >= 0) scored.push([s, f]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length);
    return scored.slice(0, 12).map((x) => x[1]);
  }, [q, files, recent]);

  const pick = (p: string | undefined) => {
    if (p) onPick(p);
  };

  return (
    <div className="qo-veil" onMouseDown={onClose}>
      <div className="qo" role="dialog" aria-label="Open file" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          className="qo-in"
          value={q}
          placeholder="Open a file by name"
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
          {results.length === 0 ? <li className="qo-empty">{q ? "No matching files" : "No recent files. Type to search."}</li> : null}
          {results.map((f, n) => (
            <li key={f} className={n === index ? "on" : ""} onMouseEnter={() => setIndex(n)} onMouseDown={(e) => { e.preventDefault(); pick(f); }}>
              <span className="qo-name">{f.slice(f.lastIndexOf("/") + 1)}</span>
              <span className="qo-dir">{f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : ""}</span>
            </li>
          ))}
        </ul>
        <div className="qo-ft"><span>↑↓ move</span><span>Enter open</span><span>Esc close</span></div>
      </div>
    </div>
  );
}
