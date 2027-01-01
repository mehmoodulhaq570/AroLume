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

#[tauri::command(async)]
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

/// Error text `write_file` returns when the file no longer holds what the editor started from.
const CHANGED: &str = "CHANGED_ON_DISK";

/// Save edited text over an existing file in the project. With `expected`, nothing is written
/// if the file on disk no longer holds that text (Claude or another program changed it).
#[tauri::command(async)]
pub fn write_file(cwd: String, path: String, text: String, expected: Option<String>) -> Result<(), String> {
    let full = inside(&cwd, &path)?;
    let meta = std::fs::metadata(&full).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("Not a file".into());
    }
    if meta.len() > MAX_BYTES || text.len() as u64 > MAX_BYTES {
        return Err("The file is too large to edit here".into());
    }
    let now = std::fs::read(&full).map_err(|e| e.to_string())?;
    let now = std::str::from_utf8(&now).map_err(|_| "The file is not UTF-8 text".to_string())?;
    if expected.is_some_and(|want| want != now) {
        return Err(CHANGED.into());
    }
    std::fs::write(&full, text).map_err(|e| e.to_string())
}

fn git(cwd: &str, args: &[&str]) -> Option<(bool, String)> {
    let mut cmd = Command::new("git");
    // Reading must not hold the index lock: a Stage at the same moment would fail.
    cmd.args(["--no-optional-locks", "--literal-pathspecs", "-C", cwd, "-c", "core.quotepath=off"]).args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok()?;
    Some((out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned()))
}

/// Unified diff of one file against HEAD. A new untracked file shows as all added.
#[tauri::command(async)]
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

const MAX_IMAGE_BYTES: u64 = 20 * 1024 * 1024;

/// MIME type for the image formats the viewer shows, by file extension.
pub fn image_mime(path: &str) -> Option<&'static str> {
    let ext = Path::new(path).extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        _ => return None,
    })
}

fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

/// An image inside the project as a `data:` URL (the page may show data: images, not files).
#[tauri::command(async)]
pub fn read_image(cwd: String, path: String) -> Result<String, String> {
    let full = inside(&cwd, &path)?;
    let mime = image_mime(&path).ok_or("Not an image")?;
    let len = std::fs::metadata(&full).map_err(|e| e.to_string())?.len();
    if len > MAX_IMAGE_BYTES {
        return Err(format!("Image is too large to show ({} MB)", len / 1024 / 1024));
    }
    let bytes = std::fs::read(&full).map_err(|e| e.to_string())?;
    Ok(format!("data:{mime};base64,{}", base64(&bytes)))
}

/// `canonicalize` gives `\\?\C:\...` on Windows; other programs want the plain form.
fn plain(p: &Path) -> String {
    let s = p.to_string_lossy();
    s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
}

fn on_path(exe: &str) -> Option<PathBuf> {
    std::env::split_paths(&std::env::var_os("PATH")?).map(|d| d.join(exe)).find(|p| p.is_file())
}

/// Types whose default app shows the file. Anything else (.bat, .js, .py, .lnk, no extension...) may be run
/// by its default app, so it is opened as text instead.
fn opens_safely(path: &str) -> bool {
    const SHOWN: [&str; 38] = [
        "md", "markdown", "mdx", "txt", "log", "csv", "tsv", "json", "jsonc", "yaml", "yml", "toml", "ini", "xml", "css", "scss", "less",
        "ts", "tsx", "jsx", "rs", "go", "c", "h", "cpp", "hpp", "cs", "java", "sql", "pdf", "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif",
    ];
    let ext = Path::new(path).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    SHOWN.contains(&ext.as_str())
}

/// Open a project file in VS Code at `line` if it is installed. Without it, use the default app for
/// types that are only shown, and Notepad for the rest, so opening a file never runs it.
#[tauri::command]
pub fn open_in_editor(cwd: String, path: String, line: Option<u32>) -> Result<(), String> {
    let full = plain(&inside(&cwd, &path)?);
    if let Some(code) = on_path("code.cmd") {
        let mut cmd = Command::new(code);
        cmd.args(["-g", &format!("{full}:{}", line.unwrap_or(1))]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        if cmd.spawn().is_ok() {
            return Ok(());
        }
    }
    if cfg!(windows) && !opens_safely(&full) {
        return Command::new("notepad.exe").arg(&full).spawn().map(|_| ()).map_err(|e| e.to_string());
    }
    tauri_plugin_opener::open_path(&full, None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_known_values() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn image_types_by_extension() {
        assert_eq!(image_mime("a/b.PNG"), Some("image/png"));
        assert_eq!(image_mime("x.jpeg"), Some("image/jpeg"));
        assert_eq!(image_mime("logo.svg"), Some("image/svg+xml"));
        assert_eq!(image_mime("notes.md"), None);
        assert_eq!(image_mime("Makefile"), None);
    }

    #[test]
    fn files_that_could_run_are_not_opened_by_their_default_app() {
        for f in ["README.md", r"C:\a\b.TXT", "a.ts", "logo.png"] {
            assert!(opens_safely(f), "{f}");
        }
        for f in ["run.bat", "a.CMD", "a.ps1", "a.vbs", "a.js", "a.py", "a.exe", "a.lnk", "a.reg", "a.hta", "a.html", "a.svg", "Makefile", "notes.txt.bat"] {
            assert!(!opens_safely(f), "{f}");
        }
    }

    #[test]
    fn plain_strips_the_verbatim_prefix() {
        assert_eq!(plain(Path::new(r"\\?\C:\a\b.md")), r"C:\a\b.md");
        assert_eq!(plain(Path::new(r"C:\a")), r"C:\a");
    }

    #[test]
    fn paths_outside_the_project_are_refused() {
        let dir = std::env::temp_dir();
        let cwd = dir.join("ct-inside-test");
        std::fs::create_dir_all(&cwd).unwrap();
        std::fs::write(cwd.join("in.txt"), "x").unwrap();
        let cwd_s = cwd.to_string_lossy().to_string();
        assert!(inside(&cwd_s, "in.txt").is_ok());
        assert!(inside(&cwd_s, "../").is_err());
        assert!(inside(&cwd_s, "missing.txt").is_err());
    }

    #[test]
    fn write_file_saves_and_refuses_unsafe_writes() {
        let cwd = std::env::temp_dir().join("ct-write-test");
        std::fs::create_dir_all(&cwd).unwrap();
        let f = cwd.join("doc.md");
        std::fs::write(&f, "old\n").unwrap();
        let cwd_s = cwd.to_string_lossy().to_string();
        let w = |text: &str, expected: Option<&str>| write_file(cwd_s.clone(), "doc.md".into(), text.into(), expected.map(String::from));

        // Saves when the file still holds what the editor started from.
        assert!(w("new\n", Some("old\n")).is_ok());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "new\n");
        // Stops when the file changed since.
        assert_eq!(w("mine\n", Some("old\n")), Err(CHANGED.to_string()));
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "new\n");
        // Overwrite on purpose.
        assert!(w("mine\n", None).is_ok());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "mine\n");
        // Never outside the project, never a new file, never a folder.
        assert!(write_file(cwd_s.clone(), "../escape.md".into(), "x".into(), None).is_err());
        assert!(write_file(cwd_s.clone(), "missing.md".into(), "x".into(), None).is_err());
        assert!(write_file(cwd_s.clone(), ".".into(), "x".into(), None).is_err());
        // Not UTF-8: refused, so bytes are not lost.
        std::fs::write(&f, [0xff, 0xfe, b'a']).unwrap();
        assert!(w("x", None).is_err());
    }
}
