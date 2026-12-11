import { useState } from "react";

type Line = { kind: "add" | "del" | "ctx" | "gap"; text: string; n?: number };
export type Hunk = { lines: Line[]; added: number; removed: number };

export const DIFF_TOOLS = new Set(["Edit", "Write", "MultiEdit"]);
const CONTEXT = 2;

/** Line diff of one replacement: trims shared lines at the start and end, keeps a little context. */
function hunk(oldStr: string, newStr: string): Hunk {
  // A trailing newline ends the last line; it does not start another one.
  const lines_ = (t: string) => (t === "" ? [] : t.replace(/\n$/, "").split("\n"));
  const a = lines_(oldStr);
  const b = lines_(newStr);
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const lines: Line[] = [];
  if (s > CONTEXT) lines.push({ kind: "gap", text: "…" });
  for (const t of a.slice(Math.max(0, s - CONTEXT), s)) lines.push({ kind: "ctx", text: t });
  for (const t of a.slice(s, a.length - e)) lines.push({ kind: "del", text: t });
  // A new file starts at line 1, so its numbers are real. Edits do not know where they sit in the file.
  b.slice(s, b.length - e).forEach((t, i) => lines.push({ kind: "add", text: t, n: oldStr === "" ? s + i + 1 : undefined }));
  const tail = a.slice(a.length - e);
  for (const t of tail.slice(0, CONTEXT)) lines.push({ kind: "ctx", text: t });
  if (tail.length > CONTEXT) lines.push({ kind: "gap", text: "…" });
  return { lines, added: b.length - s - e, removed: a.length - s - e };
}

/** Turns an Edit, MultiEdit or Write input into hunks. Returns null for other tools. */
export function toHunks(name: string, input: Record<string, any> | null | undefined): Hunk[] | null {
  const i = input ?? {};
  if (name === "Edit" && typeof i.old_string === "string") {
    return [hunk(i.old_string, String(i.new_string ?? ""))];
  }
  if (name === "MultiEdit" && Array.isArray(i.edits)) {
    return i.edits.map((x: any) => hunk(String(x.old_string ?? ""), String(x.new_string ?? "")));
  }
  if (name === "Write" && typeof i.content === "string") {
    return [hunk("", i.content)];
  }
  return null;
}

/**
 * Hunks from Claude Code's structuredPatch ({oldStart, newStart, lines: ["+x", "-y", " z"]}), with real line numbers:
 * the new file's number for kept and added lines, the old file's number for removed ones.
 */
export function patchHunks(patch: unknown): Hunk[] | null {
  if (!Array.isArray(patch) || !patch.length) return null;
  const out: Hunk[] = [];
  for (const p of patch) {
    if (!Array.isArray(p?.lines) || typeof p.oldStart !== "number" || typeof p.newStart !== "number") return null;
    let o = p.oldStart;
    let n = p.newStart;
    const h: Hunk = { lines: [], added: 0, removed: 0 };
    for (const raw of p.lines as string[]) {
      if (typeof raw !== "string" || raw.startsWith("\\")) continue; // "\ No newline at end of file"
      const text = raw.slice(1);
      if (raw[0] === "+") (h.lines.push({ kind: "add", text, n: n++ }), h.added++);
      else if (raw[0] === "-") (h.lines.push({ kind: "del", text, n: o++ }), h.removed++);
      else h.lines.push({ kind: "ctx", text, n: (o++, n++) });
    }
    out.push(h);
  }
  return out;
}

export function diffCounts(hunks: Hunk[]) {
  return hunks.reduce((n, h) => ({ added: n.added + h.added, removed: n.removed + h.removed }), { added: 0, removed: 0 });
}

const sign = { add: "+", del: "-", ctx: " ", gap: " " } as const;

/** "src/a/b.ts" relative to the project folder; other paths stay as they are. */
export function relPath(p: string, cwd: string | null | undefined): string {
  if (!cwd) return p;
  const norm = (x: string) => x.replace(/\\/g, "/");
  const a = norm(p);
  const root = norm(cwd).replace(/\/$/, "") + "/";
  return a.toLowerCase().startsWith(root.toLowerCase()) ? a.slice(root.length) : p;
}

export function DiffCounts({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="diff-counts">
      <span className="plus">+{added}</span> <span className="minus">−{removed}</span>
    </span>
  );
}

/** Red/green lines. Long diffs start short with a "Show N more lines" button. */
export function DiffView({ hunks, initial = 12, max = 400 }: { hunks: Hunk[]; initial?: number; max?: number }) {
  const [all, setAll] = useState(false);
  const total = hunks.reduce((n, h) => n + h.lines.length, 0);
  const limit = all ? max : Math.min(initial, max);
  const numbered = hunks.some((h) => h.lines.some((l) => l.n !== undefined));
  let shown = 0;
  let hidden = 0;
  return (
    <div className="diff" role="group" aria-label="Changes">
      {hunks.map((h, hi) => (
        <div key={hi} className="diff-hunk">
          {h.lines.map((l, li) => {
            if (shown >= limit) {
              hidden++;
              return null;
            }
            shown++;
            return (
              <div key={li} className={`dl ${l.kind}`}>
                {numbered ? <span className="dl-num" aria-hidden="true">{l.n ?? ""}</span> : null}
                <span className="dl-sign" aria-hidden="true">{sign[l.kind]}</span>
                {l.text || " "}
              </div>
            );
          })}
        </div>
      ))}
      {hidden && !all && total > initial ? (
        <button type="button" className="diff-more" onClick={() => setAll(true)}>Show {hidden} more lines</button>
      ) : hidden ? (
        <div className="dl gap">… {hidden} more lines</div>
      ) : null}
    </div>
  );
}
