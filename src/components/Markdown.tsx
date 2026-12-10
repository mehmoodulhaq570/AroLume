import { memo, useMemo } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { openUrl } from "@tauri-apps/plugin-opener";

marked.setOptions({ gfm: true, breaks: false });

/** Renders Claude's markdown. Output is sanitized: model text never runs as script. */
export const Markdown = memo(function Markdown({ text, onLink }: { text: string; onLink?: (href: string) => void }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(text, { async: false })), [text]);

  const onClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute("href");
    if (!href) return;
    if (/^https?:\/\//.test(href)) openUrl(href);
    else if (onLink && !/^[a-z][a-z0-9+.-]*:/i.test(href)) onLink(href);
  };

  return <div className="md" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
});
