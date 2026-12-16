import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export type Filter = "all" | "docs";
type Doc = [path: string, modified: number];

const FILTER_KEY = "ct.qoFilter";
const LIMIT = 12;
const DOCS_LIMIT = 60;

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

/** Positions in `f` that match `query`, for highlighting. Same order of checks as `score`. */
export function marks(f: string, query: string): Set<number> {
  const q = query.trim().toLowerCase();
  const out = new Set<number>();
  if (!q) return out;
  const l = f.toLowerCase();
  const start = l.lastIndexOf("/") + 1;
  let at = l.indexOf(q, start);
  if (at < 0) at = l.indexOf(q);
  if (at >= 0) {
    for (let k = 0; k < q.length; k++) out.add(at + k);
    return out;
  }
  let i = 0;
  for (let k = 0; k < l.length && i < q.length; k++) if (l[k] === q[i]) { out.add(k); i++; }
  return i === q.length ? out : new Set();
}

/** `text` (starting at `offset` in the full path) with matched letters in <b>. */
function Hl({ text, offset, hit }: { text: string; offset: number; hit: Set<number> }) {
  if (!hit.size) return <>{text}</>;
  const parts: ReactElement[] = [];
  let run = "";
  let on = false;
  const flush = (k: number) => {
    if (run) parts.push(on ? <b key={k}>{run}</b> : <span key={k}>{run}</span>);
    run = "";
  };
  for (let k = 0; k < text.length; k++) {
    const h = hit.has(offset + k);
    if (h !== on) { flush(k); on = h; }
    run += text[k];
  }
  flush(text.length);
  return <>{parts}</>;
}

/** Files matching `query`, best first. Ties go to the shorter path, or with `keepOrder` to the earlier one (newest-first lists stay that way). */
export function rank(files: string[], query: string, limit: number, keepOrder = false): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return files.slice(0, limit);
  const scored: [number, number, string][] = [];
  files.forEach((f, i) => {
    const s = score(f, q);
    if (s >= 0) scored.push([s, i, f]);
  });
  scored.sort((a, b) => a[0] - b[0] || (keepOrder ? 0 : a[2].length - b[2].length) || a[1] - b[1]);
  return scored.slice(0, limit).map((x) => x[2]);
}

/** Short age like "now", "5m", "3h", "2d", "4w", "6mo", "1y". */
export function ago(secs: number, nowMs = Date.now()): string {
  if (!secs) return "";
  const s = Math.max(0, Math.floor(nowMs / 1000) - secs);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  if (s < 86400 * 30) return `${Math.floor(s / (86400 * 7))}w`;
  if (s < 86400 * 365) return `${Math.floor(s / (86400 * 30))}mo`;
  return `${Math.floor(s / (86400 * 365))}y`;
}

/** Ctrl+P: find any file in the project by name. The Docs filter shows only markdown files, newest first. */
export function QuickOpen({ cwd, recent, onPick, onClose }: { cwd: string; recent: string[]; onPick: (path: string) => void; onClose: () => void }) {
  const [files, setFiles] = useState<string[]>([]);
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [filter, setFilter] = useState<Filter>(() => (localStorage.getItem(FILTER_KEY) === "docs" ? "docs" : "all"));
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    invoke<string[]>("list_files", { root: cwd }).then(setFiles).catch(() => setFiles([]));
    invoke<Doc[]>("list_docs", { root: cwd }).then(setDocs).catch(() => setDocs([]));
    input.current?.focus();
  }, [cwd]);

  const modified = useMemo(() => new Map(docs ?? []), [docs]);

  const results = useMemo(() => {
    if (filter === "docs") return rank((docs ?? []).map((d) => d[0]), q, q.trim() ? LIMIT : DOCS_LIMIT, true);
    return q.trim() ? rank(files, q, LIMIT) : recent.slice(0, LIMIT);
  }, [q, files, docs, recent, filter]);

  const choose = (f: Filter) => {
    setFilter(f);
    setIndex(0);
    localStorage.setItem(FILTER_KEY, f);
    input.current?.focus();
  };

  const pick = (p: string | undefined) => {
    if (p) onPick(p);
  };

  let empty = "";
  if (!results.length) {
    if (filter === "docs") empty = docs === null ? "Loading…" : q ? "No matching docs" : "No markdown files in this project.";
    else empty = q ? "No matching files" : "No recent files. Type to search.";
  }

  let label: string;
  if (filter === "docs") label = q.trim() ? `Docs · ${results.length} match${results.length === 1 ? "" : "es"}` : "Markdown files · newest first";
  else label = q.trim() ? `${results.length} match${results.length === 1 ? "" : "es"}` : "Recently opened";

  return (
    <div className="qo-veil" onMouseDown={onClose}>
      <div className="qo qo-p" role="dialog" aria-label="Open file" onMouseDown={(e) => e.stopPropagation()}>
        <div className="qo-top">
          <svg className="qo-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5 14 14" strokeLinecap="round" />
          </svg>
          <input
            ref={input}
            className="qo-in"
            value={q}
            placeholder={filter === "docs" ? "Filter docs" : "Open a file by name"}
            onChange={(e) => {
              setQ(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              } else if (e.key === "Tab") {
                e.preventDefault();
                choose(filter === "docs" ? "all" : "docs");
              } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (results.length) setIndex((i) => (i + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                pick(results[Math.min(index, results.length - 1)]);
              }
            }}
          />
          <span className="qo-chips" role="tablist" aria-label="Filter">
            {(["all", "docs"] as const).map((f) => (
              <button
                key={f}
                role="tab"
                aria-selected={filter === f}
                className={`qo-chip${filter === f ? " on" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(f)}
                title={f === "docs" ? "Only markdown files, newest first" : "All files"}
              >
                {f === "docs" ? "Docs" : "All"}
              </button>
            ))}
          </span>
        </div>
        {empty ? null : <div className="qo-label">{label}</div>}
        <ul className="qo-list">
          {empty ? <li className="qo-empty">{empty}</li> : null}
          {results.map((f, n) => {
            const cut = f.lastIndexOf("/");
            const hit = marks(f, q);
            return (
              <li key={f} className={n === index ? "on" : ""} title={f} onMouseEnter={() => setIndex(n)} onMouseDown={(e) => { e.preventDefault(); pick(f); }}>
                <span className="qo-name"><Hl text={f.slice(cut + 1)} offset={cut + 1} hit={hit} /></span>
                <span className="qo-dir">{cut > 0 ? <Hl text={f.slice(0, cut)} offset={0} hit={hit} /> : null}</span>
                {filter === "docs" ? <span className="qo-age">{ago(modified.get(f) ?? 0)}</span> : null}
              </li>
            );
          })}
        </ul>
        <div className="qo-ft">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>Enter</kbd> open</span>
          <span><kbd>Tab</kbd> {filter === "docs" ? "all files" : "docs only"}</span>
          <span><kbd>Esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
