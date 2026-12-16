import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Markdown } from "./Markdown";
import { FindBar } from "./FindBar";

export type AskContext = { label: string; prefix: string };
type Mode = "rendered" | "source" | "diff";
type FileData = { text: string; size: number; truncated: boolean; binary: boolean };
type DiffRow = { kind: "hunk" | "add" | "del" | "ctx"; text: string; old?: number; now?: number };

const MAX_LINES = 5000;
const FULL_KEY = "ct.mdFullWidth";
const OUTLINE_KEY = "ct.mdOutline";
/** Below this pane width the outline hides itself. */
const OUTLINE_MIN_PX = 760;

export const isMarkdown = (p: string) => /\.(md|markdown|mdx)$/i.test(p);
export const isImage = (p: string) => /\.(png|jpe?g|gif|webp|bmp|ico|svg|avif)$/i.test(p);
const baseName = (p: string) => p.split("/").pop() ?? p;

/** Parse `git diff` output into rows with line numbers. Header lines before the first @@ are dropped. */
export function parseDiff(text: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let old = 0;
  let now = 0;
  let inHunk = false;
  for (const line of text.split("\n")) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (h) {
      old = Number(h[1]);
      now = Number(h[2]);
      inHunk = true;
      rows.push({ kind: "hunk", text: `@@ -${h[1]} +${h[2]} @@${h[3]}` });
      continue;
    }
    if (!inHunk || line.startsWith("\\")) continue;
    if (line.startsWith("+")) rows.push({ kind: "add", text: line.slice(1), now: now++ });
    else if (line.startsWith("-")) rows.push({ kind: "del", text: line.slice(1), old: old++ });
    else if (line.startsWith(" ")) rows.push({ kind: "ctx", text: line.slice(1), old: old++, now: now++ });
  }
  return rows;
}

const slug = (s: string) => s.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-");

/** Resolve a link found in a file against that file's folder. Returns null if it leaves the project. */
export function resolveLink(from: string, href: string): string | null {
  const clean = decodeURIComponent(href.split("#")[0].split("?")[0]);
  if (!clean) return null;
  const parts = clean.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const seg of clean.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join("/");
}

interface Props {
  cwd: string;
  path: string; // relative to the project, forward slashes
  git: boolean;
  /** Changes when Claude may have edited files; the file is re-checked. */
  reloadKey: string;
  /** Questions from Claude waiting in the chat (permissions, plans, questions). */
  waiting: number;
  onClose: () => void;
  onAsk: (ctx: AskContext) => void;
  onOpenFile: (path: string) => void;
}

/** Read-only file view: Rendered (markdown), Source and Diff against git HEAD. */
export function FileView({ cwd, path, git, reloadKey, waiting, onClose, onAsk, onOpenFile }: Props) {
  const md = isMarkdown(path);
  const image = isImage(path);
  const [mode, setMode] = useState<Mode>(md || image ? "rendered" : "source");
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [data, setData] = useState<FileData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [diff, setDiff] = useState<string | null | undefined>(undefined); // undefined = not loaded
  const [heads, setHeads] = useState<{ level: number; text: string }[]>([]);
  // Markdown layout, kept for all files: full width and the outline.
  const [fullWidth, setFullWidth] = useState(() => localStorage.getItem(FULL_KEY) !== "0");
  const [outline, setOutline] = useState(() => localStorage.getItem(OUTLINE_KEY) !== "0");
  const [paneNarrow, setPaneNarrow] = useState(false);
  const [curHead, setCurHead] = useState(0);
  const [pop, setPop] = useState<{ x: number; y: number; text: string; lines: [number, number] | null } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setPaneNarrow(el.clientWidth < OUTLINE_MIN_PX));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const loadedText = useRef<string | null>(null);
  // Ctrl+F. `finding` counts presses, so a second press puts the cursor back in the box.
  const [finding, setFinding] = useState(0);
  const findKey = useMemo(() => ({}), [mode, data, diff]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Every project keeps its file view mounted; only the one on screen answers.
      if (!(e.ctrlKey && e.key.toLowerCase() === "f") || !wrap.current?.offsetParent) return;
      e.preventDefault();
      setFinding((n) => n + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const load = useCallback(() => {
    invoke<FileData>("read_file", { cwd, path })
      .then((d) => {
        loadedText.current = d.text;
        setData(d);
        setErr(null);
        setStale(false);
      })
      .catch((e) => setErr(String(e)));
    setDiff(undefined);
  }, [cwd, path]);

  // A different file: reset the view.
  useEffect(() => {
    setMode(isMarkdown(path) || isImage(path) ? "rendered" : "source");
    setData(null);
    setPop(null);
    setNote(null);
    setImgUrl(null);
    load();
    if (isImage(path)) invoke<string>("read_image", { cwd, path }).then(setImgUrl).catch((e) => setErr(String(e)));
  }, [path, load, cwd]);

  // Images in a markdown file, relative to the file, read from disk.
  const loadImage = useCallback((src: string) => {
    const target = resolveLink(path, src);
    return target ? invoke<string>("read_image", { cwd, path: target }) : Promise.reject(new Error("outside"));
  }, [cwd, path]);

  const openInEditor = () => {
    setNote(null);
    invoke("open_in_editor", { cwd, path, line: pop?.lines?.[0] ?? null }).catch((e) => setNote(`Could not open the file: ${e}`));
  };

  // Notice when the file changes on disk. Nothing reloads by itself, so your place is kept.
  const check = useCallback(() => {
    invoke<FileData>("read_file", { cwd, path })
      .then((d) => {
        if (loadedText.current !== null && d.text !== loadedText.current) setStale(true);
      })
      .catch(() => {});
  }, [cwd, path]);
  useEffect(() => {
    check();
  }, [reloadKey, check]);
  useEffect(() => {
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [check]);

  // Diff is fetched when its tab is shown.
  useEffect(() => {
    if (mode !== "diff" || diff !== undefined) return;
    invoke<string | null>("git_file_diff", { cwd, path }).then(setDiff).catch(() => setDiff(null));
  }, [mode, diff, cwd, path]);

  const rows = useMemo(() => (diff ? parseDiff(diff) : []), [diff]);
  // A final newline ends the last line; it does not start an empty one.
  const lines = useMemo(() => (data ? data.text.replace(/\r?\n$/, "").split("\n") : []), [data]);

  // Outline from the rendered headings.
  useEffect(() => {
    if (mode !== "rendered" || !scroller.current) return setHeads([]);
    const els = scroller.current.querySelectorAll<HTMLElement>("h1,h2,h3,h4");
    setHeads(Array.from(els).map((h) => ({ level: Number(h.tagName[1]), text: h.textContent ?? "" })));
    setCurHead(0);
  }, [mode, data]);

  const headEls = () => Array.from(scroller.current?.querySelectorAll<HTMLElement>("h1,h2,h3,h4") ?? []);
  const jump = (i: number) => headEls()[i]?.scrollIntoView({ block: "start" });
  const onScroll = () => {
    setPop(null);
    const top = (scroller.current?.getBoundingClientRect().top ?? 0) + 24;
    let cur = 0;
    headEls().forEach((h, i) => {
      if (h.getBoundingClientRect().top <= top) cur = i;
    });
    setCurHead(cur);
  };

  // Selecting text offers "Ask Claude".
  const onMouseUp = () => {
    const sel = window.getSelection();
    const box = scroller.current;
    if (!sel || sel.isCollapsed || !box || !box.contains(sel.anchorNode) || !box.contains(sel.focusNode)) return setPop(null);
    const text = sel.toString().trim();
    if (!text) return setPop(null);
    const r = sel.getRangeAt(0).getBoundingClientRect();
    const w = wrap.current!.getBoundingClientRect();
    const lineOf = (n: Node | null) => {
      const el = n instanceof Element ? n : n?.parentElement;
      const v = el?.closest<HTMLElement>("[data-line]")?.dataset.line;
      return v ? Number(v) : null;
    };
    const a = lineOf(sel.anchorNode);
    const b = lineOf(sel.focusNode);
    setPop({
      x: Math.max(8, Math.min(r.left - w.left, w.width - 260)),
      y: Math.max(8, r.top - w.top - 40),
      text,
      lines: mode === "source" && a && b ? [Math.min(a, b), Math.max(a, b)] : null,
    });
  };

  const ask = () => {
    if (!pop) return;
    const span = pop.lines ? (pop.lines[0] === pop.lines[1] ? `${pop.lines[0]}` : `${pop.lines[0]}-${pop.lines[1]}`) : "";
    const quote = pop.text.length > 1500 ? pop.text.slice(0, 1500) + "…" : pop.text;
    onAsk({
      label: `${baseName(path)}${span ? `:${span}` : ""}`,
      prefix: `About @${path}${span ? ` (lines ${span})` : ""}:\n${quote.split("\n").map((l) => `> ${l}`).join("\n")}\n\n`,
    });
    window.getSelection()?.removeAllRanges();
    setPop(null);
  };

  const onLink = (href: string) => {
    if (href.startsWith("#")) {
      const want = slug(decodeURIComponent(href.slice(1)));
      const i = heads.findIndex((h) => slug(h.text) === want);
      if (i >= 0) jump(i);
      return;
    }
    const target = resolveLink(path, href);
    if (target) onOpenFile(target);
  };

  const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
  const svg = /\.svg$/i.test(path);
  const modes: [Mode, string][] = md
    ? [["rendered", "Rendered"], ["source", "Source"]]
    : image
      ? svg ? [["rendered", "Image"], ["source", "Source"]] : [["rendered", "Image"]]
      : [["source", "Source"]];
  // A diff of a binary image means nothing.
  if (git && (!image || svg)) modes.push(["diff", "Diff"]);

  let body;
  if (err) body = <div className="fv-note">Can't open this file. {err}</div>;
  else if (image && mode === "rendered")
    body = imgUrl ? (
      <div className="fv-image"><img src={imgUrl} alt={baseName(path)} /></div>
    ) : <div className="fv-note">Loading…</div>;
  else if (!data) body = <div className="fv-note">Loading…</div>;
  else if (data.binary) body = <div className="fv-note">Binary file ({Math.round(data.size / 1024)} KB). Not shown.</div>;
  else if (mode === "rendered") body = <div className={`fv-doc${fullWidth ? " full" : ""}`}><Markdown text={data.text} onLink={onLink} loadImage={loadImage} /></div>;
  else if (mode === "source")
    body = (
      <div className="fv-code">
        {lines.slice(0, MAX_LINES).map((t, i) => (
          <div key={i} className="fv-line" data-line={i + 1}>
            <i>{i + 1}</i>
            <span>{t || " "}</span>
          </div>
        ))}
        {lines.length > MAX_LINES ? <div className="fv-note">Showing the first {MAX_LINES} of {lines.length} lines.</div> : null}
      </div>
    );
  else if (diff === undefined) body = <div className="fv-note">Loading…</div>;
  else if (diff === null) body = <div className="fv-note">This folder is not a git repository.</div>;
  else if (!rows.length) body = <div className="fv-note">No changes compared with git HEAD.</div>;
  else
    body = (
      <div className="fv-code">
        {rows.map((r, i) => (
          <div key={i} className={`fv-line fv-${r.kind}`}>
            <i>{r.old ?? ""}</i>
            <i>{r.now ?? ""}</i>
            <span>{r.kind === "hunk" ? r.text : (r.kind === "add" ? "+ " : r.kind === "del" ? "- " : "  ") + (r.text || " ")}</span>
          </div>
        ))}
      </div>
    );

  const counts = rows.reduce((c, r) => ({ a: c.a + (r.kind === "add" ? 1 : 0), d: c.d + (r.kind === "del" ? 1 : 0) }), { a: 0, d: 0 });

  return (
    <div className="fv" ref={root}>
      <div className="fv-bar">
        <button className="fv-btn" onClick={onClose} title="Back to chat (Esc)" aria-label="Back to chat">← <span className="fv-lbl">Chat</span> <kbd className="fv-lbl">Esc</kbd></button>
        <span className="fv-name" title={path}><span className="fv-dir">{dir}</span><span className="fv-base">{baseName(path)}</span></span>
        {mode === "diff" && rows.length ? <span className="fv-counts"><span className="chg-add">+{counts.a}</span> <span className="chg-del">−{counts.d}</span></span> : null}
        <span className="fv-grow" />
        {mode === "rendered" && md ? (
          <>
            <button
              className={`fv-btn${fullWidth ? " on" : ""}`}
              aria-pressed={fullWidth}
              aria-label="Full width"
              title={fullWidth ? "Use a narrower reading width" : "Use the full width of the pane"}
              onClick={() => {
                localStorage.setItem(FULL_KEY, fullWidth ? "0" : "1");
                setFullWidth(!fullWidth);
              }}
            >
              ⇔ <span className="fv-lbl">Full width</span>
            </button>
            {heads.length > 1 ? (
              <button
                className={`fv-btn${outline && !paneNarrow ? " on" : ""}`}
                aria-pressed={outline && !paneNarrow}
                aria-label="Outline"
                disabled={paneNarrow}
                title={paneNarrow ? "The pane is too narrow for the outline" : outline ? "Hide the outline" : "Show the outline"}
                onClick={() => {
                  localStorage.setItem(OUTLINE_KEY, outline ? "0" : "1");
                  setOutline(!outline);
                }}
              >
                ☰ <span className="fv-lbl">Outline</span>
              </button>
            ) : null}
          </>
        ) : null}
        <span className="fv-seg" role="tablist">
          {modes.map(([m, label]) => (
            <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>{label}</button>
          ))}
        </span>
        <button className="fv-btn" onClick={openInEditor} title="Open in VS Code, or the default app for this file type" aria-label="Open in editor">↗ <span className="fv-lbl">Open in editor</span></button>
        <button className="fv-btn" onClick={() => navigator.clipboard?.writeText(path)} title="Copy the path" aria-label="Copy path">⧉ <span className="fv-lbl">Copy path</span></button>
      </div>
      {note ? <div className="fv-stale" role="alert">{note}</div> : null}
      {waiting ? (
        <div className="fv-stale fv-wait" role="alert">
          Claude is waiting for your answer in the chat.
          <button className="fv-btn" onClick={onClose}>Back to chat</button>
        </div>
      ) : null}
      {stale ? (
        <div className="fv-stale" role="status">
          This file changed on disk.
          <button className="fv-btn" onClick={load}>Reload</button>
          <span className="fv-faint">Keeps your place.</span>
        </div>
      ) : null}
      {data?.truncated ? <div className="fv-stale">The file is larger than 2 MB. Only the start is shown.</div> : null}
      <div className="fv-row">
        <div className="fv-wrap" ref={wrap}>
          <div className="fv-scroll" ref={scroller} onScroll={onScroll} onMouseUp={onMouseUp} onMouseDown={() => setPop(null)}>{body}</div>
          {finding ? <FindBar scroller={scroller} contentKey={findKey} focusTick={finding} onClose={() => setFinding(0)} /> : null}
          {pop ? (
            <div className="fv-pop" style={{ left: pop.x, top: pop.y }} onMouseDown={(e) => e.preventDefault()}>
              <button className="go" onClick={ask}>Ask Claude</button>
              <button onClick={() => { navigator.clipboard?.writeText(pop.text); setPop(null); }}>Copy</button>
            </div>
          ) : null}
        </div>
        {mode === "rendered" && heads.length > 1 && outline && !paneNarrow ? (
          <nav className="fv-outline" aria-label="On this page">
            <div className="fv-outline-t">On this page</div>
            {heads.map((h, i) => (
              <button key={i} className={i === curHead ? "cur" : ""} style={{ paddingLeft: 4 + (h.level - 1) * 10 }} onClick={() => jump(i)} title={h.text}>{h.text}</button>
            ))}
          </nav>
        ) : null}
      </div>
    </div>
  );
}
