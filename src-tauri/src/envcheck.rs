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
    output(Command::new(exe).args(args))
}

fn run_claude(args: &[&str]) -> Option<String> {
    output(crate::claude_exe::command().args(args))
}

fn output(cmd: &mut Command) -> Option<String> {
    let out = quiet(cmd).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn auth() -> (Option<bool>, Option<String>) {
    let Some(text) = run_claude(&["auth", "status", "--json"]) else { return (None, None) };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else { return (None, None) };
    let plan = v.get("subscriptionType").and_then(|p| p.as_str()).map(str::to_string);
    (v.get("loggedIn").and_then(|b| b.as_bool()), plan)
}

/// Replaces `%NAME%` with the value of that environment variable; unknown names stay as they are.
fn expand_vars(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%') {
            Some(end) => {
                let name = &after[..end];
                match std::env::var(name) {
                    Ok(v) if !name.is_empty() => out.push_str(&v),
                    _ => { out.push('%'); out.push_str(name); out.push('%'); }
                }
                rest = &after[end + 1..];
            }
            None => { out.push('%'); rest = after; }
        }
    }
    out.push_str(rest);
    out
}

/// The value of a `reg query ... /v Path` line, e.g. "    Path    REG_EXPAND_SZ    C:\a;C:\b".
fn reg_value(output: &str) -> Option<String> {
    let line = output.lines().find(|l| l.contains("REG_"))?;
    let after = &line[line.find("REG_")?..];
    let value = after.split_once(char::is_whitespace)?.1.trim();
    Some(value.to_string())
}

/// Joins PATH lists: `fresh` entries first, then old entries not already in it (case-insensitive).
fn merge_path(fresh: &[String], old: &str) -> String {
    let mut seen: Vec<String> = Vec::new();
    let mut out: Vec<String> = Vec::new();
    for part in fresh.iter().flat_map(|p| p.split(';')).chain(old.split(';')) {
        let part = part.trim();
        let key = part.trim_end_matches('\\').to_lowercase();
        if part.is_empty() || seen.contains(&key) { continue; }
        seen.push(key);
        out.push(part.to_string());
    }
    out.join(";")
}

/// Re-reads PATH from the registry, so a program installed while AroLume runs (Claude Code, git)
/// is found without restarting the app. Child processes started later inherit the new PATH.
#[cfg(windows)]
fn refresh_path() {
    let keys = [
        r"HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
        r"HKCU\Environment",
    ];
    let fresh: Vec<String> = keys
        .iter()
        .filter_map(|k| run("reg", &["query", k, "/v", "Path"]))
        .filter_map(|o| reg_value(&o))
        .map(|v| expand_vars(&v))
        .collect();
    if fresh.is_empty() { return; }
    let old = std::env::var("PATH").unwrap_or_default();
    // SAFETY: called before the check threads start; other commands read PATH only when spawning.
    unsafe { std::env::set_var("PATH", merge_path(&fresh, &old)) };
}

#[tauri::command]
pub async fn env_check() -> EnvCheck {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        refresh_path();
        let claude = std::thread::spawn(|| run_claude(&["--version"]));
        let git = std::thread::spawn(|| run("git", &["--version"]).map(|s| s.trim_start_matches("git version ").to_string()));
        let (signed_in, plan) = auth();
        let claude = claude.join().ok().flatten();
        let git = git.join().ok().flatten();
        EnvCheck { signed_in: if claude.is_some() { signed_in } else { None }, plan, claude, git }
    })
    .await
    .unwrap_or(EnvCheck { claude: None, signed_in: None, plan: None, git: None })
}

/// Opens a PowerShell window that runs the official Claude Code installer
/// (https://code.claude.com/docs/en/setup). The window stays open so the user sees the result.
#[tauri::command]
pub fn install_claude() -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/c", "start", "Install Claude Code", "powershell", "-NoExit", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"])
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        Err("Run `curl -fsSL https://claude.ai/install.sh | bash` in a terminal.".into())
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_reg_value() {
        let out = "\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\.local\\bin;C:\\Tools\r\n";
        assert_eq!(reg_value(out).as_deref(), Some("%USERPROFILE%\\.local\\bin;C:\\Tools"));
        assert_eq!(reg_value("ERROR: not found"), None);
    }

    #[test]
    fn expands_known_vars_only() {
        unsafe { std::env::set_var("AROLUME_TEST_HOME", "C:\\Users\\x") };
        assert_eq!(expand_vars("%AROLUME_TEST_HOME%\\bin"), "C:\\Users\\x\\bin");
        assert_eq!(expand_vars("%NO_SUCH_VAR_X%;50%"), "%NO_SUCH_VAR_X%;50%");
    }

    #[test]
    fn merges_without_duplicates() {
        let fresh = vec!["C:\\A;C:\\B\\".to_string(), "C:\\new".to_string()];
        assert_eq!(merge_path(&fresh, "c:\\a;C:\\b;C:\\old;;"), "C:\\A;C:\\B\\;C:\\new;C:\\old");
    }
}
