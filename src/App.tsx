import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { useClaude, type PermissionDecision, type PermissionMode, type PermissionRequest } from "./claude/useClaude";
import { Chat } from "./components/Chat";
import { Composer, prettyModel } from "./components/Composer";
import { TerminalPanel } from "./components/TerminalPanel";
import { ChangesPanel, type Change } from "./components/ChangesPanel";
import { relPath } from "./components/DiffView";

const FOLDER_KEY = "lastFolder";

function loadFolder(): string | null {
  try {
    return localStorage.getItem(FOLDER_KEY);
  } catch {
    return null;
  }
}

function saveFolder(f: string) {
  try {
    localStorage.setItem(FOLDER_KEY, f);
  } catch {
    /* not critical */
  }
}

function shortAgo(secs: number): string {
  const m = Math.max(0, Math.round((Date.now() / 1000 - secs) / 60));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 60 * 24) return `${Math.round(m / 60)}h`;
  return new Date(secs * 1000).toLocaleDateString("en", { month: "short", day: "numeric" });
}

const isToday = (secs: number) => new Date(secs * 1000).toDateString() === new Date().toDateString();

const folderName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

// Parent folders only, shortened in the middle: D:\Projects\...\foo\bar -> D:\Projects\…\foo
function shortPath(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  const parent = parts.slice(0, -1);
  if (parent.length <= 2) return parent.join("\\");
  return `${parent[0]}\\…\\${parent[parent.length - 1]}`;
}

export default function App() {
  const { state, start: startRaw, send, interrupt, respond: respondRaw, setMode: setModeLive } = useClaude();
  const [modelPick, setModelPick] = useState("");
  const [mode, setMode] = useState<PermissionMode>("default");
  // Refs keep `start` stable, so changing the mode never restarts the session by itself.
  const picks = useRef({ model: "", mode: "default" as PermissionMode });
  picks.current = { model: modelPick, mode };
  const start = useCallback(
    (cwd: string) => startRaw(cwd, { model: picks.current.model || undefined, mode: picks.current.mode }),
    [startRaw],
  );
  const [folder, setFolder] = useState<string | null>(loadFolder);
  const [termOpen, setTermOpen] = useState(false);
  const [termCount, setTermCount] = useState(0);
  const [changesOpen, setChangesOpen] = useState(false);
  const [changes, setChanges] = useState<Change[]>([]);
  const [git, setGit] = useState<{ branch: string; changed: number } | null>(null);

  // Ctrl+` shows or hides the terminal, even while a terminal has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === "`" || e.code === "Backquote")) {
        e.preventDefault();
        e.stopPropagation();
        setTermOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // A folder given on the command line wins over the last one used.
  useEffect(() => {
    invoke<string | null>("initial_folder").then((f) => {
      if (f) {
        saveFolder(f);
        setFolder(f);
      }
    });
  }, []);

  useEffect(() => {
    if (folder) start(folder);
  }, [folder, start]);

  const pickFolder = useCallback(async () => {
    const picked = await open({ directory: true, multiple: false, defaultPath: folder ?? undefined });
    if (typeof picked === "string") {
      saveFolder(picked);
      if (picked === folder) start(picked);
      else setFolder(picked);
    }
  }, [folder, start]);

  const [past, setPast] = useState<{ id: string; title: string; modified: number }[]>([]);
  // Refresh the list when a folder opens and after each turn, once the CLI has written the file.
  useEffect(() => {
    if (!folder || (state.status !== "ready" && state.status !== "exited")) return;
    invoke<typeof past>("list_sessions", { cwd: folder }).then(setPast).catch(() => setPast([]));
  }, [folder, state.status]);

  // Branch and changed files for the status bar, refreshed after each turn.
  useEffect(() => {
    if (!folder || (state.status !== "ready" && state.status !== "exited")) return;
    invoke<{ branch: string; changed: number } | null>("git_info", { cwd: folder }).then(setGit).catch(() => setGit(null));
  }, [folder, state.status]);

  const refreshChanges = useCallback(() => {
    if (!folder) return;
    invoke<Change[] | null>("git_changes", { cwd: folder }).then((c) => setChanges(c ?? [])).catch(() => setChanges([]));
  }, [folder]);
  // Refresh after each turn and whenever a file-editing tool finishes.
  const doneEdits = state.items.filter((i) => i.kind === "tool" && i.status !== "running" && ["Edit", "Write", "MultiEdit"].includes(i.name)).length;
  useEffect(() => {
    if (changesOpen && git) refreshChanges();
  }, [changesOpen, git, doneEdits, refreshChanges]);
  useEffect(() => {
    if (!changesOpen) return;
    window.addEventListener("focus", refreshChanges);
    return () => window.removeEventListener("focus", refreshChanges);
  }, [changesOpen, refreshChanges]);
  const touched = new Set<string>();
  for (const i of state.items)
    if (i.kind === "tool" && ["Edit", "Write", "MultiEdit"].includes(i.name) && typeof i.input?.file_path === "string")
      touched.add(relPath(i.input.file_path, folder).replace(/\\/g, "/"));

  const resume = useCallback(
    (id: string) => {
      if (folder) startRaw(folder, { model: picks.current.model || undefined, mode: picks.current.mode, resume: id });
    },
    [folder, startRaw],
  );

  const pickModel = useCallback(
    (m: string) => {
      setModelPick(m);
      picks.current.model = m;
      if (folder) start(folder);
    },
    [folder, start],
  );

  const pickMode = useCallback(
    (m: PermissionMode) => {
      setMode(m);
      setModeLive(m);
    },
    [setModeLive],
  );

  // "Allow all edits this session" changes the mode inside the CLI; keep the picker in step.
  const respond = useCallback(
    (req: PermissionRequest, d: PermissionDecision) => {
      if (d.behavior === "allow" && d.permissions) {
        const m = d.permissions.find((x) => x.type === "setMode")?.mode;
        if (m === "acceptEdits" || m === "plan" || m === "default") setMode(m);
      }
      if (d.behavior === "allow" && d.always) {
        const m = req.suggestions.find((x) => x.type === "setMode")?.mode;
        if (m === "acceptEdits" || m === "plan" || m === "default") setMode(m);
      }
      return respondRaw(req, d);
    },
    [respondRaw],
  );

  const newSession = useCallback(() => {
    if (folder) start(folder);
    else pickFolder();
  }, [folder, start, pickFolder]);

  // Esc stops the current turn.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inTerminal = (e.target as HTMLElement | null)?.closest?.(".term-panel");
      if (e.key === "Escape" && state.status === "busy" && !inTerminal) interrupt();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.status, interrupt]);

  const others = past.filter((p) => p.id !== state.sessionId);
  const firstUser = state.items.find((i) => i.kind === "user");
  const title = firstUser && firstUser.kind === "user" ? firstUser.text : "New session";

  return (
    <div className="app">
      <header className="titlebar">
        <div className="brand">
          <span className="brand-mark">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--on-accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="5 16 11 11 5 6" /><line x1="13" y1="18" x2="19" y2="18" /></svg>
          </span>
          <span>Claude Terminal</span>
        </div>
        <div className="titlebar-center">
          <button className="folder" onClick={pickFolder} title={folder ? `${folder}\nClick to change folder` : "Choose a folder"}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
            {folder ? (
              <>
                <span className="folder-name">{folderName(folder)}</span>
                <span className="folder-path">{shortPath(folder)}</span>
              </>
            ) : (
              "Open a folder"
            )}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
          </button>
        </div>
        <div className="titlebar-right">
        {git ? (
          <button className={`title-btn${changesOpen ? " on" : ""}`} onClick={() => setChangesOpen((o) => !o)} aria-pressed={changesOpen} title="Changed files">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="6" y1="3" x2="6" y2="15" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M18 9a9 9 0 0 1-9 9" /></svg>
            Changes
            {git.changed ? <span className="chg-badge">{git.changed}</span> : null}
          </button>
        ) : null}
        <button
          className={`title-btn${termOpen ? " on" : ""}`}
          onClick={() => setTermOpen((o) => !o)}
          aria-pressed={termOpen}
          title="Terminal (Ctrl+`)"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><polyline points="7 9 10 12 7 15" /><line x1="12" y1="15" x2="16" y2="15" /></svg>
          Terminal
          <kbd>Ctrl+`</kbd>
        </button>
        </div>
      </header>

      <div className="body">
        <aside className="sidebar">
          <button className="btn-new" onClick={newSession}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            New session
          </button>
          {folder ? (
            <>
              <div className="session active">
                <span className="sdot" aria-hidden="true" />
                <span className="session-title">{title}</span>
              </div>
              {[
                { label: "Today", rows: others.filter((p) => isToday(p.modified)) },
                { label: "Earlier", rows: others.filter((p) => !isToday(p.modified)) },
              ].map((g) =>
                g.rows.length ? (
                  <div key={g.label} className="side-group">
                    <div className="side-label">{g.label}</div>
                    {g.rows.map((p) => (
                      <button key={p.id} className="session past" onClick={() => resume(p.id)} title={p.title}>
                        <span className="session-title">{p.title}</span>
                        <span className="session-sub">{shortAgo(p.modified)}</span>
                      </button>
                    ))}
                  </div>
                ) : null,
              )}
            </>
          ) : null}
        </aside>

        <main className="main">
          {folder ? (
            <>
              <Chat items={state.items} status={state.status} pending={state.pending} onAnswer={respond} folderName={folderName(folder)} cwd={folder} onStarter={send} />
              <Composer
                status={state.status}
                model={state.model}
                modelPick={modelPick}
                canPickModel={!state.items.some((i) => i.kind === "user")}
                onModel={pickModel}
                mode={mode}
                onMode={pickMode}
                cwd={folder}
                contextTokens={state.contextTokens}
                onSend={send}
                onStop={interrupt}
              />
            </>
          ) : (
            <div className="empty center">
              <h2>Open a project folder</h2>
              <p>Claude works inside the folder you choose.</p>
              <button className="btn-primary" onClick={pickFolder}>Choose folder</button>
            </div>
          )}
          <TerminalPanel open={termOpen} cwd={folder} onClose={() => setTermOpen(false)} onCount={setTermCount} />
        </main>
        {changesOpen && folder && git ? (
          <ChangesPanel changes={changes} branch={git.branch} touched={touched} onRefresh={refreshChanges} onClose={() => setChangesOpen(false)} />
        ) : null}
      </div>

      {folder ? (
        <footer className="statusbar">
          {git ? (
            <span className="sb-item">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="6" y1="3" x2="6" y2="15" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M18 9a9 9 0 0 1-9 9" /></svg>
              {git.branch}{git.changed ? ` · ${git.changed} changed` : ""}
            </span>
          ) : null}
          {termCount > 0 ? <span>{termCount} terminal{termCount > 1 ? "s" : ""} running</span> : null}
          <span className="sb-right" />
          {state.contextTokens > 0 ? <span>{Math.round(state.contextTokens / 1000)}k / 200k tokens</span> : null}
          {state.model ? <span>{prettyModel(state.model)}</span> : null}
        </footer>
      ) : null}
    </div>
  );
}
