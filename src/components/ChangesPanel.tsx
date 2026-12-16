import { useState, type ReactNode } from "react";

export type Change = { path: string; status: string; staged: boolean; added: number; removed: number };
export type FileAction = "stage" | "unstage" | "discard";

function split(p: string) {
  const i = p.lastIndexOf("/");
  return i < 0 ? { name: p, dir: "" } : { name: p.slice(i + 1), dir: p.slice(0, i) };
}

/** Undo puts a file back as it is in HEAD, so it only makes sense for files HEAD has. */
export const canDiscard = (c: Change) => c.status === "M" || c.status === "D";

/** The rows a tab shows: everything git sees, or only files Claude edited in this chat. */
export function tabRows(changes: Change[], touched: Set<string>, tab: "all" | "session") {
  return tab === "all" ? changes : changes.filter((c) => touched.has(c.path));
}

/** Files that differ from git HEAD. `touched` holds files Claude edited in this chat. */
export function ChangesPanel({
  changes, branch, touched, switcher, onRefresh, onClose, onOpen, onAction,
}: {
  changes: Change[];
  branch: string;
  touched: Set<string>;
  switcher?: ReactNode;
  onRefresh: () => void;
  onClose: () => void;
  onOpen: (path: string) => void;
  onAction: (path: string, action: FileAction) => Promise<void>;
}) {
  const [tab, setTab] = useState<"all" | "session">("all");
  const [ask, setAsk] = useState<Change | null>(null);
  const [error, setError] = useState("");
  const shown = tabRows(changes, touched, tab);
  const sessionCount = new Set(tabRows(changes, touched, "session").map((c) => c.path)).size;
  const allCount = new Set(changes.map((c) => c.path)).size;
  const staged = shown.filter((c) => c.staged);
  const unstaged = shown.filter((c) => !c.staged);
  const files = new Set(shown.map((c) => c.path)).size;
  const added = shown.reduce((n, c) => n + c.added, 0);
  const removed = shown.reduce((n, c) => n + c.removed, 0);

  const run = (path: string, action: FileAction) => {
    setError("");
    onAction(path, action).catch((e) => setError(String(e)));
  };
  const btn = (label: string, title: string, onClick: () => void) => (
    <button
      className="chg-act"
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {label}
    </button>
  );
  const row = (c: Change) => {
    const { name, dir } = split(c.path);
    return (
      <div key={`${c.staged}:${c.path}`} className="chg-row" title={c.path} onClick={() => c.status !== "D" && onOpen(c.path)} role="button">
        <span className={`chg-st st-${c.status}`}>{c.status}</span>
        <span className="chg-name">{name}{dir ? <span className="chg-dir"> {dir}</span> : null}</span>
        {touched.has(c.path) ? <span className="chg-tag">Claude</span> : null}
        <span className="chg-acts">
          {c.staged ? (
            btn("−", "Unstage", () => run(c.path, "unstage"))
          ) : (
            <>
              {canDiscard(c) ? btn("↶", "Undo changes", () => setAsk(c)) : null}
              {btn("+", "Stage", () => run(c.path, "stage"))}
            </>
          )}
        </span>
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
        {switcher ?? <span className="chg-title">Changes</span>}
        <span className="chg-branch">{branch}</span>
        <button className="chg-x" onClick={onRefresh} title="Refresh" aria-label="Refresh">⟳</button>
        <button className="chg-x" onClick={onClose} title="Close" aria-label="Close">✕</button>
      </div>
      <div className="chg-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "all"} className={`chg-tab${tab === "all" ? " on" : ""}`} onClick={() => setTab("all")} title="Every file git sees as changed">
          Working tree <span className="chg-tab-n">{allCount}</span>
        </button>
        <button role="tab" aria-selected={tab === "session"} className={`chg-tab${tab === "session" ? " on" : ""}`} onClick={() => setTab("session")} title="Only files Claude changed in this chat">
          This session <span className="chg-tab-n">{sessionCount}</span>
        </button>
      </div>
      {error ? <div className="chg-error" role="alert">{error}</div> : null}
      <div className="chg-list">
        {shown.length === 0 ? (
          <div className="chg-empty">{tab === "all" ? "No changes. Working tree matches HEAD." : "Claude hasn't changed any files in this chat."}</div>
        ) : null}
        {group("Staged", staged)}
        {group("Changes", unstaged)}
      </div>
      {shown.length ? (
        <div className="chg-foot">
          <span className="add">+{added}</span> <span className="del">−{removed}</span> across {files} file{files > 1 ? "s" : ""}
        </div>
      ) : null}
      {ask ? (
        <div className="chg-confirm" role="alertdialog" aria-label="Undo changes" onKeyDown={(e) => e.key === "Escape" && setAsk(null)}>
          <b>Discard changes to {split(ask.path).name}?</b>
          <p>The file goes back to how it was at the last commit. This can't be undone.</p>
          <div className="chg-confirm-acts">
            <button className="btn" autoFocus onClick={() => setAsk(null)}>Cancel</button>
            <button
              className="btn danger"
              onClick={() => {
                run(ask.path, "discard");
                setAsk(null);
              }}
            >
              Discard
            </button>
          </div>
        </div>
      ) : null}
    </aside>
  );
}
