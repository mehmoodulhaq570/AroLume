import { memo, useEffect, useMemo, useRef } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTheme } from "../theme";

marked.setOptions({ gfm: true, breaks: false });

/** Standard Markdown leaves the stars in `3**,**000` and `**Note:**text` (punctuation next to a letter).
 *  Claude writes these, so pair such stars anyway. Not after an open bracket: `f(**a) g(**b)` is code. */
const BOLD = /^\*\*(?![\s*])((?:\\[^]|`[^`]*`|[^*`\\]|\*(?!\*))+)(?<![\s([{])\*\*(?!\*)/;
marked.use({
  tokenizer: {
    emStrong(src) {
      const m = BOLD.exec(src);
      // false = use the standard rules (italics, nested bold).
      return m ? { type: "strong", raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) } : false;
    },
  },
});

/** Images with a relative path keep it in data-local-src instead of src, so the page does not try
 *  to fetch them from the app's own server. The file view loads them from disk (see loadImage). */
const LOCAL = /^(?![a-z][a-z0-9+.-]*:|\/\/|#)/i;
/** Images from the web are not loaded: text Claude was tricked into writing could send data out in the
 *  address. The page's CSP blocks them everywhere; here they become links the user can open. */
const REMOTE = /^(https?:)?\/\//i;

function linkRemoteImages(root: HTMLElement) {
  for (const img of Array.from(root.querySelectorAll<HTMLImageElement>("img[data-remote-src]"))) {
    const src = img.getAttribute("data-remote-src")!.replace(/^\/\//, "https://");
    if (!REMOTE.test(src)) continue; // the text can hold this attribute itself, with any value
    // An image that is already a link (a README badge) keeps that link.
    const el = document.createElement(img.closest("a") ? "span" : "a");
    if (el instanceof HTMLAnchorElement) el.href = src;
    el.className = "md-img";
    el.textContent = img.alt.trim() || "Image";
    el.title = `Image from the web, not loaded: ${src}`;
    img.replaceWith(el);
  }
}

// addHook is missing where there is no DOM (unit tests); the app always has one.
DOMPurify.addHook?.("afterSanitizeAttributes", (node) => {
  if (node.nodeName === "IMG") {
    const src = node.getAttribute("src");
    if (src && LOCAL.test(src)) {
      node.setAttribute("data-local-src", src);
      node.removeAttribute("src");
    } else if (src && REMOTE.test(src)) {
      node.setAttribute("data-remote-src", src);
      node.removeAttribute("src");
    }
  }
});

let mermaidSeq = 0;

/** Draw ```mermaid blocks as charts. The library is large, so it loads only when a page has one. */
async function drawCharts(root: HTMLElement, dark: boolean) {
  // Mark blocks before the first await, so a second run (effects run twice in dev) skips them.
  const blocks = Array.from(root.querySelectorAll<HTMLElement>("pre:not([data-chart]) > code.language-mermaid"));
  blocks.forEach((c) => c.parentElement?.setAttribute("data-chart", "1"));
  if (!blocks.length) return;
  const mermaid = (await import("mermaid")).default;
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "default" });
  for (const code of blocks) {
    const pre = code.parentElement;
    if (!pre?.isConnected) continue;
    try {
      const { svg } = await mermaid.render(`mmd-${++mermaidSeq}`, code.textContent ?? "");
      const box = document.createElement("div");
      box.className = "md-chart";
      box.innerHTML = svg;
      pre.replaceWith(box);
    } catch (e) {
      const note = document.createElement("div");
      note.className = "md-chart-err";
      note.textContent = `This chart has an error, so it is shown as text. ${String((e as Error)?.message ?? e).split("\n")[0]}`;
      pre.before(note);
    }
  }
}

/** Renders Claude's markdown. Output is sanitized: model text never runs as script. */
export const Markdown = memo(function Markdown({
  text,
  onLink,
  loadImage,
}: {
  text: string;
  onLink?: (href: string) => void;
  /** Turns a relative image path into a data: URL. Without it, such images are left out. */
  loadImage?: (src: string) => Promise<string>;
}) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(text, { async: false })), [text]);
  const box = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();

  useEffect(() => {
    const root = box.current;
    if (!root) return;
    let gone = false;
    linkRemoteImages(root);
    drawCharts(root, theme === "dark").catch(() => {});
    if (loadImage) {
      for (const img of Array.from(root.querySelectorAll<HTMLImageElement>("img[data-local-src]"))) {
        const src = img.getAttribute("data-local-src")!;
        loadImage(src)
          .then((url) => { if (!gone) img.src = url; })
          .catch(() => { if (!gone) img.alt = `Image not found: ${src}`; });
      }
    }
    return () => { gone = true; };
  }, [html, theme, loadImage]);

  const onClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute("href");
    if (!href) return;
    if (/^https?:\/\//.test(href)) openUrl(href);
    else if (onLink && !/^[a-z][a-z0-9+.-]*:/i.test(href)) onLink(href);
  };

  // key: start from fresh HTML when the theme changes, so charts are drawn again in its colours.
  return <div key={theme} ref={box} className="md" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
});
