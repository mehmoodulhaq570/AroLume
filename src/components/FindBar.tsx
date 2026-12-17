import { useEffect, useRef, useState } from "react";

const BLOCK = "p,li,h1,h2,h3,h4,h5,h6,pre,td,th,blockquote,.fv-line,div";
const MAX_HITS = 2000;

/** Lower-case one character at a time, so offsets still match the original text
 *  ("İ".toLowerCase() is two characters long). */
const fold = (s: string) => Array.from(s, (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; }).join("");

/** Start offsets of `query` in `text`, ignoring case, not overlapping, at most `max`. */
export function findOffsets(text: string, query: string, max = MAX_HITS): number[] {
  if (!query) return [];
  const hay = fold(text);
  const needle = fold(query);
  const out: number[] = [];
  for (let i = hay.indexOf(needle); i >= 0 && out.length < max; i = hay.indexOf(needle, i + needle.length)) out.push(i);
  return out;
}

/** Text of `root` as one string, with a map back to the text nodes. Line numbers are left out,
 *  and a newline separates blocks so a match never joins two lines. */
function collect(root: HTMLElement) {
  const nodes: { node: Text; start: number }[] = [];
  let text = "";
  let lastBlock: Element | null = null;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const parent = n.parentElement;
    if (!parent || parent.closest(".fv-line > i")) continue;
    const block = parent.closest(BLOCK);
    if (lastBlock && block !== lastBlock) text += "\n";
    lastBlock = block;
    nodes.push({ node: n, start: text.length });
    text += n.data;
  }
  return { text, nodes };
}

/** Range for text offsets [from, to). The start goes in the node where `from` begins,
 *  the end in the node where `to` ends. */
function rangeAt(nodes: { node: Text; start: number }[], from: number, to: number): Range | null {
  let a: { node: Text; off: number } | null = null;
  let b: { node: Text; off: number } | null = null;
  for (const { node, start } of nodes) {
    const end = start + node.data.length;
    if (!a && from >= start && from < end) a = { node, off: from - start };
    if (to > start && to <= end) b = { node, off: to - start };
    if (a && b) break;
  }
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(a.node, a.off);
  r.setEnd(b.node, b.off);
  return r;
}

const supported = typeof CSS !== "undefined" && "highlights" in CSS;

function paint(all: Range[], cur: Range | null) {
  if (!supported) return;
  CSS.highlights.set("fv-find", new Highlight(...all));
  if (cur) CSS.highlights.set("fv-find-cur", new Highlight(cur));
  else CSS.highlights.delete("fv-find-cur");
}

function clear() {
  if (!supported) return;
  for (const n of ["fv-find", "fv-find-cur", "fv-box", "fv-box-cur"]) CSS.highlights.delete(n);
}

/** Mark matches in the copy of the text that sits behind the edit box. The box's own
 *  selection is not drawn while the focus is in the find field, so this is what shows them. */
function paintBox(ta: HTMLTextAreaElement, offs: number[], len: number, cur: number | null) {
  if (!supported) return;
  const text = ta.parentElement?.querySelector(".fv-edit-mirror")?.firstChild;
  if (!(text instanceof Text) || text.data !== ta.value) return clear();
  const at = (o: number) => {
    const r = document.createRange();
    r.setStart(text, o);
    r.setEnd(text, o + len);
    return r;
  };
  CSS.highlights.set("fv-box", new Highlight(...offs.map(at)));
  if (cur !== null && offs.includes(cur)) CSS.highlights.set("fv-box-cur", new Highlight(at(cur)));
  else CSS.highlights.delete("fv-box-cur");
}

/** Index of the match to show when searching from the caret: the first at or after `from`
 *  going forward (`dir` 0 or 1), the last before `from` going back. Wraps around. */
export function pickHit(offs: number[], from: number, dir: -1 | 0 | 1): number {
  if (!offs.length) return -1;
  if (dir < 0) {
    for (let i = offs.length - 1; i >= 0; i--) if (offs[i] < from) return i;
    return offs.length - 1;
  }
  const i = offs.findIndex((o) => o >= from);
  return i < 0 ? 0 : i;
}

/** Select text in the edit box and scroll the pane (and the box, sideways) to it.
 *  The box grows with its text, so the pane does the vertical scrolling. */
function showInBox(ta: HTMLTextAreaElement, pane: HTMLElement | null, from: number, to: number) {
  ta.setSelectionRange(from, to);
  const before = ta.value.slice(0, from);
  const line = (before.match(/\n/g)?.length ?? 0);
  const col = from - (before.lastIndexOf("\n") + 1);
  const cs = getComputedStyle(ta);
  const lh = parseFloat(cs.lineHeight) || 18;
  const ctx = document.createElement("canvas").getContext("2d");
  let cw = 7.2;
  if (ctx) {
    ctx.font = cs.font;
    cw = ctx.measureText("0".repeat(10)).width / 10 || cw;
  }
  const x = col * cw;
  if (x < ta.scrollLeft || x > ta.scrollLeft + ta.clientWidth - 60) ta.scrollLeft = Math.max(0, x - 40);
  if (!pane) return;
  const view = pane.getBoundingClientRect();
  const y = ta.getBoundingClientRect().top + parseFloat(cs.paddingTop) + line * lh;
  if (y < view.top + 40 || y + lh > view.bottom - 40) pane.scrollTop += y - view.top - view.height / 3;
}

interface Props {
  /** The scrolling element whose text is searched. */
  scroller: React.RefObject<HTMLElement | null>;
  /** Set while editing: search the edit box's text and select the match in it. */
  textarea?: React.RefObject<HTMLTextAreaElement | null>;
  /** The edit box's text, so the marks follow typing. */
  boxText?: string;
  /** A new value when the shown text changes (mode, file content), so matches are found again. */
  contentKey: unknown;
  /** Changes on every Ctrl+F, to put the cursor back in the box. */
  focusTick: number;
  onClose: () => void;
}

/** Find in the open file. Enter: next, Shift+Enter: previous, Esc: close. Case-insensitive. */
export function FindBar({ scroller, textarea, boxText, contentKey, focusTick, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Range[]>([]);
  const [cur, setCur] = useState(0);
  // Edit box: matches are found from the caret each time, as the text keeps changing.
  const [boxHits, setBoxHits] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  // The box mounts in the same render as the switch to Edit, so its element is read in effects only.
  const inBox = !!textarea;
  const boxCur = useRef<number | null>(null); // offset of the current match in the box

  const markBox = () => {
    const ta = textarea?.current;
    if (!ta) return;
    const offs = query ? findOffsets(ta.value, query) : [];
    setBoxHits(offs.length);
    const i = boxCur.current === null ? -1 : offs.indexOf(boxCur.current);
    if (i >= 0) setCur(i);
    paintBox(ta, offs, query.length, boxCur.current);
  };
  const findInBox = (dir: -1 | 0 | 1) => {
    const ta = textarea?.current;
    if (!ta) return;
    const offs = findOffsets(ta.value, query);
    const i = pickHit(offs, dir > 0 ? ta.selectionEnd : ta.selectionStart, dir);
    boxCur.current = i < 0 ? null : offs[i];
    if (i >= 0) showInBox(ta, scroller.current, offs[i], offs[i] + query.length);
    markBox();
  };
  // Typing in the box moves the text: mark the matches again, but leave the caret alone.
  useEffect(() => {
    if (textarea && query) markBox();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxText]);

  useEffect(() => clear, []);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusTick]);

  // Find all matches. Rendering happens before this runs, so the text is current.
  useEffect(() => {
    const root = scroller.current;
    if (textarea) {
      clear();
      setHits([]);
      boxCur.current = null;
      if (query) findInBox(0);
      else setBoxHits(0);
      return;
    }
    if (!root || !query) {
      setHits([]);
      clear();
      return;
    }
    const { text, nodes } = collect(root);
    const found: Range[] = [];
    for (const i of findOffsets(text, query)) {
      const r = rangeAt(nodes, i, i + query.length);
      if (r) found.push(r);
    }
    setHits(found);
    setCur(0);
    // findInBox reads the latest text itself; it must not run again on every key typed in the box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, contentKey, scroller, textarea]);

  // Paint and bring the current match into view.
  useEffect(() => {
    const r = hits[cur] ?? null;
    paint(hits, r);
    const root = scroller.current;
    if (!r || !root) return;
    const box = r.getBoundingClientRect();
    const view = root.getBoundingClientRect();
    if (box.top < view.top + 40 || box.bottom > view.bottom - 40) root.scrollTop += box.top - view.top - view.height / 3;
    if (box.left < view.left || box.right > view.right) root.scrollLeft += box.left - view.left - 40;
  }, [hits, cur, scroller]);

  const step = (d: -1 | 1) => {
    if (inBox) findInBox(d);
    else if (hits.length) setCur((c) => (c + d + hits.length) % hits.length);
  };
  const count = inBox ? boxHits : hits.length;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      // Close only the find bar; the next Esc goes back to the chat.
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <div className="fv-find" role="search">
      <input
        ref={input}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKey}
        placeholder="Find in file"
        aria-label="Find in file"
        spellCheck={false}
      />
      <span className="fv-find-n" aria-live="polite">
        {query ? (count ? `${cur + 1} of ${count}${count >= MAX_HITS ? "+" : ""}` : "No results") : ""}
      </span>
      <button onClick={() => step(-1)} disabled={!count} title="Previous (Shift+Enter)" aria-label="Previous match">↑</button>
      <button onClick={() => step(1)} disabled={!count} title="Next (Enter)" aria-label="Next match">↓</button>
      <button onClick={onClose} title="Close (Esc)" aria-label="Close find">✕</button>
    </div>
  );
}
