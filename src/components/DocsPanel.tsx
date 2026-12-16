import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ago } from "./QuickOpen";

export type Doc = [path: string, modified: number];
export type DocSort = "folder" | "recent";
export type DocGroup = { label: string; docs: Doc[] };

const SORT_KEY = "ct.docsSort";
const ROOT = "Project root";

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** Filter docs by `query` (any part of the path) and group them by folder, root first, or one list newest first. */
export function groupDocs(docs: Doc[], query: string, sort: DocSort): DocGroup[] {
  const q = query.trim().toLowerCase();
  const hits = q ? docs.filter(([p]) => p.toLowerCase().includes(q)) : docs;
  if (!hits.length) return [];
  if (sort === "recent") return [{ label: "", docs: [...hits].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) }];
  const by = new Map<string, Doc[]>();
  for (const d of hits) {
    const dir = dirOf(d[0]);
    by.set(dir, [...(by.get(dir) ?? []), d]);
  }
  return [...by.keys()]
    .sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b, undefined, { sensitivity: "base" })))
    .map((dir) => ({
      label: dir || ROOT,
      docs: by.get(dir)!.sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0]), undefined, { sensitivity: "base" })),
    }));
}

/** Every markdown file in the project, so any doc is one click away. */
export function DocsPanel({
  cwd, touched, current, refreshKey, switcher, onOpen, onClose,
}: {
  cwd: string;
  touched: Set<string>;
  current: string | null;
  refreshKey: number;
  switcher: ReactNode;
  onOpen: (path: string) => void;
  onClose: () => void;
}) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<DocSort>(() => (localStorage.getItem(SORT_KEY) === "recent" ? "recent" : "folder"));

  const load = useCallback(() => {
    invoke<Doc[]>("list_docs", { root: cwd }).then(setDocs).catch(() => setDocs([]));
  }, [cwd]);
  useEffect(load, [load, refreshKey]);
  useEffect(() => {
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);

  const groups = useMemo(() => groupDocs(docs ?? [], q, sort), [docs, q, sort]);
  const pickSort = (s: DocSort) => {
    setSort(s);
    localStorage.setItem(SORT_KEY, s);
  };

  let empty = "";
  if (docs === null) empty = "Loading…";
  else if (!docs.length) empty = "No markdown files in this project.";
  else if (!groups.length) empty = "No docs match.";

  return (
    <aside className="chg-panel docs-panel" aria-label="Docs">
      <div className="chg-top">
        {switcher}
        <span className="chg-branch" />
        <button className="chg-x" onClick={load} title="Refresh" aria-label="Refresh">⟳</button>
        <button className="chg-x" onClick={onClose} title="Close" aria-label="Close">✕</button>
      </div>
      <div className="docs-tools">
        <input
          className="docs-search"
          value={q}
          placeholder="Filter docs"
          aria-label="Filter docs"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && q) {
              e.stopPropagation();
              setQ("");
            }
          }}
        />
        <span className="docs-sort" role="tablist" aria-label="Sort">
          <button role="tab" aria-selected={sort === "folder"} className={sort === "folder" ? "on" : ""} onClick={() => pickSort("folder")} title="Group by folder">Folder</button>
          <button role="tab" aria-selected={sort === "recent"} className={sort === "recent" ? "on" : ""} onClick={() => pickSort("recent")} title="Newest first">Recent</button>
        </span>
      </div>
      <div className="chg-list">
        {empty ? <div className="chg-empty">{empty}</div> : null}
        {groups.map((g) => (
          <div key={g.label || "all"}>
            {g.label ? <div className="chg-group docs-group" title={g.label}><span>{g.label}</span><span className="chg-n">{g.docs.length}</span></div> : null}
            {g.docs.map(([p, t]) => (
              <div
                key={p}
                className={`chg-row docs-row${p === current ? " sel" : ""}`}
                title={p}
                role="button"
                tabIndex={0}
                onClick={() => onOpen(p)}
                onKeyDown={(e) => e.key === "Enter" && onOpen(p)}
              >
                <span className="docs-ic" aria-hidden="true">MD</span>
                <span className="chg-name">{nameOf(p)}{sort === "recent" && dirOf(p) ? <span className="chg-dir"> {dirOf(p)}</span> : null}</span>
                {touched.has(p) ? <span className="docs-dot" title="Changed by Claude in this chat" aria-label="Changed in this chat" /> : null}
                <span className="docs-age">{ago(t)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {docs?.length ? <div className="chg-foot">{docs.length} doc{docs.length > 1 ? "s" : ""} · Ctrl+P, Tab for docs only</div> : null}
    </aside>
  );
}
