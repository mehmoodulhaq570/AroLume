import { useCallback, useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { useClaude } from "./claude/useClaude";
import { Chat } from "./components/Chat";
import { Composer } from "./components/Composer";
import { TerminalPanel } from "./components/TerminalPanel";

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

const folderName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

export default function App() {
  const { state, start, send, interrupt, respond } = useClaude();
  const [folder, setFolder] = useState<string | null>(loadFolder);
  const [termOpen, setTermOpen] = useState(false);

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

  const firstUser = state.items.find((i) => i.kind === "user");
  const title = firstUser && firstUser.kind === "user" ? firstUser.text : "New session";

  return (
    <div className="app">
      <header className="titlebar">
        <div className="brand">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5" /><line x1="12" y1="19" x2="20" y2="19" /></svg>
          <span>Claude Terminal</span>
        </div>
        <div className="titlebar-center">
          <button className="folder" onClick={pickFolder} title="Change folder">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
            {folder ?? "Open a folder"}
          </button>
        </div>
        <button
          className={`title-btn${termOpen ? " on" : ""}`}
          onClick={() => setTermOpen((o) => !o)}
          aria-pressed={termOpen}
          title="Terminal (Ctrl+`)"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><polyline points="7 9 10 12 7 15" /><line x1="12" y1="15" x2="16" y2="15" /></svg>
          Terminal
        </button>
      </header>

      <div className="body">
        <aside className="sidebar">
          <button className="btn-new" onClick={newSession}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            New session
          </button>
          {folder ? (
            <>
              <div className="side-label">Current</div>
              <div className="session active">
                <span className="session-title">{title}</span>
                <span className="session-sub">{folderName(folder)}</span>
              </div>
              <p className="side-hint">Past sessions will show here (step 6).</p>
            </>
          ) : null}
        </aside>

        <main className="main">
          {folder ? (
            <>
              <Chat items={state.items} status={state.status} pending={state.pending} onAnswer={respond} />
              <Composer
                status={state.status}
                model={state.model}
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
          <TerminalPanel open={termOpen} cwd={folder} onClose={() => setTermOpen(false)} />
        </main>
      </div>
    </div>
  );
}
