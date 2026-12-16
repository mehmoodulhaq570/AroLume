import { useCallback, useEffect, useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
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

const INSTALL_PS = "irm https://claude.ai/install.ps1 | iex";
const INSTALL_NPM = "npm install -g @anthropic-ai/claude-code@latest";
const SETUP_URL = "https://code.claude.com/docs/en/setup";
const GIT_URL = "https://git-scm.com/downloads/win";
const DOCS_URL = "https://code.claude.com/docs";

function CopyBox({ text, prompt }: { text: string; prompt?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {});
  };
  return (
    <div className="setup-cmd">
      <code>{prompt ? <span className="p">{prompt} </span> : null}{text}</code>
      <button onClick={copy} aria-label={`Copy: ${text}`}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

type StepState = "done" | "cur" | "todo" | "lock";

function Step({ n, state, title, note, children }: { n: number; state: StepState; title: string; note?: string; children?: ReactNode }) {
  return (
    <div className={`setup-step ${state}`}>
      <div className="setup-h">
        <span className="setup-num">{state === "done" ? "✓" : n}</span>
        {title}
        {note ? <small>{note}</small> : null}
      </div>
      {state !== "done" && children ? <div className="setup-b">{children}</div> : null}
    </div>
  );
}

/** Shown when no project is open, and from the rail's "?" button (with `onClose`).
 *  While something is missing it shows numbered setup steps; once ready, how to use the app. */
export function Welcome({ onOpen, onOpenFolder, onClose }: { onOpen: () => void; onOpenFolder: (folder: string) => void; onClose?: () => void }) {
  const [env, setEnv] = useState<EnvCheck | null>(null);
  const [recent] = useState(loadRecent);
  const [steps, setSteps] = useState(Boolean(onClose));

  const check = useCallback(() => {
    setEnv(null);
    invoke<EnvCheck>("env_check").then(setEnv).catch(() => setEnv({ claude: null, signedIn: null, plan: null, git: null }));
  }, []);
  useEffect(check, [check]);

  // Check again when the window comes back to the front, e.g. after installing or signing in.
  useEffect(() => {
    const onFocus = () => { if (env && (!env.claude || !env.signedIn || !env.git)) check(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [env, check]);

  const open = (url: string) => { openUrl(url).catch(() => {}); };
  const ready = Boolean(env?.claude && env.signedIn);
  const showSteps = env !== null && (!ready || steps);
  const claudeState: StepState = env?.claude ? "done" : "cur";
  const gitState: StepState = env?.git ? "done" : env?.claude ? "cur" : "todo";
  const loginState: StepState = env?.signedIn ? "done" : env?.claude ? "cur" : "lock";

  const footer = (
    <>
      <p className="keys"><kbd>Ctrl+P</kbd> find a file · <kbd>Ctrl+`</kbd> terminal · <kbd>Ctrl+1</kbd>–<kbd>9</kbd> switch project</p>
      <div className="by"><span>A desktop app for Claude Code. Not made by Anthropic.</span><ThemeSwitch /></div>
    </>
  );

  return (
    <div className="welcome">
      {onClose ? <button className="welcome-x" onClick={onClose} aria-label="Close setup help" title="Close">×</button> : null}
      <AppIcon size={64} full />
      <h2>Welcome to AroLume</h2>

      {env === null ? (
        <div className="checks" aria-live="polite"><div><span className="spin" />Checking Claude Code, sign-in and git…</div></div>
      ) : showSteps ? (
        <>
          <p className="lead">A desktop window for Claude Code. {ready ? "Everything is set up." : "Three things to set up first."}</p>
          <div className="setup-need">
            <b>What you need:</b> a Claude <b>Pro</b>, <b>Max</b>, Team or Enterprise plan, or an Anthropic Console (API) account.
            The free Claude plan does not include Claude Code. AroLume itself is free. It runs the Claude Code program on this PC.
          </div>
          <div className="setup-steps" aria-live="polite">
            <Step n={1} state={claudeState} title="Install Claude Code" note={env.claude ? `claude ${env.claude.split(" ")[0]}` : undefined}>
              <p>Paste this in PowerShell, or click "Run it for me".</p>
              <CopyBox text={INSTALL_PS} prompt="PS>" />
              <p className="alt">Or with Node.js 18+: <code>{INSTALL_NPM}</code></p>
              <div className="setup-row">
                <button className="btn-primary sm" onClick={() => invoke("install_claude").catch(() => {})}>Run it for me</button>
                <button className="btn-secondary sm" onClick={() => open(SETUP_URL)}>Setup guide ↗</button>
              </div>
            </Step>
            <Step n={2} state={gitState} title="Install Git for Windows (recommended)" note={env.git ? `git ${env.git.split(".").slice(0, 2).join(".")}` : undefined}>
              <p>Claude Code uses Git Bash to run commands, and AroLume uses git to show changes and diffs.</p>
              <CopyBox text="winget install --id Git.Git -e" prompt="PS>" />
              <div className="setup-row">
                <button className="btn-secondary sm" onClick={() => open(GIT_URL)}>Download Git ↗</button>
              </div>
            </Step>
            <Step n={3} state={loginState} title="Sign in to Claude" note={env.signedIn && env.plan ? `${cap(env.plan)} plan` : undefined}>
              {env.claude ? (
                <>
                  <p>Opens a console window to log in with your Claude account. Finish there, then come back here. Your login stays with Claude Code; AroLume never sees it.</p>
                  {env.signedIn === null ? <p className="alt">Could not read the sign-in status.</p> : null}
                  <div className="setup-row"><button className="btn-primary sm" onClick={() => invoke("claude_login").catch(() => {})}>Sign in</button></div>
                </>
              ) : (
                <p>After step 1. Opens a console window to log in with your Claude account. Your login stays with Claude Code; AroLume never sees it.</p>
              )}
            </Step>
          </div>
          <div className="btns">
            {ready ? (
              <button className="btn-primary" onClick={() => (onClose ? onClose() : setSteps(false))}>{onClose ? "Done" : "Continue"}</button>
            ) : (
              <>
                <button className="btn-secondary" onClick={check}>Check again</button>
                {onClose ? null : <button className="btn-secondary" onClick={onOpen}>Open folder anyway…</button>}
              </>
            )}
          </div>
          {ready ? null : <p className="hint">Checks again on its own when you come back to this window.</p>}
        </>
      ) : (
        <>
          <div className="setup-ready">
            ✓ Claude Code{env.git ? ", Git" : ""} and sign-in are ready{env.plan ? <span> · {cap(env.plan)} plan</span> : null}
          </div>
          <div className="setup-how">
            <div><span className="n">1</span><div><b>Open a project folder</b><p>Claude works inside that folder only. You can open several projects; they show on the left rail.</p></div></div>
            <div><span className="n">2</span><div><b>Say what you want</b><p>"Explain this project", "fix the login bug", "add tests". Claude reads files and asks before each change. Change this with the <span className="chip-mini">Ask before edits</span> chip.</p></div></div>
            <div><span className="n">3</span><div><b>Review the changes</b><p>Every edit shows as a diff. Open a terminal with <kbd>Ctrl+`</kbd> to run the app or tests.</p></div></div>
          </div>
          <div className="btns"><button className="btn-primary" onClick={onOpen}>Open folder…</button></div>
          {recent.length ? (
            <div className="recent">
              <div className="h">Recent</div>
              {recent.map((f) => (
                <button key={f} onClick={() => onOpenFolder(f)} title={f}><b>{name(f)}</b><code>{f}</code></button>
              ))}
            </div>
          ) : null}
          <p className="setup-links">
            <button onClick={() => setSteps(true)}>Setup help</button> · <button onClick={() => open(DOCS_URL)}>Claude Code docs ↗</button>
          </p>
        </>
      )}
      {footer}
    </div>
  );
}
