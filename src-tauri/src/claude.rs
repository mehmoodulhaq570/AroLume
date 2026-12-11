//! Runs the `claude` CLI in stream-json mode and relays its events to the UI.
//!
//! One process per project (the UI picks the project id). Every stdout line is parsed
//! as JSON and emitted as a `claude://event`, tagged with the project id and a generation
//! number the UI picks, so the UI can ignore late events from a process it already replaced.

use serde::Serialize;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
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
) -> Result<(), String> {
    let mut map = state.running.lock().map_err(|e| e.to_string())?;
    map.remove(&project); // drops and kills the old process of this project

    let mut cmd = Command::new("claude");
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
        // Stream a summary of Claude's thinking instead of empty blocks, as the CLI's own
        // screen does. Only for sessions the app starts; the user's settings file is not changed.
        "--settings",
        r#"{"showThinkingSummaries":true}"#,
    ]);
    if let Some(m) = model.filter(|m| !m.is_empty()) {
        cmd.args(["--model", &m]);
    }
    if let Some(m) = permission_mode.filter(|m| matches!(m.as_str(), "default" | "acceptEdits" | "plan")) {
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

/// Send one user message to the running session.
#[tauri::command]
pub fn send_message(state: State<'_, ClaudeState>, project: String, text: String) -> Result<(), String> {
    write_line(
        &state,
        &project,
        json!({ "type": "user", "message": { "role": "user", "content": text } }),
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
    if !matches!(mode.as_str(), "default" | "acceptEdits" | "plan") {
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
#[tauri::command]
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

/// Kill the running session of `project`, if any.
#[tauri::command]
pub fn stop_session(state: State<'_, ClaudeState>, project: String) -> Result<(), String> {
    let mut map = state.running.lock().map_err(|e| e.to_string())?;
    map.remove(&project);
    Ok(())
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
