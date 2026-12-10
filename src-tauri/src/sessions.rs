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
    // "<...>" lines are CLI wrappers; "[Request interrupted by user]" is the CLI's stop marker.
    if t.is_empty() || t.starts_with('<') || t.starts_with("[Request interrupted by user") {
        return None;
    }
    Some(t.to_string())
}

fn is_real(line: &Value) -> bool {
    line.get("isMeta").and_then(Value::as_bool) != Some(true)
        && line.get("isSidechain").and_then(Value::as_bool) != Some(true)
}

/// The session's first real prompt, on one line and at most 80 characters.
fn session_title(lines: impl Iterator<Item = Value>) -> Option<String> {
    let title = lines.into_iter().find_map(|v| match v.get("type").and_then(Value::as_str) {
        Some("user") if is_real(&v) => user_text(&v),
        // A prompt stopped before Claude answered is only stored as a queue entry.
        Some("queue-operation") if v.get("operation").and_then(Value::as_str) == Some("enqueue") => v
            .get("content")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|t| !t.is_empty() && !t.starts_with('<'))
            .map(String::from),
        _ => None,
    })?;
    Some(title.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect())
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
        let lines = BufReader::new(file).lines().take(200).flatten().filter_map(|l| serde_json::from_str::<Value>(&l).ok());
        let Some(title) = session_title(lines) else { continue };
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
        .filter(|v| match v.get("type").and_then(Value::as_str) {
            Some("user" | "assistant") => is_real(v),
            // Kept so a prompt stopped before Claude answered still shows (see historyItems).
            Some("queue-operation") => v.get("operation").and_then(Value::as_str) == Some("enqueue"),
            _ => false,
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn user(content: Value) -> Value {
        json!({ "type": "user", "message": { "role": "user", "content": content } })
    }

    #[test]
    fn title_is_the_first_real_prompt_on_one_line() {
        let lines = vec![
            json!({ "type": "summary" }),
            user(json!("<command-name>/clear</command-name>")),
            user(json!([{ "type": "tool_result", "content": "x" }])),
            user(json!("Fix   the\nbug")),
            user(json!("later prompt")),
        ];
        assert_eq!(session_title(lines.into_iter()).as_deref(), Some("Fix the bug"));
    }

    #[test]
    fn title_skips_meta_lines_and_the_stop_marker() {
        let mut meta = user(json!("hook note"));
        meta["isMeta"] = json!(true);
        let lines = vec![meta, user(json!([{ "type": "text", "text": "[Request interrupted by user]" }])), user(json!("real"))];
        assert_eq!(session_title(lines.into_iter()).as_deref(), Some("real"));
    }

    #[test]
    fn title_falls_back_to_a_queued_prompt_that_was_stopped_early() {
        let lines = vec![
            json!({ "type": "queue-operation", "operation": "enqueue", "content": "Write an essay" }),
            json!({ "type": "queue-operation", "operation": "dequeue" }),
            user(json!([{ "type": "text", "text": "[Request interrupted by user]" }])),
        ];
        assert_eq!(session_title(lines.into_iter()).as_deref(), Some("Write an essay"));
    }

    #[test]
    fn title_is_cut_to_80_characters() {
        let t = session_title(vec![user(json!("a".repeat(200)))].into_iter()).unwrap();
        assert_eq!(t.chars().count(), 80);
    }

    #[test]
    fn no_title_without_a_prompt() {
        assert_eq!(session_title(vec![json!({ "type": "summary" })].into_iter()), None);
    }

    #[test]
    fn project_dir_replaces_non_alphanumerics() {
        let d = project_dir(r"D:\My Projects\app").unwrap();
        assert!(d.ends_with("D--My-Projects-app"));
    }
}
