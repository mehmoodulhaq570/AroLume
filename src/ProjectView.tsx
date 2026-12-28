import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProjectSummary, Overview } from "./projects";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isPermissionMode, isWorking, useClaude, type Attachment, type PermissionDecision, type PermissionMode, type PermissionRequest } from "./claude/useClaude";
import type { Account } from "./accounts";
import { Confirm } from "./components/Confirm";
import { Chat } from "./components/Chat";
import { QueueList, type Queued } from "./components/QueueList";
import { contextMax, Composer, fmtTokens, prettyModel } from "./components/Composer";
import { TerminalPanel } from "./components/TerminalPanel";
import { ChangesPanel, type Change, type FileAction } from "./components/ChangesPanel";
import { DocsPanel } from "./components/DocsPanel";
import { relPath } from "./components/DiffView";
import { FileView, type AskContext, type LeaveGuard } from "./components/FileView";
import { QuickOpen } from "./components/QuickOpen";
import { ResumePicker } from "./components/ResumePicker";
import { ChatMenu } from "./components/ChatMenu";
import { RenameChat } from "./components/RenameChat";
import { loadNames, namesMatching, saveName } from "./chatNames";
import { OpenFileContext } from "./components/OpenFile";
import { parseSlash, withAppCommands } from "./components/slash";
import { ThemeSwitch } from "./components/ThemeSwitch";
import { UsageMeter } from "./components/UsageMeter";
import { effortArgs, effortLevels, modelInfo, slashEffort, slashFast } from "./components/effort";

function shortAgo(secs: number): string {
  const m = Math.max(0, Math.round((Date.now() / 1000 - secs) / 60));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 60 * 24) return `${Math.round(m / 60)}h`;
  return new Date(secs * 1000).toLocaleDateString("en", { month: "short", day: "numeric" });
}

type PastChat = { id: string; title: string; modified: number };
/** A chat found by the search box; `snippet` is the text around the match. */
type FoundChat = PastChat & { snippet: string | null };

const isToday = (secs: number) => new Date(secs * 1000).toDateString() === new Date().toDateString();

export const folderName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

// Parent folders only, shortened in the middle: D:\Projects\...\foo\bar -> D:\Projects\…\foo
function shortPath(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  const parent = parts.slice(0, -1);
  if (parent.length <= 2) return parent.join("\\");
  return `${parent[0]}\\…\\${parent[parent.length - 1]}`;
}

/** Idle projects in the background stop their Claude process after this long. */
const SLEEP_AFTER_MS = 10 * 60 * 1000;

interface Props {
  id: string;
  folder: string;
  active: boolean;
  overview: Overview;
  onFolder: (folder: string) => void;
  onSummary: (id: string, s: ProjectSummary) => void;
}

/** Everything for one project: sessions, chat, terminals and changes. Stays mounted when you switch away. */
export function ProjectView({ id, folder, active, overview, onFolder, onSummary }: Props) {
  const { state, chatKey, background, show, close, start: startRaw, sleep, send: sendRaw, interrupt, respond: respondRaw, setMode: setModeLive, notice } = useClaude(id);
  const [modelPick, setModelPick] = useState("");
  const [mode, setMode] = useState<PermissionMode>("default");
  // "Allow everything" was confirmed for one folder only, so it never follows the project to another.
  // Done while rendering, so the start in the new folder already sees the safe mode.
  const [modeFolder, setModeFolder] = useState(folder);
  if (modeFolder !== folder) {
    setModeFolder(folder);
    if (mode === "bypassPermissions") setMode("default");
  }
  // MCP servers per project, off unless turned on: each one can hold hundreds of MB of RAM.
  const mcpKey = `ct.mcp:${folder}`;
  const [mcpSaved, setMcpSaved] = useState(() => ({ key: mcpKey, on: localStorage.getItem(mcpKey) === "on" }));
  // Read again from storage when the project's folder changes.
  const mcp = mcpSaved.key === mcpKey ? mcpSaved.on : localStorage.getItem(mcpKey) === "on";
  // Effort level ("" = the CLI's own setting) and fast mode, saved per project like MCP.
  const effortKey = `ct.effort:${folder}`;
  const fastKey = `ct.fast:${folder}`;
  const [effortSaved, setEffortSaved] = useState(() => ({ key: effortKey, v: localStorage.getItem(effortKey) ?? "" }));
  const effort = effortSaved.key === effortKey ? effortSaved.v : localStorage.getItem(effortKey) ?? "";
  const [fastSaved, setFastSaved] = useState(() => ({ key: fastKey, on: localStorage.getItem(fastKey) === "on" }));
  const fast = fastSaved.key === fastKey ? fastSaved.on : localStorage.getItem(fastKey) === "on";
  const [askFast, setAskFast] = useState(false);
  // The login this project uses: a config folder, or "" for the default (see accounts.rs).
  const accountKey = `ct.account:${folder}`;
  const [accountSaved, setAccountSaved] = useState(() => ({ key: accountKey, dir: localStorage.getItem(accountKey) ?? "" }));
  const account = accountSaved.key === accountKey ? accountSaved.dir : localStorage.getItem(accountKey) ?? "";
  const [accounts, setAccounts] = useState<Account[]>([]);
  useEffect(() => {
    invoke<Account[]>("list_accounts").then(setAccounts).catch(() => setAccounts([]));
  }, []);
  // "Allow everything" picked for the first time in this folder: asks before turning it on.
  const [askBypass, setAskBypass] = useState(false);
  // Refs keep `start` stable, so changing the mode never restarts the session by itself.
  const picks = useRef({ model: "", mode: "default" as PermissionMode, mcp: false, account: "", effort: "", fast: false, models: state.models });
  picks.current = { model: modelPick, mode, mcp, account, effort, fast, models: state.models };
  const opts = () => {
    const p = picks.current;
    return { model: p.model || undefined, mode: p.mode, mcp: p.mcp, account: p.account, ...effortArgs(modelInfo(p.models, p.model), p.effort, p.fast) };
  };
  const start = useCallback((cwd: string) => startRaw(cwd, opts()), [startRaw]);
  const root = useRef<HTMLDivElement>(null);
  const [termOpen, setTermOpen] = useState(false);
  const [termCount, setTermCount] = useState(0);
  const [panel, setPanel] = useState<"changes" | "docs" | null>(null);
  const changesOpen = panel === "changes";
  const docsOpen = panel === "docs";
  const setChangesOpen = (on: boolean | ((o: boolean) => boolean)) =>
    setPanel((p) => ((typeof on === "function" ? on(p === "changes") : on) ? "changes" : p === "changes" ? null : p));
  const [changes, setChanges] = useState<Change[]>([]);
  const [git, setGit] = useState<{ branch: string; changed: number } | null>(null);
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [quick, setQuick] = useState(false);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [attach, setAttach] = useState<AskContext | null>(null);
  const recentKey = `recentFiles:${folder}`;
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(recentKey) ?? "[]");
      return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  // Files opened from inside the file view (links), so Alt+Left can go back to them.
  const backStack = useRef<string[]>([]);
  // Set by the file view while it has unsaved edits. Anything that closes or swaps the file goes through `leave`.
  const leaveGuard: LeaveGuard = useRef(null);
  const leave = useCallback((go: () => void) => (leaveGuard.current ? leaveGuard.current(go) : go()), []);
  const open_ = useCallback(
    (path: string) => {
      const p = path.replace(/\\/g, "/");
      const show = () => {
        const cur = openFileRef.current;
        if (cur && cur !== p) backStack.current.push(cur);
        else if (!cur) backStack.current = [];
        setOpenFile(p);
        setRecent((r) => {
          const next = [p, ...r.filter((x) => x !== p)].slice(0, 20);
          try {
            localStorage.setItem(recentKey, JSON.stringify(next));
          } catch {
            /* not critical */
          }
          return next;
        });
      };
      setQuick(false);
      // `show` runs after Save or Discard, before the guard is cleared, so it must not ask again.
      if (openFileRef.current !== p) leave(show);
      else show();
    },
    [recentKey, leave],
  );

  // Ctrl+` shows or hides the terminal, even while a terminal has focus.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === "`" || e.code === "Backquote")) {
        e.preventDefault();
        e.stopPropagation();
        setTermOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active]);

  // Ctrl+P opens the file finder.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "p" && !(e.target as HTMLElement | null)?.closest?.(".term-panel")) {
        e.preventDefault();
        e.stopPropagation();
        setQuick((q) => !q);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active]);

  // The shown project starts its process right away. A background project starts asleep and
  // wakes on first click, so opening many projects does not start many processes.
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    if (activeRef.current) start(folder);
    else sleep();
  }, [folder, start, sleep]);

  // Waking resumes the old session, so the chat and Claude's memory of it come back.
  useEffect(() => {
    if (active && state.status === "asleep") {
      startRaw(folder, { ...opts(), resume: state.sessionId ?? undefined });
    }
  }, [active, state.status, state.sessionId, folder, startRaw]);

  // Put a background project to sleep after a while with nothing to do.
  useEffect(() => {
    if (active || state.status !== "ready") return;
    const t = setTimeout(sleep, SLEEP_AFTER_MS);
    return () => clearTimeout(t);
  }, [active, state.status, sleep]);

  // Tell the rail what this project is doing, hidden chats included.
  const asking = [state, ...background.map((b) => b.state)].flatMap((s) => s.pending);
  const busy = state.status === "busy" || background.some((b) => isWorking(b.state));
  const first = asking[0];
  const pendingText = first
    ? `${first.displayName}${typeof first.input.command === "string" ? ` ${first.input.command}` : typeof first.input.file_path === "string" ? ` ${relPath(first.input.file_path, folder)}` : ""}`
    : null;
  useEffect(() => {
    onSummary(id, { status: busy ? "busy" : state.status, pending: asking.length, pendingText, model: state.model, tokens: state.contextTokens });
  }, [id, onSummary, busy, state.status, asking.length, pendingText, state.model, state.contextTokens]);

  // Focus the message box when this project is shown.
  useEffect(() => {
    if (active) root.current?.querySelector<HTMLTextAreaElement>("textarea.prompt")?.focus();
  }, [active]);

  const pickFolder = useCallback(async () => {
    const picked = await open({ directory: true, multiple: false, defaultPath: folder });
    if (typeof picked === "string") {
      if (picked === folder) start(picked);
      // The open file belongs to the old folder: ask about unsaved edits, then close it.
      else
        leave(() => {
          setOpenFile(null);
          onFolder(picked);
        });
    }
  }, [folder, start, onFolder, leave]);

  const [past, setPast] = useState<PastChat[]>([]);
  // Refresh the list when a folder opens and after each turn, once the CLI has written the file.
  useEffect(() => {
    if (!folder || (state.status !== "ready" && state.status !== "exited")) return;
    let old = false; // answers can come back out of order
    invoke<typeof past>("list_sessions", { cwd: folder, account }).catch(() => []).then((l) => { if (!old) setPast(l); });
    return () => { old = true; };
  }, [folder, account, state.status, chatKey, background.length]);

  // Branch and changed files for the status bar, refreshed after each turn.
  useEffect(() => {
    if (!folder || (state.status !== "ready" && state.status !== "exited")) return;
    let old = false;
    invoke<{ branch: string; changed: number } | null>("git_info", { cwd: folder }).catch(() => null).then((g) => { if (!old) setGit(g); });
    return () => { old = true; };
  }, [folder, state.status]);

  const changesSeq = useRef(0);
  const refreshChanges = useCallback(() => {
    if (!folder) return;
    const n = ++changesSeq.current; // only the newest answer counts
    invoke<Change[] | null>("git_changes", { cwd: folder }).catch(() => null).then((c) => { if (n === changesSeq.current) setChanges(c ?? []); });
  }, [folder]);
  // Stage, unstage or undo from the Changes panel. `gitTick` reloads an open file the action changed.
  const [gitTick, setGitTick] = useState(0);
  const fileAction = useCallback(
    async (path: string, action: FileAction) => {
      if (!folder) return;
      try {
        await invoke("git_file_action", { cwd: folder, path, action });
      } finally {
        refreshChanges();
        setGitTick((t) => t + 1);
      }
    },
    [folder, refreshChanges],
  );
  // Refresh after each turn and whenever a file-editing tool finishes.
  const doneEdits = state.items.filter((i) => i.kind === "tool" && i.status !== "running" && ["Edit", "Write", "MultiEdit"].includes(i.name)).length;
  useEffect(() => {
    if (git) refreshChanges();
  }, [git, doneEdits, refreshChanges]);
  useEffect(() => {
    window.addEventListener("focus", refreshChanges);
    return () => window.removeEventListener("focus", refreshChanges);
  }, [refreshChanges]);
  const touched = new Set<string>();
  for (const i of state.items)
    if (i.kind === "tool" && i.status === "done" && ["Edit", "Write", "MultiEdit"].includes(i.name) && typeof i.input?.file_path === "string")
      touched.add(relPath(i.input.file_path, folder).replace(/\\/g, "/"));

  // Changes | Docs switch at the top of the right panel.
  const panelSwitch = (
    <span className="panel-switch" role="tablist" aria-label="Side panel">
      {git ? (
        <button role="tab" aria-selected={changesOpen} className={changesOpen ? "on" : ""} onClick={() => setPanel("changes")}>
          Changes{changes.length ? <span className="panel-n">{new Set(changes.map((c) => c.path)).size}</span> : null}
        </button>
      ) : null}
      <button role="tab" aria-selected={docsOpen} className={docsOpen ? "on" : ""} onClick={() => setPanel("docs")}>Docs</button>
    </span>
  );

  const resume = useCallback(
    (id: string) =>
      leave(() => {
        setOpenFile(null);
        if (folder) startRaw(folder, { ...opts(), resume: id });
      }),
    [folder, startRaw, leave],
  );

  const pickModel = useCallback(
    (m: string) => {
      setModelPick(m);
      picks.current.model = m;
      if (folder) start(folder);
    },
    [folder, start],
  );

  // Restart Claude with or without MCP servers. A chat already going is resumed, so nothing is lost.
  const pickMcp = useCallback(
    (on: boolean) => {
      setMcpSaved({ key: mcpKey, on });
      picks.current.mcp = on;
      try {
        localStorage.setItem(mcpKey, on ? "on" : "off");
      } catch {
        /* storage blocked */
      }
      const resume = state.items.some((i) => i.kind === "user") ? state.sessionId ?? undefined : undefined;
      if (folder) startRaw(folder, { ...opts(), mcp: on, resume });
    },
    [folder, mcpKey, startRaw, state.items, state.sessionId],
  );

  // Restart Claude with a new effort level or fast mode. A chat already going is resumed.
  const restartKeepingChat = useCallback(() => {
    const resume = state.items.some((i) => i.kind === "user") ? state.sessionId ?? undefined : undefined;
    if (folder) startRaw(folder, { ...opts(), resume });
  }, [folder, startRaw, state.items, state.sessionId]);
  const save = (key: string, v: string) => {
    try {
      localStorage.setItem(key, v);
    } catch {
      /* storage blocked */
    }
  };
  /** After Claude stopped or could not start. The check first re-reads PATH, so a Claude installed just now is found. */
  const retry = useCallback(async () => {
    await invoke("env_check").catch(() => {});
    restartKeepingChat();
  }, [restartKeepingChat]);
  const pickEffort = useCallback(
    (e: string) => {
      if (e === picks.current.effort) return;
      setEffortSaved({ key: effortKey, v: e });
      picks.current.effort = e;
      save(effortKey, e);
      restartKeepingChat();
    },
    [effortKey, restartKeepingChat],
  );
  const applyFast = useCallback(
    (on: boolean) => {
      setFastSaved({ key: fastKey, on });
      picks.current.fast = on;
      save(fastKey, on ? "on" : "off");
      restartKeepingChat();
    },
    [fastKey, restartKeepingChat],
  );
  const fastOkKey = `ct.fastOk:${folder}`;
  const pickFast = useCallback(
    (on: boolean) => {
      if (on && localStorage.getItem(fastOkKey) !== "yes") return setAskFast(true);
      applyFast(on);
    },
    [fastOkKey, applyFast],
  );

  // Switch this project to another login. Chats belong to one login, so a new chat starts.
  const pickAccount = useCallback(
    (dir: string) => {
      if (dir === picks.current.account) return;
      leave(() => {
        setAccountSaved({ key: accountKey, dir });
        picks.current.account = dir;
        try {
          if (dir) localStorage.setItem(accountKey, dir);
          else localStorage.removeItem(accountKey);
        } catch {
          /* storage blocked */
        }
        setOpenFile(null);
        if (folder) startRaw(folder, opts());
      });
    },
    [folder, accountKey, startRaw, leave],
  );

  const bypassKey = `ct.bypassOk:${folder}`;
  const applyMode = useCallback(
    (m: PermissionMode) => {
      setMode(m);
      picks.current.mode = m;
      setModeLive(m);
    },
    [setModeLive],
  );
  const pickMode = useCallback(
    (m: PermissionMode) => {
      if (m === "bypassPermissions" && localStorage.getItem(bypassKey) !== "yes") return setAskBypass(true);
      applyMode(m);
    },
    [applyMode, bypassKey],
  );

  // "Allow all edits this session" changes the mode inside the CLI; keep the picker in step.
  const respond = useCallback(
    (req: PermissionRequest, d: PermissionDecision) => {
      if (d.behavior === "allow" && d.permissions) {
        const m = d.permissions.find((x) => x.type === "setMode")?.mode;
        if (isPermissionMode(m)) setMode(m);
      }
      if (d.behavior === "allow" && d.always) {
        const m = req.suggestions.find((x) => x.type === "setMode")?.mode;
        if (isPermissionMode(m)) setMode(m);
      }
      return respondRaw(req, d);
    },
    [respondRaw],
  );

  const newSession = useCallback(
    () =>
      leave(() => {
        setOpenFile(null);
        setAttach(null);
        start(folder);
      }),
    [folder, start, leave],
  );

  // Back to a chat that kept working. It gets the permission mode now picked, so the picker stays true.
  const openRunning = useCallback(
    (key: string) =>
      leave(() => {
        setOpenFile(null);
        setAttach(null);
        show(key);
        setModeLive(picks.current.mode);
      }),
    [leave, show, setModeLive],
  );

  // A click on a notification: go to that chat. One that closed after finishing is resumed from disk.
  const notified = useRef((_: { key: string; session: string | null }) => {});
  notified.current = ({ key, session }) => {
    if (!key.startsWith(`${id}#`) || key === chatKey) return;
    if (background.some((b) => b.key === key)) openRunning(key);
    else if (session && session !== state.sessionId) resume(session);
  };
  useEffect(() => {
    const un = listen<{ key: string; session: string | null }>("notify://open", (e) => notified.current(e.payload));
    return () => void un.then((f) => f());
  }, []);

  // Names given to chats, and the rename and delete questions of the sidebar menus.
  const [names, setNames] = useState(loadNames);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [askDelete, setAskDelete] = useState<{ id: string; title: string } | null>(null);
  const copyId = (sid: string) => void navigator.clipboard.writeText(sid).catch(() => {});
  // Search over all chats of this folder, also those too old for the list. Null while nothing is searched.
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundChat[] | null>(null);
  const searching = query.trim().length >= 2;
  useEffect(() => {
    setFound(null);
    if (!searching) return;
    let old = false;
    const t = setTimeout(() => {
      invoke<FoundChat[] | null>("search_sessions", { cwd: folder, account, query, named: namesMatching(names, query) })
        .catch(() => [])
        .then((l) => { if (!old && l) setFound(l); });
    }, 250);
    return () => {
      old = true;
      clearTimeout(t);
    };
  }, [searching, query, folder, account, names]);
  useEffect(() => setQuery(""), [folder, account]);

  /** Delete a chat that is not open. */
  const deletePast = useCallback(
    async (sid: string) => {
      try {
        await invoke("delete_session", { cwd: folder, id: sid, account });
        setPast((p) => p.filter((x) => x.id !== sid));
        setNames(saveName(sid, ""));
      } catch (e) {
        notice(String(e), "error");
      }
    },
    [folder, account, notice],
  );
  // Start a new chat first, so the old process lets go of the file, then delete it.
  const deleteChat = useCallback(
    (sid: string) =>
      leave(async () => {
        const old = chatKey;
        setOpenFile(null);
        setAttach(null);
        await start(folder);
        // A working chat was only moved aside: stop it before its file is removed.
        if (isWorking(state)) await close(old);
        await deletePast(sid);
      }),
    [folder, start, leave, chatKey, state, close, deletePast],
  );

  const commands = useMemo(() => withAppCommands(state.commands), [state.commands]);

  /** Slash commands the app does itself; everything else goes to the CLI as typed. */
  const send = useCallback(
    (text: string, images: Attachment[] = []) => {
      if (images.length) return sendRaw(text, images);
      const cmd = parseSlash(text, commands);
      if (cmd?.name === "clear") return newSession();
      if (cmd?.name === "resume") return setResumeOpen(true);
      if (cmd?.name === "effort" || cmd?.name === "fast") {
        const info = modelInfo(state.models, modelPick);
        const r = cmd.name === "effort" ? slashEffort(cmd.args, effortLevels(info), effort) : slashFast(cmd.args, fast, info ? info.fast : true, state.fastMode);
        if ("text" in r) return notice(r.text, r.tone);
        return "effort" in r ? pickEffort(r.effort) : pickFast(r.on);
      }
      const model = cmd?.name === "model" ? cmd.args.toLowerCase() : null;
      const fresh = !state.items.some((i) => i.kind === "user");
      const known = model === "default" || ["opus", "sonnet", "haiku"].includes(model ?? "") || state.models.some((m) => m.value === model);
      if (model !== null && fresh && known) return pickModel(model === "default" ? "" : model);
      sendRaw(text);
    },
    [commands, state.items, state.models, state.fastMode, modelPick, effort, fast, newSession, pickModel, pickEffort, pickFast, notice, sendRaw],
  );

  // Messages typed while Claude works go out one by one when it is free. Each chat has its own queue.
  // Stop pauses the queue; "Send now" stops the turn and sends one message first.
  const [queues, setQueues] = useState<Record<string, { items: Queued[]; paused: boolean }>>({});
  const { items: queue, paused: queuePaused } = queues[chatKey] ?? { items: [], paused: false };
  const editQueue = useCallback(
    (key: string, fn: (items: Queued[]) => Queued[], paused?: boolean) =>
      setQueues((all) => {
        const q = all[key] ?? { items: [], paused: false };
        return { ...all, [key]: { items: fn(q.items), paused: paused ?? q.paused } };
      }),
    [],
  );
  const setQueue = (fn: (items: Queued[]) => Queued[]) => editQueue(chatKey, fn);
  const setQueuePaused = (paused: boolean) => editQueue(chatKey, (q) => q, paused);
  const queueId = useRef(0);
  const enqueue = useCallback((text: string, images: Attachment[]) => editQueue(chatKey, (q) => [...q, { id: ++queueId.current, text, images }]), [chatKey, editQueue]);
  const stop = useCallback(() => {
    editQueue(chatKey, (q) => q, true);
    interrupt();
  }, [chatKey, editQueue, interrupt]);
  const sendNow = useCallback(
    (text: string, images: Attachment[]) => {
      editQueue(chatKey, (q) => [{ id: ++queueId.current, text, images }, ...q], false);
      interrupt();
    },
    [chatKey, editQueue, interrupt],
  );
  useEffect(() => {
    if (state.status !== "ready" || state.pending.length || queuePaused || queue.length === 0) return;
    const [next] = queue;
    editQueue(chatKey, (q) => q.slice(1));
    send(next.text, next.images);
  }, [state.status, state.pending.length, queue, queuePaused, send, chatKey, editQueue]);

  // A hidden chat that finished sends its next queued message, or closes to free memory.
  // It is on disk, so it moves back to the list of past chats.
  useEffect(() => {
    const timers: number[] = [];
    for (const b of background) {
      if (b.state.status !== "ready" || b.state.pending.length) continue;
      const q = queues[b.key];
      if (!q?.items.length) timers.push(window.setTimeout(() => close(b.key), 3000));
      else if (!q.paused) {
        editQueue(b.key, (items) => items.slice(1));
        sendRaw(q.items[0].text, q.items[0].images, b.key);
      }
    }
    return () => timers.forEach(clearTimeout);
  }, [background, queues, close, editQueue, sendRaw]);

  // Esc stops the current turn.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inTerminal = (e.target as HTMLElement | null)?.closest?.(".term-panel");
      if (!active || e.key !== "Escape" || inTerminal) return;
      // With a file open, Esc goes back to the chat first. Esc again stops a running turn.
      if (openFileRef.current) leave(() => setOpenFile(null));
      else if (state.status === "busy") stop();
    };
    // Alt+Left: the previous file, or the chat when there is none.
    const onBack = (e: KeyboardEvent) => {
      if (!active || !openFileRef.current || !e.altKey || e.key !== "ArrowLeft") return;
      if ((e.target as HTMLElement | null)?.closest?.(".term-panel, input, textarea")) return;
      e.preventDefault();
      leave(() => setOpenFile(backStack.current.pop() ?? null));
    };
    window.addEventListener("keydown", onBack);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onBack);
    };
  }, [active, state.status, stop, leave]);

  const openFileRef = useRef(openFile);
  openFileRef.current = openFile;
  const others = past.filter((p) => p.id !== state.sessionId && !background.some((b) => b.state.sessionId === p.id));
  // Sidebar list: files changed in git first, then recently opened ones. Kept short.
  const shownFiles: { path: string; status?: string }[] = [];
  const seen = new Set<string>();
  for (const c of changes) if (!seen.has(c.path) && shownFiles.length < 6) (seen.add(c.path), shownFiles.push({ path: c.path, status: c.status }));
  for (const r of recent) if (!seen.has(r) && shownFiles.length < 9) (seen.add(r), shownFiles.push({ path: r }));
  const firstUser = state.items.find((i) => i.kind === "user");
  const firstText = firstUser && firstUser.kind === "user" ? firstUser.text : "New session";
  const title = names[state.sessionId ?? ""] ?? firstText;
  const nameOf = (p: PastChat) => names[p.id] ?? p.title;
  const isOpen = (sid: string) => sid === state.sessionId || background.some((b) => b.state.sessionId === sid);
  const openPast = (sid: string) => {
    if (sid === state.sessionId) return leave(() => setOpenFile(null)); // already shown: do not restart it
    const running = background.find((b) => b.state.sessionId === sid);
    if (running) openRunning(running.key);
    else resume(sid);
  };
  const pastRow = (p: PastChat, snippet?: string | null) => (
    <div key={p.id} className="sess-row">
      <button className="session past" onClick={() => openPast(p.id)} title={nameOf(p)}>
        <span className="session-text">
          <span className="session-title">{nameOf(p)}</span>
          {snippet ? <span className="session-snip">{snippet}</span> : null}
        </span>
        <span className="session-sub">{isOpen(p.id) ? "open" : shortAgo(p.modified)}</span>
      </button>
      <ChatMenu
        actions={[
          { label: "Rename", run: () => setRenaming({ id: p.id, title: p.title }) },
          { label: "Copy session ID", run: () => copyId(p.id) },
          // An open chat is deleted from its own row, which stops it first.
          ...(isOpen(p.id) ? [] : [{ label: "Delete chat", danger: true, run: () => setAskDelete({ id: p.id, title: nameOf(p) }) }]),
        ]}
      />
    </div>
  );

  return (
    <div className="project" ref={root} hidden={!active}>
      <header className="titlebar">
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
        ) : folder ? (
          <button className={`title-btn${docsOpen ? " on" : ""}`} onClick={() => setPanel((p) => (p === "docs" ? null : "docs"))} aria-pressed={docsOpen} title="Documents">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="16" y2="17" /></svg>
            Docs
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
          <div className="side-project">
            <div className="side-project-name">{folderName(folder)}</div>
            <div className="side-project-path" title={folder}>{folder}</div>
          </div>
          <button className="btn-new" onClick={newSession}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            New session
          </button>
          {folder ? (
            <>
              <div className="session active">
                <span className="sdot" aria-hidden="true" />
                <span className="session-title">{title}</span>
                {state.sessionId && firstUser ? (
                  <ChatMenu
                    actions={[
                      { label: "New chat", run: newSession },
                      { label: "Rename", run: () => setRenaming({ id: state.sessionId!, title: firstText }) },
                      { label: "Copy session ID", run: () => copyId(state.sessionId!) },
                      { label: "Delete chat", danger: true, run: () => setAskDelete({ id: state.sessionId!, title }) },
                    ]}
                  />
                ) : null}
              </div>
              {background.length ? (
                <div className="side-group">
                  <div className="side-label">Still open</div>
                  {background.map((b) => {
                    const said = b.state.items.find((i) => i.kind === "user");
                    const name = names[b.state.sessionId ?? ""] ?? (said?.kind === "user" ? said.text : "New session");
                    return (
                      <button key={b.key} className="session past" onClick={() => openRunning(b.key)} title={name}>
                        <span className="session-title">{name}</span>
                        <span className="session-sub">{b.state.pending.length ? "needs you" : b.state.status === "busy" ? "working" : b.state.status === "exited" ? "stopped" : "done"}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <div className="side-search">
                <input
                  type="search"
                  value={query}
                  placeholder="Search chats"
                  aria-label="Search chats in this folder"
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Escape" || !query) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setQuery("");
                  }}
                />
              </div>
              {searching ? (
                <div className="side-group" aria-live="polite">
                  <div className="side-label">{found ? `${found.length === 50 ? "First 50" : found.length} found` : "Searching…"}</div>
                  {found?.map((p) => pastRow(p, p.snippet))}
                  {found?.length === 0 ? <div className="side-hint">No chat in this folder has these words.</div> : null}
                </div>
              ) : (
                [
                  { label: "Today", rows: others.filter((p) => isToday(p.modified)) },
                  { label: "Earlier", rows: others.filter((p) => !isToday(p.modified)) },
                ].map((g) =>
                  g.rows.length ? (
                    <div key={g.label} className="side-group">
                      <div className="side-label">{g.label}</div>
                      {g.rows.map((p) => pastRow(p))}
                    </div>
                  ) : null,
                )
              )}
              {shownFiles.length ? (
                <div className="side-group">
                  <div className="side-label">Recent and changed</div>
                  {shownFiles.map((f) => (
                    <button key={f.path} className={`session past file-row${openFile === f.path ? " active" : ""}`} onClick={() => open_(f.path)} title={f.path}>
                      <span className="session-title mono">{f.path.slice(f.path.lastIndexOf("/") + 1)}<span className="file-dir">{f.path.includes("/") ? " " + f.path.slice(0, f.path.lastIndexOf("/")) : ""}</span></span>
                      {f.status ? <span className={`chg-st st-${f.status}`}>{f.status}</span> : null}
                    </button>
                  ))}
                  <div className="side-hint">Ctrl+P to find any file</div>
                </div>
              ) : null}
            </>
          ) : null}
        </aside>

        <main className="main">
          {folder ? (
            <OpenFileContext.Provider value={open_}>
              {/* The chat stays mounted behind the file, so it keeps its place and keeps running. */}
              <div style={{ display: openFile ? "none" : "contents" }}>
                <Chat items={state.items} status={state.status} pending={state.pending} onAnswer={respond} folderName={folderName(folder)} cwd={folder} onStarter={send} shown={!openFile} resumedTokens={state.contextEstimated ? state.contextTokens : 0} onCompact={() => send("/compact")} onNewChat={newSession} onRetry={retry} onOpenChanges={git ? () => setChangesOpen(true) : undefined} />
              </div>
              {openFile ? (
                <FileView
                  cwd={folder}
                  path={openFile}
                  git={!!git}
                  reloadKey={`${doneEdits}:${state.status}:${gitTick}`}
                  waiting={state.pending.length}
                  onClose={() => leave(() => setOpenFile(null))}
                  leaveGuard={leaveGuard}
                  onAsk={(c) => {
                    setAttach(c);
                    requestAnimationFrame(() => root.current?.querySelector<HTMLTextAreaElement>("textarea.prompt")?.focus());
                  }}
                  onOpenFile={open_}
                />
              ) : null}
              <QueueList
                items={queue}
                paused={queuePaused}
                canResume={state.status === "ready" && state.pending.length === 0}
                onResume={() => setQueuePaused(false)}
                onEdit={(qid, text) => setQueue((q) => q.map((x) => (x.id === qid ? { ...x, text } : x)))}
                onRemove={(qid) => setQueue((q) => q.filter((x) => x.id !== qid))}
              />
              <Composer
                status={state.status}
                model={state.model}
                modelPick={modelPick}
                models={state.models}
                canPickModel={!state.items.some((i) => i.kind === "user")}
                onModel={pickModel}
                mode={mode}
                onMode={pickMode}
                mcp={mcp}
                onMcp={pickMcp}
                effort={effort}
                onEffort={pickEffort}
                fast={fast}
                onFast={pickFast}
                fastMode={state.fastMode}
                accounts={accounts}
                account={account}
                onAccount={pickAccount}
                canPickAccount={!busy}
                cwd={folder}
                contextTokens={state.contextTokens}
                contextEstimated={state.contextEstimated}
                contextWindow={state.contextWindow}
                onSend={(text, images) => {
                  setQueuePaused(false);
                  send(text, images);
                }}
                onStop={stop}
                onQueue={enqueue}
                onSendNow={sendNow}
                attachment={attach}
                onClearAttachment={() => setAttach(null)}
                commands={commands}
              />
            </OpenFileContext.Provider>
          ) : (
            <div className="empty center">
              <h2>Open a project folder</h2>
              <p>Claude works inside the folder you choose.</p>
              <button className="btn-primary" onClick={pickFolder}>Choose folder</button>
            </div>
          )}
          <TerminalPanel open={termOpen} cwd={folder} account={account} onClose={() => setTermOpen(false)} onCount={setTermCount} />
        </main>
        {changesOpen && folder && git ? (
          <ChangesPanel changes={changes} branch={git.branch} touched={touched} switcher={panelSwitch} onRefresh={refreshChanges} onClose={() => setPanel(null)} onOpen={open_} onAction={fileAction} />
        ) : null}
        {docsOpen && folder ? (
          <DocsPanel cwd={folder} touched={touched} current={openFile} refreshKey={doneEdits} switcher={panelSwitch} onOpen={open_} onClose={() => setPanel(null)} />
        ) : null}
      </div>

      {quick && folder ? <QuickOpen cwd={folder} recent={recent} onPick={open_} onClose={() => setQuick(false)} /> : null}
      {askBypass ? (
        <Confirm
          title='Turn on "Allow everything"?'
          body="Claude will edit files and run commands in this project without asking, including commands that delete files, install packages or push to git. Press Esc to stop a turn. You are asked this once per project."
          yes="Turn on"
          danger
          onYes={() => {
            try {
              localStorage.setItem(bypassKey, "yes");
            } catch {
              /* asked again next time */
            }
            setAskBypass(false);
            applyMode("bypassPermissions");
          }}
          onNo={() => setAskBypass(false)}
        />
      ) : null}
      {renaming ? (
        <RenameChat
          name={names[renaming.id] ?? ""}
          original={renaming.title.slice(0, 80)}
          onSave={(n) => {
            setNames(saveName(renaming.id, n));
            setRenaming(null);
          }}
          onClose={() => setRenaming(null)}
        />
      ) : null}
      {askDelete ? (
        <Confirm
          title="Delete this chat?"
          body={<>"{askDelete.title.slice(0, 80)}" is removed from disk and cannot be resumed again. Files Claude changed stay as they are.</>}
          yes="Delete"
          danger
          onYes={() => {
            const { id: sid } = askDelete;
            setAskDelete(null);
            setFound((l) => l?.filter((x) => x.id !== sid) ?? l);
            if (sid === state.sessionId) deleteChat(sid);
            else deletePast(sid);
          }}
          onNo={() => setAskDelete(null)}
        />
      ) : null}
      {askFast ? (
        <Confirm
          title="Turn on fast mode?"
          body="Claude answers faster with the same model, but each token costs more. Your account may need extra usage turned on. You are asked this once per project."
          yes="Turn on"
          onYes={() => {
            save(fastOkKey, "yes");
            setAskFast(false);
            applyFast(true);
          }}
          onNo={() => setAskFast(false)}
        />
      ) : null}
      {resumeOpen && folder ? (
        <ResumePicker
          sessions={others.map((p) => ({ id: p.id, title: nameOf(p), ago: shortAgo(p.modified) }))}
          onPick={(id) => {
            setResumeOpen(false);
            resume(id);
          }}
          onClose={() => setResumeOpen(false)}
        />
      ) : null}

      {(
        <footer className="statusbar">
          {git ? (
            <span className="sb-item">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="6" y1="3" x2="6" y2="15" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M18 9a9 9 0 0 1-9 9" /></svg>
              {git.branch}{git.changed ? ` · ${git.changed} changed` : ""}
            </span>
          ) : null}
          <span className="sb-counts">
            {overview.working > 0 ? <span className="sb-count"><i className="d ok" />{overview.working} working</span> : null}
            {overview.needsYou > 0 ? <span className="sb-count"><i className="d warn" />{overview.needsYou} needs you</span> : null}
            {overview.asleep > 0 ? <span className="sb-count"><i className="d off" />{overview.asleep} asleep</span> : null}
          </span>
          {termCount > 0 ? <span>{termCount} terminal{termCount > 1 ? "s" : ""} running</span> : null}
          <span className="sb-right" />
          {overview.memoryMb !== null ? <span title="This app and the programs it started">Memory {overview.memoryMb} MB</span> : null}
          {state.contextTokens > 0 ? <span>{fmtTokens(state.contextTokens)} / {fmtTokens(contextMax(state.contextTokens, state.contextWindow))} tokens</span> : null}
          {state.model ? <span>{prettyModel(state.model)}</span> : null}
          <UsageMeter limits={state.limits} />
          <ThemeSwitch />
        </footer>
      )}
    </div>
  );
}
