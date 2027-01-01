//! Runs the `claude` CLI in stream-json mode and relays its events to the UI.
//!
//! One process per project (the UI picks the project id). Every stdout line is parsed
//! as JSON and emitted as a `claude://event`, tagged with the project id and a generation
//! number the UI picks, so the UI can ignore late events from a process it already replaced.

use serde::Serialize;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Stdio};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct Running {
    child: Child,
    stdin: ChildStdin,
    generation: u64,
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.child.kill();
    }
}

#[derive(Default)]
pub struct ClaudeState {
    /// Running processes, keyed by project id.
    running: Mutex<HashMap<String, Running>>,
}

#[derive(Clone, Serialize)]
struct EventPayload {
    project: String,
    #[serde(rename = "gen")]
    session_gen: u64,
    data: Value,
}

#[derive(Clone, Serialize)]
struct ExitPayload {
    project: String,
    #[serde(rename = "gen")]
    session_gen: u64,
}

/// Start a new `claude` process for `project` in `cwd`. A process already running for that
/// project is stopped first; other projects are not touched.
/// `session_gen` is chosen by the UI and tags every event from this process.
#[tauri::command]
pub fn start_session(
    app: AppHandle,
    state: State<'_, ClaudeState>,
    project: String,
    session_gen: u64,
    cwd: String,
    model: Option<String>,
    resume: Option<String>,
    permission_mode: Option<String>,
    mcp: Option<bool>,
    account: Option<String>,
    effort: Option<String>,
    fast: Option<bool>,
) -> Result<(), String> {
    let mut map = state.running.lock().map_err(|e| e.to_string())?;
    map.remove(&project); // drops and kills the old process of this project

    let mut cmd = crate::claude_exe::command();
    cmd.args([
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        // Permission prompts come to us as `control_request` / `can_use_tool`
        // on stdout; we answer with `control_response` on stdin.
        "--permission-prompt-tool",
        "stdio",
    ]);
    cmd.args(["--settings", &session_settings(fast.unwrap_or(false))]);
    if let Some(e) = effort.filter(|e| is_effort(e)) {
        cmd.args(["--effort", &e]);
    }
    if let Some(m) = model.filter(|m| !m.is_empty()) {
        cmd.args(["--model", &m]);
    }
    // Lets the user switch to "Allow everything" (bypassPermissions) during a session.
    // It does not turn it on by itself.
    cmd.arg("--allow-dangerously-skip-permissions");
    if let Some(m) = permission_mode.filter(|m| is_mode(m)) {
        cmd.args(["--permission-mode", &m]);
    }
    if let Some(id) = resume.filter(|id| !id.is_empty()) {
        cmd.args(["--resume", &id]);
    }
    // MCP servers are off unless the project turns them on: a local server such as a
    // plugin's browser tool can hold a few hundred MB of RAM per open project.
    if !mcp.unwrap_or(false) {
        cmd.arg("--strict-mcp-config");
    }
    // The project's login (see accounts.rs); without one the CLI uses the app's own setting.
    if let Some(dir) = crate::accounts::env_for(account.as_deref()) {
        cmd.env("CLAUDE_CONFIG_DIR", dir);
    }
    cmd.current_dir(&cwd)
        .env_remove("CLAUDECODE")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Could not start claude: {e}. Is Claude Code installed and on PATH?"))?;

    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;
    let stdin = child.stdin.take().ok_or("no stdin")?;

    let out_app = app.clone();
    let out_project = project.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            if line.trim().is_empty() {
                continue;
            }
            let data = serde_json::from_str::<Value>(&line)
                .unwrap_or_else(|_| json!({ "type": "_raw", "text": line }));
            let _ = out_app.emit("claude://event", EventPayload { project: out_project.clone(), session_gen, data });
        }
        let _ = out_app.emit("claude://exit", ExitPayload { project: out_project, session_gen });
    });

    let err_app = app.clone();
    let err_project = project.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines() {
            let Ok(line) = line else { break };
            let data = json!({ "type": "_stderr", "text": line });
            let _ = err_app.emit("claude://event", EventPayload { project: err_project.clone(), session_gen, data });
        }
    });

    map.insert(project, Running { child, stdin, generation: session_gen });
    Ok(())
}

fn write_line(state: &State<'_, ClaudeState>, project: &str, value: Value) -> Result<(), String> {
    let mut map = state.running.lock().map_err(|e| e.to_string())?;
    let running = map.get_mut(project).ok_or("No session is running for this project")?;
    let mut line = value.to_string();
    line.push('\n');
    running
        .stdin
        .write_all(line.as_bytes())
        .and_then(|_| running.stdin.flush())
        .map_err(|e| format!("Could not write to claude: {e}"))
}

fn is_effort(e: &str) -> bool {
    matches!(e, "low" | "medium" | "high" | "xhigh" | "max")
}

/// Settings for sessions the app starts. Thinking summaries stream like in the CLI's own screen;
/// `fastMode` asks for fast output (the CLI still decides if the account allows it).
/// The user's settings file is not changed.
fn session_settings(fast: bool) -> String {
    let mut s = json!({ "showThinkingSummaries": true });
    if fast {
        s["fastMode"] = json!(true);
    }
    s.to_string()
}

fn is_mode(m: &str) -> bool {
    matches!(m, "default" | "acceptEdits" | "plan" | "bypassPermissions")
}

/// An image attached to a message: base64 data without the `data:` prefix.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageIn {
    media_type: String,
    data: String,
}

/// The API takes PNG, JPEG, GIF and WebP, up to 5 MB each.
const IMAGE_TYPES: [&str; 4] = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const IMAGE_MAX_B64: usize = 5 * 1024 * 1024 * 4 / 3 + 4;

/// Message content: plain text, or image blocks followed by the text.
fn user_content(text: String, images: Vec<ImageIn>) -> Result<Value, String> {
    if images.is_empty() {
        return Ok(Value::String(text));
    }
    let mut blocks = Vec::with_capacity(images.len() + 1);
    for img in images {
        if !IMAGE_TYPES.contains(&img.media_type.as_str()) {
            return Err(format!("Images must be PNG, JPEG, GIF or WebP, not {}", img.media_type));
        }
        if img.data.len() > IMAGE_MAX_B64 {
            return Err("An image is larger than 5 MB".into());
        }
        blocks.push(json!({ "type": "image", "source": { "type": "base64", "media_type": img.media_type, "data": img.data } }));
    }
    if !text.trim().is_empty() {
        blocks.push(json!({ "type": "text", "text": text }));
    }
    Ok(Value::Array(blocks))
}

/// Send one user message to the running session.
#[tauri::command]
pub fn send_message(state: State<'_, ClaudeState>, project: String, text: String, images: Option<Vec<ImageIn>>) -> Result<(), String> {
    let content = user_content(text, images.unwrap_or_default())?;
    write_line(
        &state,
        &project,
        json!({ "type": "user", "message": { "role": "user", "content": content } }),
    )
}

/// Answer a `control_request` from the CLI (for example a permission prompt).
/// Pass `response` for success, or `error` to refuse a request we don't support.
#[tauri::command]
pub fn control_response(
    state: State<'_, ClaudeState>,
    project: String,
    request_id: String,
    response: Option<Value>,
    error: Option<String>,
) -> Result<(), String> {
    let body = match error {
        Some(err) => json!({ "subtype": "error", "request_id": request_id, "error": err }),
        None => json!({ "subtype": "success", "request_id": request_id, "response": response.unwrap_or(json!({})) }),
    };
    write_line(&state, &project, json!({ "type": "control_response", "response": body }))
}

/// Ask Claude to stop the current turn. The session stays open.
#[tauri::command]
pub fn interrupt(state: State<'_, ClaudeState>, project: String) -> Result<(), String> {
    let session = state.running.lock().map_err(|e| e.to_string())?.get(&project).map_or(0, |r| r.generation);
    let id = format!("int-{session}");
    write_line(
        &state,
        &project,
        json!({ "type": "control_request", "request_id": id, "request": { "subtype": "interrupt" } }),
    )
}

/// Ask the CLI for the plan usage limits. Costs no tokens.
#[tauri::command]
pub fn get_usage(state: State<'_, ClaudeState>, project: String) -> Result<(), String> {
    write_line(
        &state,
        &project,
        json!({ "type": "control_request", "request_id": "usage", "request": { "subtype": "get_usage" } }),
    )
}

/// Ask the CLI for its slash commands. The answer comes back as a `control_response` event.
#[tauri::command]
pub fn list_commands(state: State<'_, ClaudeState>, project: String) -> Result<(), String> {
    let session = state.running.lock().map_err(|e| e.to_string())?.get(&project).map_or(0, |r| r.generation);
    write_line(
        &state,
        &project,
        json!({ "type": "control_request", "request_id": format!("cmds-{session}"), "request": { "subtype": "initialize" } }),
    )
}

/// Change the permission mode of the running session without restarting it.
#[tauri::command]
pub fn set_permission_mode(state: State<'_, ClaudeState>, project: String, mode: String) -> Result<(), String> {
    if !is_mode(&mode) {
        return Err(format!("Unknown mode: {mode}"));
    }
    let session = state.running.lock().map_err(|e| e.to_string())?.get(&project).map_or(0, |r| r.generation);
    let id = format!("mode-{session}");
    write_line(
        &state,
        &project,
        json!({ "type": "control_request", "request_id": id, "request": { "subtype": "set_permission_mode", "mode": mode } }),
    )
}

/// Files under `root` for the @ menu, as relative paths with forward slashes.
/// Skips build and dependency folders. Stops at 5000 files.
#[tauri::command(async)]
pub fn list_files(root: String) -> Vec<String> {
    const SKIP: [&str; 8] = [".git", "node_modules", "target", "dist", "build", ".next", "__pycache__", ".venv"];
    let root = std::path::PathBuf::from(root);
    let mut out = Vec::new();
    let mut stack = vec![(root.clone(), 0u32)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let Ok(ft) = entry.file_type() else { continue };
            if ft.is_dir() {
                if depth < 8 && !SKIP.contains(&name.as_str()) {
                    stack.push((entry.path(), depth + 1));
                }
            } else if ft.is_file() {
                if let Ok(rel) = entry.path().strip_prefix(&root) {
                    out.push(rel.to_string_lossy().replace('\\', "/"));
                }
                if out.len() >= 5000 {
                    out.sort();
                    return out;
                }
            }
        }
    }
    out.sort();
    out
}

fn is_doc(path: &str) -> bool {
    let l = path.to_ascii_lowercase();
    l.ends_with(".md") || l.ends_with(".markdown") || l.ends_with(".mdx")
}

/// Markdown files under `root` with their last-modified time (Unix seconds), newest first.
#[tauri::command(async)]
pub fn list_docs(root: String) -> Vec<(String, u64)> {
    let base = std::path::PathBuf::from(&root);
    let mut out: Vec<(String, u64)> = list_files(root)
        .into_iter()
        .filter(|f| is_doc(f))
        .map(|f| {
            let secs = std::fs::metadata(base.join(&f))
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_secs());
            (f, secs)
        })
        .collect();
    out.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    out
}

/// Kill the running session of `project`, if any.
#[tauri::command]
pub fn stop_session(state: State<'_, ClaudeState>, project: String) -> Result<(), String> {
    let mut map = state.running.lock().map_err(|e| e.to_string())?;
    // A project id stops all of its chats ("<id>#<n>"); a chat key stops that one.
    let chats = format!("{project}#");
    map.retain(|k, _| *k != project && !k.starts_with(&chats));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn img(t: &str, data: &str) -> ImageIn {
        ImageIn { media_type: t.into(), data: data.into() }
    }

    #[test]
    fn effort_and_fast_settings() {
        assert!(is_effort("xhigh") && is_effort("low"));
        assert!(!is_effort("") && !is_effort("ultra") && !is_effort("--model"));
        assert_eq!(session_settings(false), r#"{"showThinkingSummaries":true}"#);
        let v: Value = serde_json::from_str(&session_settings(true)).unwrap();
        assert_eq!(v["fastMode"], json!(true));
        assert_eq!(v["showThinkingSummaries"], json!(true));
    }

    #[test]
    fn lists_only_markdown_docs() {
        let dir = std::env::temp_dir().join(format!("arolume-docs-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("notes")).unwrap();
        std::fs::create_dir_all(dir.join("node_modules")).unwrap();
        std::fs::write(dir.join("README.md"), "a").unwrap();
        std::fs::write(dir.join("notes").join("plan.MD"), "b").unwrap();
        std::fs::write(dir.join("main.rs"), "c").unwrap();
        std::fs::write(dir.join("node_modules").join("x.md"), "d").unwrap();
        let mut names: Vec<String> = list_docs(dir.to_string_lossy().into()).into_iter().map(|(f, t)| {
            assert!(t > 0);
            f
        }).collect();
        names.sort();
        std::fs::remove_dir_all(&dir).ok();
        assert_eq!(names, vec!["README.md", "notes/plan.MD"]);
    }

    #[test]
    fn text_only_stays_a_string() {
        assert_eq!(user_content("hi".into(), vec![]).unwrap(), json!("hi"));
    }

    #[test]
    fn images_come_before_the_text() {
        let v = user_content("look".into(), vec![img("image/png", "AAAA")]).unwrap();
        assert_eq!(v[0]["type"], "image");
        assert_eq!(v[0]["source"]["media_type"], "image/png");
        assert_eq!(v[0]["source"]["data"], "AAAA");
        assert_eq!(v[1], json!({ "type": "text", "text": "look" }));
    }

    #[test]
    fn image_without_text_has_no_empty_text_block() {
        let v = user_content("  ".into(), vec![img("image/jpeg", "AAAA")]).unwrap();
        assert_eq!(v.as_array().unwrap().len(), 1);
    }

    #[test]
    fn bad_images_are_refused() {
        assert!(user_content("x".into(), vec![img("image/bmp", "AAAA")]).is_err());
        assert!(user_content("x".into(), vec![img("image/png", &"A".repeat(IMAGE_MAX_B64 + 1))]).is_err());
    }

    #[test]
    fn known_modes() {
        assert!(is_mode("bypassPermissions"));
        assert!(is_mode("plan"));
        assert!(!is_mode("dontAsk"));
    }
}

/// Folder passed on the command line (`arolume D:\my\project`), if any.
#[tauri::command]
pub fn initial_folder() -> Option<String> {
    let arg = std::env::args().nth(1)?;
    let path = std::fs::canonicalize(&arg).ok()?;
    if !path.is_dir() {
        return None;
    }
    // canonicalize adds a \\?\ prefix on Windows; strip it for display.
    let s = path.to_string_lossy().to_string();
    Some(s.strip_prefix(r"\\?\").unwrap_or(&s).to_string())
}
