//! Reads Claude Code's stored sessions (`<config dir>/projects/<folder key>/<id>.jsonl`)
//! so the app can list them and show their history. The file format is not a public API,
//! so anything we do not recognise is skipped instead of failing.

use serde::Serialize;
use serde_json::Value;
use std::io::{BufRead, BufReader};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::UNIX_EPOCH;

#[derive(Serialize)]
pub struct SessionInfo {
    id: String,
    title: String,
    /// Seconds since the Unix epoch.
    modified: u64,
}

/// The CLI names a project folder after the path with every non-alphanumeric character as `-`.
/// `account` is the project's config folder ("" or None = default, see accounts.rs).
fn project_dir(cwd: &str, account: Option<&str>) -> Option<PathBuf> {
    let key: String = cwd
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    Some(crate::accounts::config_dir(account)?.join("projects").join(key))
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
    let flag = |k: &str| line.get(k).and_then(Value::as_bool) == Some(true);
    // isCompactSummary: the summary /compact writes as a user line; not something the user typed.
    !flag("isMeta") && !flag("isSidechain") && !flag("isCompactSummary")
}

/// True for a slash command such as "/context" or "/model opus".
fn is_command(t: &str) -> bool {
    let Some(rest) = t.strip_prefix('/') else { return false };
    let name = rest.split_whitespace().next().unwrap_or("");
    !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ':'))
}

/// The session's first real prompt, on one line and at most 80 characters.
/// A session with only commands is titled by its first command.
fn session_title(lines: impl Iterator<Item = Value>) -> Option<String> {
    let mut first_command = None;
    let title = lines.into_iter().find_map(|v| match v.get("type").and_then(Value::as_str) {
        Some("user") if is_real(&v) => user_text(&v),
        // A prompt stopped before Claude answered is only stored as a queue entry.
        // Commands are queued too, with their raw text.
        Some("queue-operation") if v.get("operation").and_then(Value::as_str) == Some("enqueue") => {
            let t = v.get("content").and_then(Value::as_str).map(str::trim).unwrap_or("");
            if is_command(t) {
                first_command.get_or_insert_with(|| t.to_string());
                None
            } else if t.is_empty() || t.starts_with('<') {
                None
            } else {
                Some(t.to_string())
            }
        }
        _ => None,
    });
    let title = title.or(first_command)?;
    Some(title.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect())
}

/// Sessions that a plugin started for itself, not ones the user had. The ECC plugin
/// runs `claude -p` with this prompt to summarize a session (for example on /compact).
fn is_tool_run(title: &str) -> bool {
    const PREFIXES: [&str; 1] = ["Below is a conversation log from a Claude Code coding session."];
    PREFIXES.iter().any(|p| title.starts_with(p))
}

/// Past sessions for a folder, newest first (at most 30).
#[tauri::command(async)]
pub fn list_sessions(cwd: String, account: Option<String>) -> Vec<SessionInfo> {
    let Some(dir) = project_dir(&cwd, account.as_deref()) else { return vec![] };
    recent_sessions(&dir, 30)
}

/// Transcripts in `dir`, newest first.
fn chat_files(dir: &Path) -> Vec<(std::time::SystemTime, PathBuf)> {
    let Ok(rd) = std::fs::read_dir(dir) else { return vec![] };
    let mut files: Vec<_> = rd
        .flatten()
        .map(|e| (e.metadata().and_then(|m| m.modified()).unwrap_or(UNIX_EPOCH), e.path()))
        .filter(|(_, p)| p.extension().and_then(|e| e.to_str()) == Some("jsonl"))
        .collect();
    files.sort_by(|a, b| b.0.cmp(&a.0));
    files
}

/// What the list shows for one transcript. None for one without a prompt, or that a plugin made.
fn session_info(modified: std::time::SystemTime, path: &Path) -> Option<SessionInfo> {
    let id = path.file_stem()?.to_str()?.to_string();
    let file = std::fs::File::open(path).ok()?;
    // The first real prompt is near the top; do not read whole transcripts.
    let lines = BufReader::new(file).lines().take(200).flatten().filter_map(|l| serde_json::from_str::<Value>(&l).ok());
    let title = session_title(lines).filter(|t| !is_tool_run(t))?;
    Some(SessionInfo { id, title, modified: modified.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs()) })
}

/// The newest `max` chats in `dir`. Sorted by date first, so older transcripts are not opened.
fn recent_sessions(dir: &Path, max: usize) -> Vec<SessionInfo> {
    chat_files(dir).into_iter().filter_map(|(modified, path)| session_info(modified, &path)).take(max).collect()
}

#[derive(Serialize)]
pub struct FoundSession {
    #[serde(flatten)]
    info: SessionInfo,
    /// Text around the match. None when only the name the user gave the chat matched.
    snippet: Option<String>,
}

const MAX_FOUND: usize = 50;

/// Number of the latest search per folder. Typing on starts a new search, and the older one stops.
static SEARCHES: LazyLock<Mutex<HashMap<String, u64>>> = LazyLock::new(Default::default);

fn latest_search(cwd: &str) -> u64 {
    SEARCHES.lock().unwrap_or_else(|e| e.into_inner()).get(cwd).copied().unwrap_or(0)
}

/// Chats of a folder whose messages hold `query`, newest first (at most 50). `named` are the chats
/// whose given name matches; names are kept by the page. None when a newer search replaced this one.
#[tauri::command(async)]
pub fn search_sessions(cwd: String, account: Option<String>, query: String, named: Vec<String>) -> Option<Vec<FoundSession>> {
    let mine = {
        let mut all = SEARCHES.lock().unwrap_or_else(|e| e.into_inner());
        let n = all.entry(cwd.clone()).or_insert(0);
        *n += 1;
        *n
    };
    let Some(dir) = project_dir(&cwd, account.as_deref()) else { return Some(vec![]) };
    search_in(&dir, &query, &named, || latest_search(&cwd) == mine)
}

fn search_in(dir: &Path, query: &str, named: &[String], go_on: impl Fn() -> bool) -> Option<Vec<FoundSession>> {
    let query = fold(&one_line(query));
    let mut out = Vec::new();
    if query.is_empty() {
        return Some(out);
    }
    for (modified, path) in chat_files(dir) {
        if !go_on() {
            return None;
        }
        let Some(id) = path.file_stem().and_then(|s| s.to_str()) else { continue };
        let snippet = find_text(&path, &query);
        if snippet.is_none() && !named.iter().any(|n| n == id) {
            continue;
        }
        if let Some(info) = session_info(modified, &path) {
            out.push(FoundSession { info, snippet });
        }
        if out.len() >= MAX_FOUND {
            break;
        }
    }
    Some(out)
}

fn one_line(t: &str) -> String {
    t.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Lower case with exactly one character per character, so positions stay the same.
fn fold(t: &str) -> String {
    t.chars().map(|c| c.to_lowercase().next().unwrap_or(c)).collect()
}

/// The first message in a transcript that holds `query` (folded, on one line), cut to the part around it.
fn find_text(path: &Path, query: &str) -> Option<String> {
    // Most lines are tool output. Only a line with this word in it is worth parsing.
    // Quotes and backslashes are written differently in JSON, so such words cannot be used.
    let word = query.split(' ').filter(|w| !w.contains(['"', '\\'])).max_by_key(|w| w.len()).unwrap_or("");
    let file = std::fs::File::open(path).ok()?;
    BufReader::new(file).lines().map_while(Result::ok).filter(|l| fold(l).contains(word)).find_map(|l| {
        let v = serde_json::from_str::<Value>(&l).ok()?;
        if !matches!(v.get("type").and_then(Value::as_str), Some("user" | "assistant")) || !is_real(&v) {
            return None;
        }
        snippet(&user_text(&v)?, query)
    })
}

fn snippet(text: &str, query: &str) -> Option<String> {
    let text = one_line(text);
    let folded = fold(&text);
    let at = folded[..folded.find(query)?].chars().count();
    let start = at.saturating_sub(12);
    let part: String = text.chars().skip(start).take(100).collect();
    Some(if start > 0 { format!("…{part}") } else { part })
}

/// The user and assistant messages of one stored session, in order.
#[tauri::command(async)]
pub fn load_session(app: tauri::AppHandle, cwd: String, id: String, account: Option<String>) -> Result<Vec<Value>, String> {
    if !valid_id(&id) {
        return Err("Bad session id".into());
    }
    let dir = project_dir(&cwd, account.as_deref()).ok_or("No home folder")?;
    let file = std::fs::File::open(dir.join(format!("{id}.jsonl"))).map_err(|e| format!("Could not open the session: {e}"))?;
    let mut lines: Vec<Value> = BufReader::new(file)
        .lines()
        .flatten()
        .filter_map(|l| serde_json::from_str::<Value>(&l).ok())
        .filter(|v| match v.get("type").and_then(Value::as_str) {
            Some("user" | "assistant") => is_real(v),
            // Output of a command such as /context, and the /compact marker.
            Some("system") => matches!(v.get("subtype").and_then(Value::as_str), Some("local_command" | "compact_boundary")),
            // Kept so a prompt stopped before Claude answered still shows (see historyItems).
            Some("queue-operation") => v.get("operation").and_then(Value::as_str) == Some("enqueue"),
            _ => false,
        })
        .collect();
    if let Some(saved) = thinking_file(&app, &id).and_then(|p| std::fs::read_to_string(p).ok()) {
        fill_thinking(&mut lines, &saved);
    }
    lines.extend(helper_lines(&dir.join(&id).join("subagents"), None));
    Ok(lines)
}

/// Deletes a stored chat: its transcript, its helper-agent folder and the app's saved thinking.
#[tauri::command(async)]
pub fn delete_session(app: tauri::AppHandle, cwd: String, id: String, account: Option<String>) -> Result<(), String> {
    if !valid_id(&id) {
        return Err("Bad session id".into());
    }
    let dir = project_dir(&cwd, account.as_deref()).ok_or("No home folder")?;
    std::fs::remove_file(dir.join(format!("{id}.jsonl"))).map_err(|e| format!("Could not delete the chat: {e}"))?;
    let _ = std::fs::remove_dir_all(dir.join(&id));
    if let Some(p) = thinking_file(&app, &id) {
        let _ = std::fs::remove_file(p);
    }
    Ok(())
}

/// One helper agent's lines, read when its Agent call finishes, so the live chat shows its messages too.
#[tauri::command(async)]
pub fn load_helper(cwd: String, session: String, tool: String, account: Option<String>) -> Result<Vec<Value>, String> {
    if !valid_id(&session) {
        return Err("Bad session id".into());
    }
    let dir = project_dir(&cwd, account.as_deref()).ok_or("No home folder")?.join(&session).join("subagents");
    Ok(helper_lines(&dir, Some(&tool)))
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 100 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Lines of each helper agent the session started, tagged with the Agent call that started it
/// (`parent_tool_use_id`, as in live events). The CLI keeps them in `<session>/subagents/`.
fn helper_lines(dir: &std::path::Path, only: Option<&str>) -> Vec<Value> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut metas: Vec<PathBuf> = entries.flatten().map(|e| e.path()).filter(|p| p.to_string_lossy().ends_with(".meta.json")).collect();
    metas.sort();
    let mut out = Vec::new();
    for meta in metas {
        let parent = std::fs::read_to_string(&meta)
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .and_then(|v| v.get("toolUseId").and_then(Value::as_str).map(String::from));
        let Some(parent) = parent else { continue };
        if only.is_some_and(|t| t != parent) {
            continue;
        }
        let jsonl = PathBuf::from(meta.to_string_lossy().trim_end_matches(".meta.json").to_string() + ".jsonl");
        let Ok(file) = std::fs::File::open(&jsonl) else { continue };
        out.extend(helper_from(BufReader::new(file).lines().flatten().filter_map(|l| serde_json::from_str::<Value>(&l).ok()), &parent));
    }
    out
}

/// The helper's messages and tool results; its prompt (a plain-text user line) is left out.
fn helper_from(lines: impl Iterator<Item = Value>, parent: &str) -> Vec<Value> {
    lines
        .filter(|v| match v.get("type").and_then(Value::as_str) {
            Some("assistant") => v.get("isMeta").and_then(Value::as_bool) != Some(true),
            Some("user") => v.pointer("/message/content").map(Value::is_array) == Some(true),
            _ => false,
        })
        .map(|mut v| {
            v["parent_tool_use_id"] = Value::String(parent.to_string());
            v
        })
        .collect()
}

/// The CLI often stores thinking blocks without their text. The app saves the text it streamed
/// (see save_thinking) and puts it back here, matched by message id and block order.
fn fill_thinking(lines: &mut [Value], saved: &str) {
    let mut texts: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
    for v in saved.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()) {
        if let (Some(m), Some(t)) = (v.get("message").and_then(Value::as_str), v.get("text").and_then(Value::as_str)) {
            texts.entry(m.to_string()).or_default().push(t.to_string());
        }
    }
    let mut seen: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for line in lines.iter_mut() {
        let Some(mid) = line.pointer("/message/id").and_then(Value::as_str).map(String::from) else { continue };
        let Some(blocks) = line.pointer_mut("/message/content").and_then(Value::as_array_mut) else { continue };
        for b in blocks.iter_mut().filter(|b| b.get("type").and_then(Value::as_str) == Some("thinking")) {
            let n = seen.entry(mid.clone()).or_insert(0);
            let empty = b.get("thinking").and_then(Value::as_str).map_or(true, str::is_empty);
            if let (true, Some(t)) = (empty, texts.get(&mid).and_then(|v| v.get(*n))) {
                b["thinking"] = Value::String(t.clone());
            }
            *n += 1;
        }
    }
}

fn thinking_file(app: &tauri::AppHandle, session: &str) -> Option<PathBuf> {
    use tauri::Manager;
    Some(app.path().app_data_dir().ok()?.join("thinking").join(format!("{session}.jsonl")))
}

/// Keep the text of one thinking block that streamed in, so a reloaded chat can show it.
#[tauri::command]
pub fn save_thinking(app: tauri::AppHandle, session: String, message: String, text: String) -> Result<(), String> {
    use std::io::Write;
    if !valid_id(&session) || message.is_empty() || text.is_empty() {
        return Err("Bad thinking entry".into());
    }
    let path = thinking_file(&app, &session).ok_or("No app data folder")?;
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&path).map_err(|e| e.to_string())?;
    writeln!(f, "{}", serde_json::json!({ "message": message, "text": text })).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn user(content: Value) -> Value {
        json!({ "type": "user", "message": { "role": "user", "content": content } })
    }

    #[test]
    fn lists_the_newest_chats_and_skips_ones_without_a_title() {
        let dir = std::env::temp_dir().join(format!("arolume-sessions-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let add = |name: &str, line: Value, secs: u64| {
            let p = dir.join(name);
            std::fs::write(&p, line.to_string()).unwrap();
            let f = std::fs::OpenOptions::new().write(true).open(&p).unwrap();
            f.set_modified(UNIX_EPOCH + std::time::Duration::from_secs(secs)).unwrap();
        };
        add("old.jsonl", user(json!("old")), 1000);
        add("new.jsonl", user(json!("new")), 4000);
        add("empty.jsonl", json!({ "type": "summary" }), 5000);
        add("mid.jsonl", user(json!("mid")), 2000);
        add("notes.txt", user(json!("no")), 6000);
        let list: Vec<_> = recent_sessions(&dir, 2).into_iter().map(|s| (s.id, s.title, s.modified)).collect();
        std::fs::remove_dir_all(&dir).ok();
        assert_eq!(list, [("new".into(), "new".into(), 4000), ("mid".to_string(), "mid".to_string(), 2000)]);
    }

    #[test]
    fn search_finds_messages_and_named_chats() {
        let dir = std::env::temp_dir().join(format!("arolume-search-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let add = |name: &str, lines: &[Value], secs: u64| {
            let p = dir.join(name);
            std::fs::write(&p, lines.iter().map(Value::to_string).collect::<Vec<_>>().join("\n")).unwrap();
            let f = std::fs::OpenOptions::new().write(true).open(&p).unwrap();
            f.set_modified(UNIX_EPOCH + std::time::Duration::from_secs(secs)).unwrap();
        };
        let tool = user(json!([{ "type": "tool_result", "tool_use_id": "t", "content": "payment gateway" }]));
        add("a.jsonl", &[user(json!("First question")), assistant("m", json!([{ "type": "text", "text": "We changed how the big\nPayment   Gateway works" }]))], 1000);
        add("b.jsonl", &[user(json!("Unrelated")), tool], 3000);
        add("c.jsonl", &[user(json!("Say \"hello world\" to \u{130}zmir"))], 2000);
        let run = |q: &str, named: &[&str]| -> Vec<(String, Option<String>)> {
            let named: Vec<String> = named.iter().map(|s| s.to_string()).collect();
            search_in(&dir, q, &named, || true).unwrap().into_iter().map(|f| (f.info.id, f.snippet)).collect()
        };
        // Any case and spacing, in replies too, but not in tool output.
        assert_eq!(run(" payment gateway ", &[]), [("a".to_string(), Some("…how the big Payment Gateway works".to_string()))]);
        assert_eq!(run("\"hello", &[])[0].0, "c");
        assert_eq!(run("world\" TO", &[])[0].0, "c");
        // A chat found by its given name has no snippet. Newest first.
        assert_eq!(run("question", &["b"]), [("b".to_string(), None), ("a".to_string(), Some("First question".to_string()))]);
        assert!(run("nothing like this", &[]).is_empty());
        assert!(run("  ", &["b"]).is_empty());
        assert!(search_in(&dir, "question", &[], || false).is_none());
        std::fs::remove_dir_all(&dir).ok();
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
    fn title_skips_a_queued_command() {
        let lines = vec![
            json!({ "type": "queue-operation", "operation": "enqueue", "content": "/context" }),
            user(json!("<command-name>/context</command-name>")),
            json!({ "type": "queue-operation", "operation": "enqueue", "content": "Fix the bug" }),
            user(json!("Fix the bug")),
        ];
        assert_eq!(session_title(lines.into_iter()).as_deref(), Some("Fix the bug"));
    }

    #[test]
    fn title_is_the_command_when_there_is_no_prompt() {
        let lines = vec![
            json!({ "type": "queue-operation", "operation": "enqueue", "content": "/context" }),
            user(json!("<command-name>/context</command-name>")),
        ];
        assert_eq!(session_title(lines.into_iter()).as_deref(), Some("/context"));
    }

    #[test]
    fn the_compact_summary_is_not_a_prompt() {
        let mut summary = user(json!("This session is being continued from a previous conversation"));
        summary["isCompactSummary"] = json!(true);
        assert!(!is_real(&summary));
        assert!(is_real(&user(json!("hi"))));
    }

    #[test]
    fn plugin_summary_runs_are_not_listed() {
        let lines = vec![json!({ "type": "queue-operation", "operation": "enqueue", "content": "Below is a conversation log from a Claude Code coding session.\nCreate a summary" })];
        assert!(is_tool_run(&session_title(lines.into_iter()).unwrap()));
        assert!(!is_tool_run("Below is my plan"));
    }

    #[test]
    fn a_path_is_not_a_command() {
        assert!(is_command("/model opus"));
        assert!(!is_command("/src/main.rs is broken"));
        assert!(!is_command("fix /context"));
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
        let d = project_dir(r"D:\My Projects\app", None).unwrap();
        assert!(d.ends_with("D--My-Projects-app"));
    }

    fn assistant(id: &str, blocks: Value) -> Value {
        json!({ "type": "assistant", "message": { "id": id, "role": "assistant", "content": blocks } })
    }

    #[test]
    fn saved_thinking_fills_empty_blocks_in_order() {
        let mut lines = vec![
            assistant("m1", json!([{ "type": "thinking", "thinking": "", "signature": "x" }])),
            assistant("m1", json!([{ "type": "text", "text": "hi" }])),
            assistant("m1", json!([{ "type": "thinking", "thinking": "" }])),
            assistant("m2", json!([{ "type": "thinking", "thinking": "kept" }])),
            assistant("m3", json!([{ "type": "thinking", "thinking": "" }])),
        ];
        let saved = "{\"message\":\"m1\",\"text\":\"first\"}\n{\"message\":\"m1\",\"text\":\"second\"}\n{\"message\":\"m2\",\"text\":\"other\"}\nnot json\n";
        fill_thinking(&mut lines, saved);
        let t = |i: usize| lines[i].pointer("/message/content/0/thinking").unwrap().as_str().unwrap().to_string();
        assert_eq!((t(0), t(2), t(3), t(4)), ("first".into(), "second".into(), "kept".into(), "".into()));
    }

    #[test]
    fn helper_lines_are_tagged_and_skip_the_prompt() {
        let lines = vec![
            user(json!("Summarize the files")),
            json!({ "type": "attachment" }),
            assistant("a1", json!([{ "type": "tool_use", "id": "s1", "name": "Read", "input": {} }])),
            user(json!([{ "type": "tool_result", "tool_use_id": "s1", "content": "ok" }])),
            assistant("a2", json!([{ "type": "text", "text": "Done." }])),
        ];
        let out = helper_from(lines.into_iter(), "toolu_1");
        assert_eq!(out.len(), 3);
        assert!(out.iter().all(|v| v["parent_tool_use_id"] == "toolu_1"));
    }

    #[test]
    fn session_ids_are_checked() {
        assert!(valid_id("a6af7d03-8ea8-49ad-ab43-dde4f034055b"));
        assert!(!valid_id("../x"));
        assert!(!valid_id(""));
    }
}
