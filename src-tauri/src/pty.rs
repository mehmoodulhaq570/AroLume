//! Real shells (PowerShell, Git Bash) running in a pseudo-terminal (ConPTY on Windows).
//!
//! The UI picks an id per terminal. Output is sent as `pty://data` events with
//! UTF-8 text; when the shell exits we send `pty://exit`. Exit is detected by
//! waiting on the process: with ConPTY the output pipe stays open after the
//! shell quits, so end-of-output alone is not a reliable signal.

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

struct Term {
    /// Unique per spawn, so an old shell's exit can't remove a newer shell with the same id.
    serial: u64,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

impl Drop for Term {
    fn drop(&mut self) {
        let _ = self.killer.kill();
    }
}

#[derive(Default)]
pub struct PtyState {
    terms: Mutex<HashMap<u32, Term>>,
}

static SERIAL: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

#[derive(Clone, Serialize)]
struct DataPayload {
    id: u32,
    data: String,
}

#[derive(Clone, Serialize)]
struct ExitPayload {
    id: u32,
    /// None when the exit status could not be read.
    code: Option<u32>,
}

#[derive(Clone, Serialize)]
pub struct ShellInfo {
    id: &'static str,
    name: &'static str,
}

fn which(exe: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|dir| dir.join(exe))
        .find(|p| p.is_file())
}

fn git_bash() -> Option<PathBuf> {
    let candidates = [
        r"C:\Program Files\Git\bin\bash.exe",
        r"C:\Program Files (x86)\Git\bin\bash.exe",
    ];
    candidates.iter().map(PathBuf::from).find(|p| p.is_file()).or_else(|| {
        // git.exe lives in <Git>\cmd; bash.exe in <Git>\bin.
        let git = which("git.exe")?;
        let bash = git.parent()?.parent()?.join("bin").join("bash.exe");
        bash.is_file().then_some(bash)
    })
}

/// Program and arguments for a shell id.
fn shell_command(shell: &str) -> Option<(PathBuf, Vec<&'static str>)> {
    match shell {
        "powershell" => {
            let exe = which("pwsh.exe").or_else(|| which("powershell.exe"))?;
            Some((exe, vec!["-NoLogo"]))
        }
        "gitbash" => Some((git_bash()?, vec!["--login", "-i"])),
        "cmd" => Some((which("cmd.exe")?, vec![])),
        _ => None,
    }
}

/// Shells found on this machine, in the order the UI should offer them.
#[tauri::command]
pub fn pty_shells() -> Vec<ShellInfo> {
    let all = [
        ShellInfo { id: "powershell", name: "PowerShell" },
        ShellInfo { id: "gitbash", name: "Git Bash" },
        ShellInfo { id: "cmd", name: "Command Prompt" },
    ];
    all.into_iter().filter(|s| shell_command(s.id).is_some()).collect()
}

/// Turns raw bytes into UTF-8 text without breaking characters split across reads.
struct Utf8Stream {
    pending: Vec<u8>,
}

impl Utf8Stream {
    fn push(&mut self, bytes: &[u8]) -> String {
        self.pending.extend_from_slice(bytes);
        let mut out = String::new();
        loop {
            match std::str::from_utf8(&self.pending) {
                Ok(s) => {
                    out.push_str(s);
                    self.pending.clear();
                    return out;
                }
                Err(e) => {
                    let good = e.valid_up_to();
                    out.push_str(std::str::from_utf8(&self.pending[..good]).unwrap_or_default());
                    match e.error_len() {
                        // Invalid bytes: replace and keep going.
                        Some(bad) => {
                            out.push('\u{FFFD}');
                            self.pending.drain(..good + bad);
                        }
                        // Incomplete character at the end: wait for more bytes.
                        None => {
                            self.pending.drain(..good);
                            return out;
                        }
                    }
                }
            }
        }
    }
}

#[tauri::command]
pub fn pty_spawn(
    app: AppHandle,
    state: State<'_, PtyState>,
    id: u32,
    shell: String,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    account: Option<String>,
) -> Result<(), String> {
    let (exe, args) = shell_command(&shell).ok_or_else(|| format!("Shell not found: {shell}"))?;
    let pair = native_pty_system()
        .openpty(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| format!("Could not open a terminal: {e}"))?;

    let mut cmd = CommandBuilder::new(exe);
    cmd.args(args);
    if let Some(dir) = cwd.filter(|d| std::path::Path::new(d).is_dir()) {
        cmd.cwd(dir);
    }
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    cmd.env_remove("CLAUDECODE");
    // `claude` typed in this terminal uses the project's login too.
    if let Some(dir) = crate::accounts::env_for(account.as_deref()) {
        cmd.env("CLAUDE_CONFIG_DIR", dir);
    }

    let mut child = pair.slave.spawn_command(cmd).map_err(|e| format!("Could not start {shell}: {e}"))?;
    drop(pair.slave);
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;

    let killer = child.clone_killer();
    let serial = SERIAL.fetch_add(1, std::sync::atomic::Ordering::Relaxed);

    let out_app = app.clone();
    std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        let mut text = Utf8Stream { pending: Vec::new() };
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let data = text.push(&buf[..n]);
                    if !data.is_empty() {
                        let _ = out_app.emit("pty://data", DataPayload { id, data });
                    }
                }
            }
        }
    });

    // Wait for the shell to end, then close its terminal (which also ends the reader).
    std::thread::spawn(move || {
        let code = child.wait().ok().map(|s| s.exit_code());
        let state = app.state::<PtyState>();
        // Only report and remove this shell; a newer one may have taken the id since.
        let current = match state.terms.lock() {
            Ok(mut terms) if terms.get(&id).map_or(true, |t| t.serial == serial) => {
                terms.remove(&id);
                true
            }
            _ => false,
        };
        if current {
            let _ = app.emit("pty://exit", ExitPayload { id, code });
        }
    });

    let mut terms = state.terms.lock().map_err(|e| e.to_string())?;
    // A shell left over under this id (for example after the page reloaded) is ended first.
    terms.remove(&id);
    terms.insert(id, Term { serial, master: pair.master, writer, killer });
    Ok(())
}

#[tauri::command]
pub fn pty_write(state: State<'_, PtyState>, id: u32, data: String) -> Result<(), String> {
    let mut terms = state.terms.lock().map_err(|e| e.to_string())?;
    let term = terms.get_mut(&id).ok_or("Terminal is closed")?;
    term.writer
        .write_all(data.as_bytes())
        .and_then(|_| term.writer.flush())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pty_resize(state: State<'_, PtyState>, id: u32, cols: u16, rows: u16) -> Result<(), String> {
    let terms = state.terms.lock().map_err(|e| e.to_string())?;
    let term = terms.get(&id).ok_or("Terminal is closed")?;
    term.master
        .resize(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| e.to_string())
}

/// End every shell. The UI calls this when it loads, so shells from before a page reload don't linger.
#[tauri::command]
pub fn pty_kill_all(state: State<'_, PtyState>) -> Result<(), String> {
    state.terms.lock().map_err(|e| e.to_string())?.clear();
    Ok(())
}

#[tauri::command]
pub fn pty_kill(state: State<'_, PtyState>, id: u32) -> Result<(), String> {
    let mut terms = state.terms.lock().map_err(|e| e.to_string())?;
    terms.remove(&id); // Drop kills the shell
    Ok(())
}
