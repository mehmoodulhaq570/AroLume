//! Runs the `claude` CLI in stream-json mode and relays its events to the UI.
//!
//! One session at a time. Every stdout line is parsed as JSON and emitted as a
//! `claude://event`, tagged with a generation number the UI picks, so the UI
//! can ignore late events from a process it already replaced.

use serde::Serialize;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct Running {
    child: Child,
    stdin: ChildStdin,
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.child.kill();
    }
}

#[derive(Default)]
pub struct ClaudeState {
    running: Mutex<Option<Running>>,
    generation: AtomicU64,
}

#[derive(Clone, Serialize)]
struct EventPayload {
    #[serde(rename = "gen")]
    session_gen: u64,
    data: Value,
}

#[derive(Clone, Serialize)]
struct ExitPayload {
    #[serde(rename = "gen")]
    session_gen: u64,
}

/// Start a new `claude` process in `cwd`. Any running session is stopped first.
/// `session_gen` is chosen by the UI and tags every event from this process.
#[tauri::command]
pub fn start_session(
    app: AppHandle,
    state: State<'_, ClaudeState>,
    session_gen: u64,
    cwd: String,
    model: Option<String>,
    resume: Option<String>,
    permission_mode: Option<String>,
) -> Result<(), String> {
    let mut slot = state.running.lock().map_err(|e| e.to_string())?;
    *slot = None; // drops and kills the old process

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

    state.generation.store(session_gen, Ordering::SeqCst);
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;
    let stdin = child.stdin.take().ok_or("no stdin")?;

    let out_app = app.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            if line.trim().is_empty() {
                continue;
            }
            let data = serde_json::from_str::<Value>(&line)
                .unwrap_or_else(|_| json!({ "type": "_raw", "text": line }));
            let _ = out_app.emit("claude://event", EventPayload { session_gen, data });
        }
        let _ = out_app.emit("claude://exit", ExitPayload { session_gen });
    });

    let err_app = app.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines() {
            let Ok(line) = line else { break };
            let data = json!({ "type": "_stderr", "text": line });
            let _ = err_app.emit("claude://event", EventPayload { session_gen, data });
        }
    });

    *slot = Some(Running { child, stdin });
    Ok(())
}

fn write_line(state: &State<'_, ClaudeState>, value: Value) -> Result<(), String> {
    let mut slot = state.running.lock().map_err(|e| e.to_string())?;
    let running = slot.as_mut().ok_or("No session is running")?;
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
pub fn send_message(state: State<'_, ClaudeState>, text: String) -> Result<(), String> {
    write_line(
        &state,
        json!({ "type": "user", "message": { "role": "user", "content": text } }),
    )
}

/// Answer a `control_request` from the CLI (for example a permission prompt).
/// Pass `response` for success, or `error` to refuse a request we don't support.
#[tauri::command]
pub fn control_response(
    state: State<'_, ClaudeState>,
    request_id: String,
    response: Option<Value>,
    error: Option<String>,
) -> Result<(), String> {
    let body = match error {
        Some(err) => json!({ "subtype": "error", "request_id": request_id, "error": err }),
        None => json!({ "subtype": "success", "request_id": request_id, "response": response.unwrap_or(json!({})) }),
    };
    write_line(&state, json!({ "type": "control_response", "response": body }))
}

/// Ask Claude to stop the current turn. The session stays open.
#[tauri::command]
pub fn interrupt(state: State<'_, ClaudeState>) -> Result<(), String> {
    let id = format!("int-{}", state.generation.load(Ordering::SeqCst));
    write_line(
        &state,
        json!({ "type": "control_request", "request_id": id, "request": { "subtype": "interrupt" } }),
    )
}

/// Change the permission mode of the running session without restarting it.
#[tauri::command]
pub fn set_permission_mode(state: State<'_, ClaudeState>, mode: String) -> Result<(), String> {
    if !matches!(mode.as_str(), "default" | "acceptEdits" | "plan") {
        return Err(format!("Unknown mode: {mode}"));
    }
    let id = format!("mode-{}", state.generation.load(Ordering::SeqCst));
    write_line(
        &state,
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

/// Kill the running session, if any.
#[tauri::command]
pub fn stop_session(state: State<'_, ClaudeState>) -> Result<(), String> {
    let mut slot = state.running.lock().map_err(|e| e.to_string())?;
    *slot = None;
    Ok(())
}

/// Folder passed on the command line (`claude-terminal D:\my\project`), if any.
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
