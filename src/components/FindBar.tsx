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
  CSS.highlights.delete("fv-find");
  CSS.highlights.delete("fv-find-cur");
}

interface Props {
  /** The scrolling element whose text is searched. */
  scroller: React.RefObject<HTMLElement | null>;
  /** A new value when the shown text changes (mode, file content), so matches are found again. */
  contentKey: unknown;
  /** Changes on every Ctrl+F, to put the cursor back in the box. */
  focusTick: number;
  onClose: () => void;
}

/** Find in the open file. Enter: next, Shift+Enter: previous, Esc: close. Case-insensitive. */
export function FindBar({ scroller, contentKey, focusTick, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Range[]>([]);
  const [cur, setCur] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => clear, []);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusTick]);

  // Find all matches. Rendering happens before this runs, so the text is current.
  useEffect(() => {
    const root = scroller.current;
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
  }, [query, contentKey, scroller]);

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

  const step = (d: number) => {
    if (hits.length) setCur((c) => (c + d + hits.length) % hits.length);
  };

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
        {query ? (hits.length ? `${cur + 1} of ${hits.length}${hits.length >= MAX_HITS ? "+" : ""}` : "No results") : ""}
      </span>
      <button onClick={() => step(-1)} disabled={!hits.length} title="Previous (Shift+Enter)" aria-label="Previous match">↑</button>
      <button onClick={() => step(1)} disabled={!hits.length} title="Next (Enter)" aria-label="Next match">↓</button>
      <button onClick={onClose} title="Close (Esc)" aria-label="Close find">✕</button>
    </div>
  );
}
