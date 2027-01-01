import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { unsavedFiles } from "./unsaved";
import { ProjectView, folderName } from "./ProjectView";
import { AppIcon } from "./components/AppIcon";
import { Confirm } from "./components/Confirm";
import { Welcome, rememberRecent } from "./components/Welcome";
import { TrustGate, TRUST_TEXT } from "./components/TrustGate";
import { isTrusted, trustFolder } from "./trust";
import { UpdateBanner } from "./components/UpdateBanner";
import { closeText, moveProject, workingProjects, type Overview, type Project, type ProjectSummary } from "./projects";

const PROJECTS_KEY = "projects";
const ACTIVE_KEY = "activeProject";
const OLD_FOLDER_KEY = "lastFolder";

let idSeq = 0;
const newId = () => `p${Date.now().toString(36)}${(idSeq++).toString(36)}`;

function loadProjects(): Project[] {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (raw) {
      const list = JSON.parse(raw) as Project[];
      if (Array.isArray(list)) return list.filter((p) => p && typeof p.id === "string" && typeof p.folder === "string");
    }
    // Before several projects existed, only the last folder was kept.
    const old = localStorage.getItem(OLD_FOLDER_KEY);
    if (old) return [{ id: newId(), folder: old }];
  } catch {
    /* start empty */
  }
  return [];
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* not critical */
  }
}

/** "my-project" -> "MP", "api" -> "AP" */
function initials(folder: string): string {
  const words = folderName(folder).split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] ?? "?").slice(0, 2).toUpperCase();
}

function statusText(s: ProjectSummary | undefined): string {
  if (!s) return "Starting";
  if (s.pending > 0) return "Waiting for permission";
  switch (s.status) {
    case "busy":
      return "Working";
    case "starting":
      return "Starting";
    case "ready":
      return "Ready";
    case "asleep":
      return "Asleep (wakes when you open it)";
    case "exited":
      return "Stopped";
    default:
      return "Idle";
  }
}

const sameSummary =(a: ProjectSummary | undefined, b: ProjectSummary) =>
  !!a && a.status === b.status && a.pending === b.pending && a.pendingText === b.pendingText && a.model === b.model && a.tokens === b.tokens;

export default function App() {
  const [projects, setProjects] = useState<Project[]>(loadProjects);
  const [activeId, setActiveId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_KEY);
    } catch {
      return null;
    }
  });
  const [summaries, setSummaries] = useState<Record<string, ProjectSummary>>({});
  const [warning, setWarning] = useState<string | null>(null);
  const [memoryMb, setMemoryMb] = useState<number | null>(null);
  // Project whose close button was clicked, waiting for the user to confirm.
  const [closing, setClosing] = useState<string | null>(null);
  // Rail item being dragged, and the item it is over.
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  // A project is switching to a folder the user has not trusted yet.
  const [askTrust, setAskTrust] = useState<{ id: string; folder: string } | null>(null);
  // Trust is kept in storage; this only draws the page again after it changes.
  const [, setTrustTick] = useState(0);
  const [setupHelp, setSetupHelp] = useState(false);
  // What closing the window would lose: files with unsaved edits and projects where Claude is working.
  const [quitting, setQuitting] = useState<{ files: string[]; working: string[] } | null>(null);
  const summariesRef = useRef(summaries);
  summariesRef.current = summaries;
  useEffect(() => {
    const win = getCurrentWindow();
    const off = win.onCloseRequested((e) => {
      const files = unsavedFiles();
      const working = workingProjects(projectsRef.current, summariesRef.current).map((p) => folderName(p.folder));
      if (!files.length && !working.length) return;
      e.preventDefault();
      setQuitting({ files, working });
    });
    return () => void off.then((f) => f());
  }, []);
  useEffect(() => {
    if (!setupHelp) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setSetupHelp(false); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [setupHelp]);
  const closingProject = projects.find((p) => p.id === closing) ?? null;
  // Files with unsaved edits in the project being closed (the confirm box lists them).
  const closingUnsaved = closingProject ? unsavedFiles(closingProject.folder) : [];
  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  // Show the first project when none (or a removed one) is selected.
  const active = projects.find((p) => p.id === activeId) ?? projects[0] ?? null;

  useEffect(() => {
    save(PROJECTS_KEY, JSON.stringify(projects));
  }, [projects]);
  useEffect(() => {
    if (active) save(ACTIVE_KEY, active.id);
  }, [active]);

  const addProject = useCallback((folder: string, opts: { allowDuplicate: boolean }) => {
    const list = projectsRef.current;
    const existing = list.find((p) => p.folder.toLowerCase() === folder.toLowerCase());
    if (existing && !opts.allowDuplicate) {
      setActiveId(existing.id);
      return;
    }
    if (existing) {
      setWarning(`${folderName(folder)} is already open. Two sessions in one folder can overwrite each other's edits.`);
    }
    const p = { id: newId(), folder };
    setProjects((l) => [...l, p]);
    setActiveId(p.id);
  }, []);

  // A folder given on the command line is opened as a project (or switched to).
  useEffect(() => {
    invoke<string | null>("initial_folder").then((f) => {
      if (f) addProject(f, { allowDuplicate: false });
    });
  }, [addProject]);

  const pickProject = useCallback(async () => {
    const picked = await open({ directory: true, multiple: false, defaultPath: active?.folder });
    if (typeof picked === "string") addProject(picked, { allowDuplicate: true });
  }, [active, addProject]);

  const closeProject = useCallback((id: string) => {
    invoke("stop_session", { project: id }).catch(() => {});
    const closing = projectsRef.current.find((p) => p.id === id);
    if (closing) rememberRecent(closing.folder);
    setProjects((l) => l.filter((p) => p.id !== id));
    setSummaries((s) => {
      const { [id]: _gone, ...rest } = s;
      return rest;
    });
  }, []);

  const changeFolder = useCallback((id: string, folder: string) => {
    if (!isTrusted(folder)) return setAskTrust({ id, folder });
    setProjects((l) => l.map((p) => (p.id === id ? { ...p, folder } : p)));
  }, []);

  const onSummary = useCallback((id: string, s: ProjectSummary) => {
    setSummaries((all) => (sameSummary(all[id], s) ? all : { ...all, [id]: s }));
  }, []);

  // A click on a notification: show its project. ProjectView then picks the chat.
  useEffect(() => {
    const un = listen<{ key: string }>("notify://open", (e) => {
      const id = e.payload.key.slice(0, e.payload.key.lastIndexOf("#"));
      if (projectsRef.current.some((p) => p.id === id)) setActiveId(id);
    });
    return () => void un.then((f) => f());
  }, []);

  // Ctrl+1 to 9 switch project.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
      const n = Number(e.key);
      const target = Number.isInteger(n) && n >= 1 && n <= 9 ? projectsRef.current[n - 1] : undefined;
      if (target) {
        e.preventDefault();
        e.stopPropagation();
        setActiveId(target.id);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Measure memory every 10 seconds while the window is shown.
  useEffect(() => {
    const read = () => {
      if (!document.hidden) invoke<number>("memory_mb").then(setMemoryMb).catch(() => {});
    };
    read();
    const t = setInterval(read, 10_000);
    return () => clearInterval(t);
  }, []);

  const all = Object.values(summaries);
  const overview: Overview = {
    working: all.filter((s) => (s.status === "busy" || s.status === "starting") && s.pending === 0).length,
    needsYou: all.filter((s) => s.pending > 0).length,
    asleep: all.filter((s) => s.status === "asleep").length,
    memoryMb,
  };

  // Another project is waiting for the user.
  const waitingIndex = projects.findIndex((p) => p.id !== active?.id && (summaries[p.id]?.pending ?? 0) > 0);
  const waiting = waitingIndex >= 0 ? projects[waitingIndex] : null;

  return (
    <div className="app">
      <nav className="rail" aria-label="Projects">
        <div className="rail-logo" aria-hidden="true">
          <AppIcon size={30} />
        </div>
        {projects.map((p, i) => {
          const s = summaries[p.id];
          const isActive = p.id === active?.id;
          const status = isTrusted(p.folder) ? statusText(s) : "Not opened: asks if you trust the folder";
          const state = s?.pending ? "warn" : s?.status === "busy" || s?.status === "starting" ? "busy" : s?.status === "ready" ? "ready" : "off";
          return (
            <div
              key={p.id}
              className={`rail-item${isActive ? " active" : ""}${p.id === dragId ? " dragging" : ""}${dragId && p.id === overId && p.id !== dragId ? (projects.findIndex((x) => x.id === dragId) > i ? " drop-above" : " drop-below") : ""}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                setDragId(p.id);
              }}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOverId(p.id);
              }}
              onDrop={(e) => {
                if (!dragId) return;
                e.preventDefault();
                setProjects((l) => moveProject(l, dragId, i));
              }}
              onDragEnd={() => {
                setDragId(null);
                setOverId(null);
              }}
            >
              <button
                className="rail-btn"
                onClick={() => setActiveId(p.id)}
                onKeyDown={(e) => {
                  if (!e.altKey || e.ctrlKey || e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                  e.preventDefault();
                  setProjects((l) => moveProject(l, p.id, i + (e.key === "ArrowUp" ? -1 : 1)));
                  // Moving the element in the page can drop its focus.
                  const btn = e.currentTarget;
                  requestAnimationFrame(() => btn.focus());
                }}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                aria-current={isActive ? "true" : undefined}
                aria-label={`${folderName(p.folder)}: ${status}${i < 9 ? `. Ctrl+${i + 1}` : ""}`}
                title={`${folderName(p.folder)}\n${p.folder}\n${status}${i < 9 ? `\nCtrl+${i + 1}` : ""}${projects.length > 1 ? "\nDrag to move, or Alt+Up / Alt+Down" : ""}`}
              >
                {initials(p.folder)}
                {s?.pending ? <span className="rail-badge">{s.pending}</span> : <span className={`rail-dot ${state}`} />}
              </button>
              <span className="rail-name" aria-hidden="true" onClick={() => setActiveId(p.id)}>{folderName(p.folder)}</span>
              <button className="rail-x" onClick={() => setClosing(p.id)} aria-label={`Close ${folderName(p.folder)}`} title="Close project">×</button>
            </div>
          );
        })}
        <button className="rail-add" onClick={pickProject} aria-label="Add a project folder" title="Add a project folder">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
        </button>
        <span className="rail-grow" />
        <button className="rail-help" onClick={() => setSetupHelp(true)} aria-label="Setup help" title="Setup help: what AroLume needs and how to use it">?</button>
        <div className="rail-hint">Ctrl+1<br />to 9</div>
      </nav>

      <div className="stage">
        <UpdateBanner working={overview.working} />
        {warning ? (
          <div className="banner banner-warn" role="status">
            <span>{warning}</span>
            <button className="banner-btn" onClick={() => setWarning(null)}>Dismiss</button>
          </div>
        ) : null}
        {waiting ? (
          <div className="banner banner-attn" role="status">
            <span className="banner-mark">{initials(waiting.folder)}</span>
            <span>
              <b>{folderName(waiting.folder)}</b> is waiting for permission
              {summaries[waiting.id]?.pendingText ? <> to use <code>{summaries[waiting.id]?.pendingText}</code></> : null}
            </span>
            <button className="banner-btn" onClick={() => setActiveId(waiting.id)}>
              Switch{waitingIndex < 9 ? <kbd>Ctrl+{waitingIndex + 1}</kbd> : null}
            </button>
          </div>
        ) : null}

        {/* Fixed order: moving a view in the page would reset its scroll positions. */}
        {[...projects].sort((a, b) => (a.id < b.id ? -1 : 1)).map((p) => !isTrusted(p.folder) ? (
          p.id === active?.id ? (
            <TrustGate
              key={p.id}
              folder={p.folder}
              onTrust={() => {
                trustFolder(p.folder);
                setTrustTick((t) => t + 1);
              }}
              onClose={() => setProjects((l) => l.filter((x) => x.id !== p.id))}
            />
          ) : null
        ) : (
          <ProjectView
            key={p.id}
            id={p.id}
            folder={p.folder}
            active={p.id === active?.id}
            overview={overview}
            onFolder={(f) => changeFolder(p.id, f)}
            onSummary={onSummary}
          />
        ))}

        {projects.length === 0 ? (
          <Welcome onOpen={pickProject} onOpenFolder={(f) => addProject(f, { allowDuplicate: false })} />
        ) : null}
      </div>

      {setupHelp ? (
        <div className="qo-veil setup-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) setSetupHelp(false); }}>
          <div className="setup-box" role="dialog" aria-label="Setup help">
            <Welcome onOpen={() => { setSetupHelp(false); pickProject(); }} onOpenFolder={(f) => { setSetupHelp(false); addProject(f, { allowDuplicate: false }); }} onClose={() => setSetupHelp(false)} />
          </div>
        </div>
      ) : null}

      {quitting ? (
        <Confirm
          title="Close AroLume?"
          body={
            <>
              {quitting.working.length ? (
                <p>
                  Claude is still working or waiting for you in <b>{quitting.working.join(", ")}</b>. Closing stops it in the middle of the task. You can open the chat again later with /resume.
                </p>
              ) : null}
              {quitting.files.length ? (
                <>
                  {quitting.files.length === 1 ? "This file has unsaved changes:" : `${quitting.files.length} files have unsaved changes:`}
                  <ul className="confirm-files">{quitting.files.slice(0, 6).map((f, i) => <li key={i}>{f}</li>)}</ul>
                  {quitting.files.length > 6 ? `and ${quitting.files.length - 6} more. ` : null}Closing loses them.
                </>
              ) : null}
            </>
          }
          yes={quitting.files.length ? "Close without saving" : "Close anyway"}
          danger
          onYes={() => void getCurrentWindow().destroy()}
          onNo={() => setQuitting(null)}
        />
      ) : null}

      {askTrust ? (
        <Confirm
          title={`Do you trust ${folderName(askTrust.folder)}?`}
          body={<><p className="mono">{askTrust.folder}</p>{TRUST_TEXT}</>}
          yes="Trust and open"
          onYes={() => {
            trustFolder(askTrust.folder);
            setAskTrust(null);
            changeFolder(askTrust.id, askTrust.folder);
          }}
          onNo={() => setAskTrust(null)}
        />
      ) : null}

      {closingProject ? (
        <Confirm
          title={`Close ${folderName(closingProject.folder)}?`}
          body={
            closingUnsaved.length ? (
              <>
                {closingUnsaved.length === 1 ? "This file has unsaved changes:" : `${closingUnsaved.length} files have unsaved changes:`}
                <ul className="confirm-files">{closingUnsaved.slice(0, 6).map((f, i) => <li key={i}>{f}</li>)}</ul>
                {closingUnsaved.length > 6 ? `and ${closingUnsaved.length - 6} more. ` : null}Closing loses them. {closeText(summaries[closingProject.id])}
              </>
            ) : (
              closeText(summaries[closingProject.id])
            )
          }
          yes={closingUnsaved.length ? "Close without saving" : "Close project"}
          danger={closingUnsaved.length > 0 || summaries[closingProject.id]?.status === "busy"}
          onYes={() => {
            closeProject(closingProject.id);
            setClosing(null);
          }}
          onNo={() => setClosing(null)}
        />
      ) : null}
    </div>
  );
}
