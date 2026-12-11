import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AppIcon } from "./AppIcon";
import { ThemeSwitch } from "./ThemeSwitch";

/** Result of the Rust `env_check` command. */
type EnvCheck = { claude: string | null; signedIn: boolean | null; plan: string | null; git: string | null };

const RECENT_KEY = "recentFolders";

export function loadRecent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((f) => typeof f === "string") : [];
  } catch {
    return [];
  }
}

/** Remember a closed project's folder for the welcome screen (newest first, at most 5). */
export function rememberRecent(folder: string) {
  const rest = loadRecent().filter((f) => f.toLowerCase() !== folder.toLowerCase());
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([folder, ...rest].slice(0, 5))); } catch { /* not critical */ }
}

const name = (folder: string) => folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || folder;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Shown when no project is open: checks the Claude CLI, sign-in and git, then offers folders. */
export function Welcome({ onOpen, onOpenFolder }: { onOpen: () => void; onOpenFolder: (folder: string) => void }) {
  const [env, setEnv] = useState<EnvCheck | null>(null);
  const [recent] = useState(loadRecent);

  const check = useCallback(() => {
    setEnv(null);
    invoke<EnvCheck>("env_check").then(setEnv).catch(() => setEnv({ claude: null, signedIn: null, plan: null, git: null }));
  }, []);
  useEffect(check, [check]);

  // Check again when the window comes back to the front, e.g. after signing in in the console.
  useEffect(() => {
    const onFocus = () => { if (env && env.signedIn === false) check(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [env, check]);

  const needsLogin = env?.claude && env.signedIn === false;
  const rows = env
    ? [
        env.claude
          ? { ok: true, text: "Claude Code CLI found", note: `claude ${env.claude.split(" ")[0]}` }
          : { ok: false, text: "Claude Code CLI not found. Install it, then click Check again.", note: "" },
        env.claude
          ? env.signedIn === false
            ? { ok: false, text: "Not signed in. Claude needs a login before it can answer.", note: "" }
            : env.signedIn
              ? { ok: true, text: "Signed in", note: env.plan ? `${cap(env.plan)} plan` : "" }
              : { ok: false, text: "Could not read the sign-in status.", note: "" }
          : null,
        env.git
          ? { ok: true, text: "Git found", note: `git ${env.git.split(".").slice(0, 2).join(".")}` }
          : { ok: false, text: "Git not found. Changes and diffs need it.", note: "" },
      ].filter((r) => r !== null)
    : [];

  return (
    <div className="welcome">
      <AppIcon size={64} full />
      <h2>Welcome to AroLume</h2>
      <p className="lead">Open a project folder to start a Claude Code chat in it.</p>

      <div className="checks" aria-live="polite">
        {env ? rows.map((r) => (
          <div key={r.text}>
            <span className={r.ok ? "ok" : "w"}>{r.ok ? "✓" : "!"}</span>{r.text}<small>{r.note}</small>
          </div>
        )) : <div><span className="spin" />Checking Claude Code, sign-in and git…</div>}
      </div>

      <div className="btns">
        {needsLogin ? <button className="btn-primary" onClick={() => invoke("claude_login").catch(() => {})}>Sign in</button> : null}
        <button className={needsLogin ? "btn-secondary" : "btn-primary"} onClick={onOpen}>Open folder…</button>
        {env && rows.some((r) => !r.ok) ? <button className="btn-secondary" onClick={check}>Check again</button> : null}
      </div>
      {needsLogin ? <p className="hint">Sign in opens a console window. Finish there, then come back here.</p> : null}

      {recent.length ? (
        <div className="recent">
          <div className="h">Recent</div>
          {recent.map((f) => (
            <button key={f} onClick={() => onOpenFolder(f)} title={f}><b>{name(f)}</b><code>{f}</code></button>
          ))}
        </div>
      ) : null}

      <p className="keys"><kbd>Ctrl+P</kbd> find a file · <kbd>Ctrl+`</kbd> terminal · <kbd>Ctrl+1</kbd>–<kbd>9</kbd> switch project</p>
      <div className="by"><span>A desktop app for Claude Code. Not made by Anthropic.</span><ThemeSwitch /></div>
    </div>
  );
}
