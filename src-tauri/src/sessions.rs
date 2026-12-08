//! Reads Claude Code's stored sessions (`<config dir>/projects/<folder key>/<id>.jsonl`)
//! so the app can list them and show their history. The file format is not a public API,
//! so anything we do not recognise is skipped instead of failing.

use serde::Serialize;
use serde_json::Value;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::time::UNIX_EPOCH;

#[derive(Serialize)]
pub struct SessionInfo {
    id: String,
    title: String,
    /// Seconds since the Unix epoch.
    modified: u64,
}

/// `~/.claude`, or `CLAUDE_CONFIG_DIR` when set (the spawned CLI inherits the same variable).
fn config_dir() -> Option<PathBuf> {
    if let Some(d) = std::env::var_os("CLAUDE_CONFIG_DIR") {
        return Some(PathBuf::from(d));
    }
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    Some(PathBuf::from(home).join(".claude"))
}

/// The CLI names a project folder after the path with every non-alphanumeric character as `-`.
fn project_dir(cwd: &str) -> Option<PathBuf> {
    let key: String = cwd
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    Some(config_dir()?.join("projects").join(key))
}

/// Text of a user message, or None for commands, hook notes and tool results.
fn user_text(msg: &Value) -> Option<String> {
    let content = msg.get("message")?.get("content")?;
    let text = match content {
        Value::String(s) => s.clone(),
        Value::Array(blocks) => blocks
            .iter()
            .filter(|b| b.get("type").and_then(Value::as_str) == Some("text"))
            .filter_map(|b| b.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => return None,
    };
    let t = text.trim();
    if t.is_empty() || t.starts_with('<') {
        return None;
    }
    Some(t.to_string())
}

fn is_real(line: &Value) -> bool {
    line.get("isMeta").and_then(Value::as_bool) != Some(true)
        && line.get("isSidechain").and_then(Value::as_bool) != Some(true)
}

/// Past sessions for a folder, newest first (at most 30).
#[tauri::command]
pub fn list_sessions(cwd: String) -> Vec<SessionInfo> {
    let Some(dir) = project_dir(&cwd) else { return vec![] };
    let Ok(rd) = std::fs::read_dir(dir) else { return vec![] };
    let mut out = Vec::new();
    for entry in rd.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
            continue;
        }
        let Some(id) = path.file_stem().and_then(|s| s.to_str()).map(String::from) else { continue };
        let modified = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let Ok(file) = std::fs::File::open(&path) else { continue };
        // The first real prompt is near the top; do not read whole transcripts.
        let title = BufReader::new(file)
            .lines()
            .take(200)
            .flatten()
            .filter_map(|l| serde_json::from_str::<Value>(&l).ok())
            .filter(|v| v.get("type").and_then(Value::as_str) == Some("user") && is_real(v))
            .find_map(|v| user_text(&v));
        let Some(title) = title else { continue };
        let title: String = title.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect();
        out.push(SessionInfo { id, title, modified });
    }
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    out.truncate(30);
    out
}

/// The user and assistant messages of one stored session, in order.
#[tauri::command]
pub fn load_session(cwd: String, id: String) -> Result<Vec<Value>, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Bad session id".into());
    }
    let path = project_dir(&cwd).ok_or("No home folder")?.join(format!("{id}.jsonl"));
    let file = std::fs::File::open(&path).map_err(|e| format!("Could not open the session: {e}"))?;
    Ok(BufReader::new(file)
        .lines()
        .flatten()
        .filter_map(|l| serde_json::from_str::<Value>(&l).ok())
        .filter(|v| matches!(v.get("type").and_then(Value::as_str), Some("user" | "assistant")) && is_real(v))
        .collect())
}
