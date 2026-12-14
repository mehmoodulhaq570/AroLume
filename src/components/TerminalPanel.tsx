import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { useTheme } from "../theme";

interface Shell {
  id: string;
  name: string;
}

interface Tab {
  key: number;
  shell: Shell;
  cwd: string | null; // fixed when the tab opens
  /** The project's login folder when the tab opened ("" = default). */
  account: string;
  exited: boolean;
}

const HEIGHT_KEY = "terminalHeight";
let tabSeq = 0;
let ptySeq = 0;

const LIGHT = {
  background: "#f3f4f6",
  foreground: "#1d1e22",
  cursor: "#2560c8",
  cursorAccent: "#f3f4f6",
  selectionBackground: "#c9dbf7",
  black: "#3a3d44", brightBlack: "#646871",
  red: "#b93236", brightRed: "#c9474b",
  green: "#177346", brightGreen: "#1d8452",
  yellow: "#865c00", brightYellow: "#9a6b00",
  blue: "#2560c8", brightBlue: "#3470d6",
  magenta: "#8a3fc4", brightMagenta: "#9a52d2",
  cyan: "#0e7480", brightCyan: "#12828f",
  white: "#5f636c", brightWhite: "#1d1e22",
};

const DARK = {
  background: "#121316",
  foreground: "#c9ccd3",
  cursor: "#6aa5ff",
  cursorAccent: "#121316",
  selectionBackground: "#3a4a66",
  black: "#1b1c20", brightBlack: "#6f747e",
  red: "#ff8a8a", brightRed: "#ffb4b4",
  green: "#7fd6a0", brightGreen: "#a6ecb9",
  yellow: "#f0c674", brightYellow: "#f5d89a",
  blue: "#6aa5ff", brightBlue: "#9cc3ff",
  magenta: "#c49bff", brightMagenta: "#d8bcff",
  cyan: "#6fd3d8", brightCyan: "#9ee6ea",
  white: "#c9ccd3", brightWhite: "#ffffff",
};

/** One xterm.js view wired to one shell process. Stays mounted while hidden. */
function XTerm({ shell, cwd, account, active, onExit }: { shell: string; cwd: string | null; account: string; active: boolean; onExit: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  themeRef.current = theme;

  // Recolour a running terminal when the app theme changes.
  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = theme === "light" ? LIGHT : DARK;
  }, [theme]);

  useEffect(() => {
    const el = host.current!;
    // A fresh process id per mount, so a late exit event from an earlier mount can't hit this one.
    const id = ++ptySeq;
    let disposed = false;
    const term = new Terminal({
      fontFamily: '"Cascadia Mono", "Cascadia Code", Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.15,
      cursorBlink: true,
      scrollback: 5000,
      theme: themeRef.current === "light" ? LIGHT : DARK,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    termRef.current = term;
    fitRef.current = fit;
    if (el.clientWidth > 0) fit.fit();

    // Ctrl+C copies when text is selected (otherwise it interrupts, as usual).
    // Ctrl+V pastes. Ctrl+` belongs to the app (show/hide panel).
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      if (e.ctrlKey && e.key === "`") return false;
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "c" && term.hasSelection()) {
        navigator.clipboard.writeText(term.getSelection()).catch(() => {});
        term.clearSelection();
        return false;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "v") return false; // browser paste event handles it
      return true;
    });

    const subs = [
      term.onData((data) => invoke("pty_write", { id, data }).catch(() => {})),
      term.onResize(({ cols, rows }) => invoke("pty_resize", { id, cols, rows }).catch(() => {})),
    ];

    // Listen before spawning so the first prompt isn't lost.
    const unlisten = Promise.all([
      listen<{ id: number; data: string }>("pty://data", (e) => {
        if (e.payload.id === id) term.write(e.payload.data);
      }),
      listen<{ id: number }>("pty://exit", (e) => {
        if (e.payload.id !== id) return;
        term.write("\r\n\x1b[90m[Process ended. Close this tab or open a new one.]\x1b[0m\r\n");
        onExitRef.current();
      }),
    ]);
    unlisten.then(() => {
      if (disposed) return;
      invoke("pty_spawn", { id, shell, cwd, cols: term.cols, rows: term.rows, account }).catch((err) => {
        term.write(`\x1b[31m${String(err)}\x1b[0m\r\n`);
        onExitRef.current();
      });
    });

    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) fit.fit();
    });
    ro.observe(el);

    return () => {
      disposed = true;
      ro.disconnect();
      subs.forEach((s) => s.dispose());
      unlisten.then((fns) => fns.forEach((f) => f()));
      invoke("pty_kill", { id }).catch(() => {});
      term.dispose();
    };
  }, [shell, cwd]);

  useEffect(() => {
    if (!active) return;
    const el = host.current;
    if (el && el.clientWidth > 0) fitRef.current?.fit();
    termRef.current?.focus();
  }, [active]);

  return <div ref={host} className="xterm-host" style={{ display: active ? "block" : "none" }} />;
}

function loadHeight(): number {
  try {
    const v = Number(localStorage.getItem(HEIGHT_KEY));
    return v >= 120 ? v : 260;
  } catch {
    return 260;
  }
}

interface Props {
  open: boolean;
  cwd: string | null;
  /** Login folder for `claude` typed in a new tab ("" = default). */
  account?: string;
  onClose: () => void;
  onCount?: (running: number) => void;
}

/** Bottom panel with shell tabs. Hidden, not unmounted, so shells keep running. */
export function TerminalPanel({ open, cwd, account = "", onClose, onCount }: Props) {
  const [shells, setShells] = useState<Shell[]>([]);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [height, setHeight] = useState(loadHeight);

  useEffect(() => {
    onCount?.(tabs.filter((t) => !t.exited).length);
  }, [tabs, onCount]);

  useEffect(() => {
    invoke<Shell[]>("pty_shells").then(setShells).catch(() => setShells([]));
  }, []);

  const addTab = useCallback((shell: Shell) => {
    const key = ++tabSeq;
    setTabs((t) => [...t, { key, shell, cwd, account, exited: false }]);
    setActive(key);
    setMenu(false);
  }, [cwd, account]);

  // Opening the panel with no tabs starts the default shell.
  useEffect(() => {
    if (open && tabs.length === 0 && shells.length > 0) addTab(shells[0]);
  }, [open, tabs.length, shells, addTab]);

  const closeTab = (key: number) => {
    const rest = tabs.filter((t) => t.key !== key);
    setTabs(rest);
    if (active === key) setActive(rest.length ? rest[rest.length - 1].key : null);
    if (rest.length === 0) onClose();
  };

  // Drag the top edge to resize.
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const max = Math.round(window.innerHeight * 0.75);
    const move = (ev: PointerEvent) => setHeight(Math.min(max, Math.max(120, startH + startY - ev.clientY)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setHeight((h) => {
        try {
          localStorage.setItem(HEIGHT_KEY, String(h));
        } catch {
          /* not critical */
        }
        return h;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <section className="term-panel" aria-label="Terminal" style={{ height, display: open ? "flex" : "none" }}>
      <div className="term-resize" onPointerDown={startDrag} role="separator" aria-orientation="horizontal" aria-label="Resize terminal" />
      <div className="term-tabs">
        {tabs.map((t) => (
          <div key={t.key} className={`term-tab${t.key === active ? " active" : ""}${t.exited ? " exited" : ""}`}>
            <button className="term-tab-name" onClick={() => setActive(t.key)}>
              <span className={`tdot${t.exited ? " off" : ""}`} aria-hidden="true" />
              {t.shell.name}
              {t.cwd ? <span className="term-tab-dir">{t.cwd.split(/[\\/]/).filter(Boolean).pop()}</span> : null}
            </button>
            <button className="term-tab-close" aria-label={`Close ${t.shell.name}`} onClick={() => closeTab(t.key)}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></svg>
            </button>
          </div>
        ))}
        <div className="term-add">
          <button className="term-icon" aria-label="New terminal" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
          </button>
          {menu ? (
            <div className="term-menu" role="menu">
              {shells.map((s) => (
                <button key={s.id} role="menuitem" onClick={() => addTab(s)}>{s.name}</button>
              ))}
              {shells.length === 0 ? <div className="muted" style={{ padding: 8 }}>No shells found</div> : null}
            </div>
          ) : null}
        </div>
        <span className="term-spacer" />
        <span className="term-hint">Opens in the project folder</span>
        <button className="term-icon" aria-label="Hide terminal" title="Hide (Ctrl+`)" onClick={onClose}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
        </button>
      </div>
      <div className="term-body">
        {tabs.map((t) => (
          <XTerm
            key={t.key}
            shell={t.shell.id}
            cwd={t.cwd}
            account={t.account}
            active={open && t.key === active}
            onExit={() => setTabs((all) => all.map((x) => (x.key === t.key ? { ...x, exited: true } : x)))}
          />
        ))}
      </div>
    </section>
  );
}
