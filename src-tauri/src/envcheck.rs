//! First-start checks for the welcome screen: is the Claude CLI installed, is it signed in,
//! is git installed. Each check runs its command once; none of them blocks the UI thread.

use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvCheck {
    /// `claude --version`, e.g. "2.1.341 (Claude Code)". None when the CLI is missing.
    claude: Option<String>,
    /// From `claude auth status`. None when it could not be read.
    signed_in: Option<bool>,
    /// e.g. "max" or "pro", when signed in with a Claude account.
    plan: Option<String>,
    /// `git --version` without the "git version " prefix.
    git: Option<String>,
}

fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    cmd
}

fn run(exe: &str, args: &[&str]) -> Option<String> {
    let out = quiet(Command::new(exe).args(args)).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn auth() -> (Option<bool>, Option<String>) {
    let Some(text) = run("claude", &["auth", "status", "--json"]) else { return (None, None) };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else { return (None, None) };
    let plan = v.get("subscriptionType").and_then(|p| p.as_str()).map(str::to_string);
    (v.get("loggedIn").and_then(|b| b.as_bool()), plan)
}

#[tauri::command]
pub async fn env_check() -> EnvCheck {
    tauri::async_runtime::spawn_blocking(|| {
        let claude = std::thread::spawn(|| run("claude", &["--version"]));
        let git = std::thread::spawn(|| run("git", &["--version"]).map(|s| s.trim_start_matches("git version ").to_string()));
        let (signed_in, plan) = auth();
        let claude = claude.join().ok().flatten();
        let git = git.join().ok().flatten();
        EnvCheck { signed_in: if claude.is_some() { signed_in } else { None }, plan, claude, git }
    })
    .await
    .unwrap_or(EnvCheck { claude: None, signed_in: None, plan: None, git: None })
}

/// Opens a console window running `claude auth login`; the browser sign-in starts from there.
#[tauri::command]
pub fn claude_login() -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/c", "start", "Claude sign in", "cmd", "/k", "claude auth login"])
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        Err("Run `claude auth login` in a terminal.".into())
    }
}
