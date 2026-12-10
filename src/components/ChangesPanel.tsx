export type Change = { path: string; status: string; staged: boolean; added: number; removed: number };

function split(p: string) {
  const i = p.lastIndexOf("/");
  return i < 0 ? { name: p, dir: "" } : { name: p.slice(i + 1), dir: p.slice(0, i) };
}

/** Files that differ from git HEAD. `touched` holds files Claude edited in this chat. */
export function ChangesPanel({
  changes, branch, touched, onRefresh, onClose, onOpen,
}: {
  changes: Change[];
  branch: string;
  touched: Set<string>;
  onRefresh: () => void;
  onClose: () => void;
  onOpen: (path: string) => void;
}) {
  const staged = changes.filter((c) => c.staged);
  const unstaged = changes.filter((c) => !c.staged);
  const files = new Set(changes.map((c) => c.path)).size;
  const added = changes.reduce((n, c) => n + c.added, 0);
  const removed = changes.reduce((n, c) => n + c.removed, 0);
  const row = (c: Change) => {
    const { name, dir } = split(c.path);
    return (
      <div key={`${c.staged}:${c.path}`} className="chg-row" title={c.path} onClick={() => c.status !== "D" && onOpen(c.path)} role="button">
        <span className={`chg-st st-${c.status}`}>{c.status}</span>
        <span className="chg-name">{name}{dir ? <span className="chg-dir"> {dir}</span> : null}</span>
        {touched.has(c.path) ? <span className="chg-tag">Claude</span> : null}
      </div>
    );
  };
  const group = (label: string, rows: Change[]) =>
    rows.length ? (
      <>
        <div className="chg-group">{label}<span className="chg-n">{rows.length}</span></div>
        {rows.map(row)}
      </>
    ) : null;
  return (
    <aside className="chg-panel" aria-label="Changes">
      <div className="chg-top">
        <span className="chg-title">Changes</span>
        <span className="chg-branch">{branch}</span>
        <button className="chg-x" onClick={onRefresh} title="Refresh" aria-label="Refresh">⟳</button>
        <button className="chg-x" onClick={onClose} title="Close" aria-label="Close">✕</button>
      </div>
      <div className="chg-list">
        {changes.length === 0 ? <div className="chg-empty">No changes. Working tree matches HEAD.</div> : null}
        {group("Staged", staged)}
        {group("Changes", unstaged)}
      </div>
      {changes.length ? (
        <div className="chg-foot">
          <span className="add">+{added}</span> <span className="del">−{removed}</span> across {files} file{files > 1 ? "s" : ""}
        </div>
      ) : null}
    </aside>
  );
}
