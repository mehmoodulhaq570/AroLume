//! Claude Code logins on this PC. Each login lives in its own config folder: `~/.claude`
//! (the default) or another folder the user points `CLAUDE_CONFIG_DIR` at, such as
//! `~/.claude-work`. A project picks one folder; the app starts its `claude` process and
//! terminal with `CLAUDE_CONFIG_DIR` set to it and reads its chat history from there.
//!
//! An account is identified by its folder path. The empty string means "the default":
//! whatever the app itself was started with.

use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};

#[derive(Serialize, Debug, PartialEq)]
pub struct Account {
    /// Folder path, or "" for the default account.
    id: String,
    /// Folder path, for display.
    dir: String,
    email: Option<String>,
    /// For example "Max" or "Pro".
    plan: Option<String>,
}

fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

/// The default config folder: `CLAUDE_CONFIG_DIR` the app was started with, else `~/.claude`.
pub fn default_dir() -> Option<PathBuf> {
    if let Some(d) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|d| !d.is_empty()) {
        return Some(PathBuf::from(d));
    }
    Some(home()?.join(".claude"))
}

/// Config folder for an account id ("" = default). A folder that does not exist falls back
/// to the default, so a stale saved choice never points the CLI at an empty folder.
pub fn config_dir(account: Option<&str>) -> Option<PathBuf> {
    match account.filter(|a| !a.is_empty()) {
        Some(a) if Path::new(a).is_dir() => Some(PathBuf::from(a)),
        _ => default_dir(),
    }
}

/// Value for `CLAUDE_CONFIG_DIR` when starting a process, or None to leave it as the app has it.
pub fn env_for(account: Option<&str>) -> Option<String> {
    account.filter(|a| !a.is_empty() && Path::new(a).is_dir()).map(String::from)
}

/// Email and plan from a config folder's files. `meta` is the CLI's `.claude.json`
/// (`oauthAccount`), `creds` its `.credentials.json` (`claudeAiOauth.subscriptionType`).
/// Only these two fields are read; tokens are never copied.
fn identity(meta: Option<&str>, creds: Option<&str>) -> (Option<String>, Option<String>) {
    let parse = |s: Option<&str>| s.and_then(|s| serde_json::from_str::<Value>(s).ok());
    let meta = parse(meta);
    let oauth = meta.as_ref().and_then(|m| m.get("oauthAccount"));
    let text = |v: Option<&Value>| v.and_then(Value::as_str).filter(|s| !s.is_empty()).map(String::from);
    let email = text(oauth.and_then(|o| o.get("emailAddress")));
    let plan = text(oauth.and_then(|o| o.get("planDisplayName"))).or_else(|| {
        let creds = parse(creds)?;
        let t = text(creds.get("claudeAiOauth").and_then(|c| c.get("subscriptionType")))?;
        let mut c = t.chars();
        Some(c.next()?.to_uppercase().chain(c).collect())
    });
    (email, plan)
}

/// The CLI keeps `.claude.json` inside the config folder when `CLAUDE_CONFIG_DIR` is set,
/// and next to it in the home folder for the plain `~/.claude` default.
fn meta_file(dir: &Path, explicit: bool) -> PathBuf {
    if !explicit {
        if let Some(parent) = dir.parent() {
            return parent.join(".claude.json");
        }
    }
    dir.join(".claude.json")
}

fn read_account(id: String, dir: &Path, explicit: bool) -> Account {
    let read = |p: PathBuf| std::fs::read_to_string(p).ok();
    let (email, plan) = identity(read(meta_file(dir, explicit)).as_deref(), read(dir.join(".credentials.json")).as_deref());
    Account { id, dir: dir.to_string_lossy().to_string(), email, plan }
}

/// True for a folder name such as `.claude-work` or `.claude_personal`.
fn is_config_name(name: &str) -> bool {
    name.strip_prefix(".claude").is_some_and(|rest| rest.starts_with(['-', '_', '.']) && rest.len() > 1)
}

/// Logins on this PC: the default first, then every `~/.claude-*` folder that has one.
#[tauri::command(async)]
pub fn list_accounts() -> Vec<Account> {
    let mut out = Vec::new();
    let default = default_dir();
    if let Some(d) = &default {
        let explicit = std::env::var_os("CLAUDE_CONFIG_DIR").is_some_and(|v| !v.is_empty());
        out.push(read_account(String::new(), d, explicit));
    }
    let Some(home) = home() else { return out };
    let Ok(rd) = std::fs::read_dir(&home) else { return out };
    let mut extra: Vec<Account> = rd
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|e| is_config_name(&e.file_name().to_string_lossy()))
        .map(|e| e.path())
        .filter(|p| default.as_ref() != Some(p))
        .filter(|p| p.join(".credentials.json").is_file())
        .map(|p| read_account(p.to_string_lossy().to_string(), &p, true))
        .collect();
    extra.sort_by(|a, b| a.dir.cmp(&b.dir));
    out.extend(extra);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_email_and_plan_name() {
        let meta = r#"{"oauthAccount":{"emailAddress":"a@b.c","planDisplayName":"Max"}}"#;
        assert_eq!(identity(Some(meta), None), (Some("a@b.c".into()), Some("Max".into())));
    }

    #[test]
    fn plan_falls_back_to_the_subscription_type() {
        let meta = r#"{"oauthAccount":{"emailAddress":"a@b.c"}}"#;
        let creds = r#"{"claudeAiOauth":{"accessToken":"x","subscriptionType":"pro"}}"#;
        assert_eq!(identity(Some(meta), Some(creds)), (Some("a@b.c".into()), Some("Pro".into())));
    }

    #[test]
    fn missing_or_broken_files_give_nothing() {
        assert_eq!(identity(None, None), (None, None));
        assert_eq!(identity(Some("not json"), Some("{")), (None, None));
    }

    #[test]
    fn config_folder_names() {
        assert!(is_config_name(".claude-work"));
        assert!(is_config_name(".claude_two"));
        assert!(!is_config_name(".claude"));
        assert!(!is_config_name(".claude-"));
        assert!(!is_config_name(".clauderc"));
        assert!(!is_config_name("claude-work"));
    }

    #[test]
    fn default_meta_file_sits_in_home() {
        let dir = Path::new(r"C:\Users\u\.claude");
        assert_eq!(meta_file(dir, false), Path::new(r"C:\Users\u\.claude.json"));
        assert_eq!(meta_file(dir, true), Path::new(r"C:\Users\u\.claude\.claude.json"));
    }

    #[test]
    fn unknown_folder_is_not_passed_on() {
        assert_eq!(env_for(Some(r"Z:\no\such\folder")), None);
        assert_eq!(env_for(Some("")), None);
        assert_eq!(env_for(None), None);
    }
}
