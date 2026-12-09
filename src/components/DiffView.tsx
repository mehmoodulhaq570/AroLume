type Line = { kind: "add" | "del" | "ctx" | "gap"; text: string };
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
  for (const t of b.slice(s, b.length - e)) lines.push({ kind: "add", text: t });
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

export function diffCounts(hunks: Hunk[]) {
  return hunks.reduce((n, h) => ({ added: n.added + h.added, removed: n.removed + h.removed }), { added: 0, removed: 0 });
}

const sign = { add: "+", del: "-", ctx: " ", gap: " " } as const;

export function DiffView({ hunks, max = 400 }: { hunks: Hunk[]; max?: number }) {
  let shown = 0;
  let hidden = 0;
  return (
    <div className="diff" role="group" aria-label="Changes">
      {hunks.map((h, hi) => (
        <div key={hi} className="diff-hunk">
          {h.lines.map((l, li) => {
            if (shown >= max) {
              hidden++;
              return null;
            }
            shown++;
            return (
              <div key={li} className={`dl ${l.kind}`}>
                <span className="dl-sign" aria-hidden="true">{sign[l.kind]}</span>
                {l.text || " "}
              </div>
            );
          })}
        </div>
      ))}
      {hidden ? <div className="dl gap">… {hidden} more lines</div> : null}
    </div>
  );
}
