//! Read a project file for the file viewer, and its diff against git HEAD.
//! Paths must stay inside the project folder.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;

const MAX_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Serialize)]
pub struct FileData {
    text: String,
    size: u64,
    truncated: bool,
    binary: bool,
}

/// Resolve `path` (relative to `cwd`, or absolute) and make sure it is inside `cwd`.
fn inside(cwd: &str, path: &str) -> Result<PathBuf, String> {
    let root = Path::new(cwd).canonicalize().map_err(|e| e.to_string())?;
    let p = Path::new(path);
    let full = if p.is_absolute() { p.to_path_buf() } else { root.join(p) };
    let full = full.canonicalize().map_err(|e| e.to_string())?;
    if full.starts_with(&root) {
        Ok(full)
    } else {
        Err("File is outside the project folder".into())
    }
}

#[tauri::command]
pub fn read_file(cwd: String, path: String) -> Result<FileData, String> {
    use std::io::Read;
    let full = inside(&cwd, &path)?;
    let meta = std::fs::metadata(&full).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("Not a file".into());
    }
    let mut buf = Vec::new();
    std::fs::File::open(&full)
        .map_err(|e| e.to_string())?
        .take(MAX_BYTES)
        .read_to_end(&mut buf)
        .map_err(|e| e.to_string())?;
    let binary = buf.iter().take(8192).any(|&b| b == 0);
    Ok(FileData {
        text: if binary { String::new() } else { String::from_utf8_lossy(&buf).into_owned() },
        size: meta.len(),
        truncated: meta.len() > MAX_BYTES,
        binary,
    })
}

fn git(cwd: &str, args: &[&str]) -> Option<(bool, String)> {
    let mut cmd = Command::new("git");
    cmd.args(["-C", cwd, "-c", "core.quotepath=off"]).args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok()?;
    Some((out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned()))
}

/// Unified diff of one file against HEAD. A new untracked file shows as all added.
#[tauri::command]
pub fn git_file_diff(cwd: String, path: String) -> Option<String> {
    let full = inside(&cwd, &path).ok()?;
    let rel = full.strip_prefix(Path::new(&cwd).canonicalize().ok()?).ok()?.to_string_lossy().replace('\\', "/");
    let (ok, text) = git(&cwd, &["diff", "HEAD", "--no-color", "-U3", "--", &rel])?;
    if ok && !text.trim().is_empty() {
        return Some(text);
    }
    let (tracked, _) = git(&cwd, &["ls-files", "--error-unmatch", "--", &rel])?;
    if tracked {
        return Some(String::new());
    }
    let (_, text) = git(&cwd, &["diff", "--no-index", "--no-color", "--", "/dev/null", &rel])?;
    Some(text)
}
