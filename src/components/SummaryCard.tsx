import { useContext } from "react";
import type { Item } from "../claude/useClaude";
import { DiffCounts, diffCounts, patchHunks, relPath, toHunks } from "./DiffView";
import { OpenFileContext } from "./OpenFile";

export type FileEdit = { path: string; added: number; removed: number };

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit"]);

/**
 * Files each finished reply changed, keyed by the reply's last item.
 * A reply runs from one user message to the next; the last one counts only once Claude is done.
 */
export function editsByTurn(items: Item[], cwd: string | null, done: boolean): Map<string, FileEdit[]> {
  const out = new Map<string, FileEdit[]>();
  let files = new Map<string, FileEdit>();
  let lastKey = "";
  const flush = () => {
    if (lastKey && files.size) out.set(lastKey, [...files.values()]);
    files = new Map();
    lastKey = "";
  };
  for (const it of items) {
    if (it.kind === "user") {
      flush();
      continue;
    }
    lastKey = it.key;
    if (it.kind !== "tool" || it.status !== "done" || !EDIT_TOOLS.has(it.name) || typeof it.input?.file_path !== "string") continue;
    const path = relPath(it.input.file_path, cwd).replace(/\\/g, "/");
    const n = diffCounts(patchHunks(it.patch) ?? toHunks(it.name, it.input) ?? []);
    const f = files.get(path) ?? { path, added: 0, removed: 0 };
    files.set(path, { path, added: f.added + n.added, removed: f.removed + n.removed });
  }
  if (done) flush();
  return out;
}

/** The card at the end of a reply that changed files. */
export function SummaryCard({ files, onOpenChanges }: { files: FileEdit[]; onOpenChanges?: () => void }) {
  const open = useContext(OpenFileContext);
  const added = files.reduce((n, f) => n + f.added, 0);
  const removed = files.reduce((n, f) => n + f.removed, 0);
  return (
    <div className="sum-card">
      <div className="sum-head">
        <b>{files.length} file{files.length > 1 ? "s" : ""} changed</b>
        <DiffCounts added={added} removed={removed} />
        <span className="sum-sp" />
        {onOpenChanges ? <button className="sum-btn" onClick={onOpenChanges}>Open Changes</button> : null}
      </div>
      {files.map((f) => {
        const i = f.path.lastIndexOf("/");
        return (
          <button key={f.path} className="sum-row" onClick={() => open(f.path)} title={`Open ${f.path}`}>
            <span className="sum-name">
              {i >= 0 ? <span className="sum-dir">{f.path.slice(0, i + 1)}</span> : null}
              {f.path.slice(i + 1)}
            </span>
            <DiffCounts added={f.added} removed={f.removed} />
          </button>
        );
      })}
    </div>
  );
}
