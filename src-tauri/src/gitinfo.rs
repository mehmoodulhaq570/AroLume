//! Branch name and number of changed files for the status bar. Uses the `git` command.
//! Returns None when the folder is not a repository or git is missing.

use serde::Serialize;
use std::process::Command;

#[derive(Serialize, Debug, PartialEq)]
pub struct GitInfo {
    branch: String,
    changed: usize,
}

#[tauri::command]
pub fn git_info(cwd: String) -> Option<GitInfo> {
    let mut cmd = Command::new("git");
    cmd.args(["-C", &cwd, "status", "--porcelain=v1", "-b", "--", "."]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    parse_status(&String::from_utf8_lossy(&out.stdout))
}

/// Branch and changed-file count from `git status --porcelain=v1 -b` output.
fn parse_status(text: &str) -> Option<GitInfo> {
    let mut lines = text.lines();
    let head = lines.next()?.strip_prefix("## ")?;
    // "main...origin/main [ahead 1]", "No commits yet on main", "HEAD (no branch)"
    let branch = head
        .strip_prefix("No commits yet on ")
        .unwrap_or(head)
        .split("...")
        .next()
        .unwrap_or(head)
        .split(' ')
        .next()
        .unwrap_or(head)
        .to_string();
    Some(GitInfo { branch, changed: lines.filter(|l| !l.trim().is_empty()).count() })
}

#[derive(Serialize)]
pub struct Change {
    path: String,
    /// M modified, A added, D deleted, R renamed, U untracked
    status: char,
    staged: bool,
    added: usize,
    removed: usize,
}

fn git_out(cwd: &str, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new("git");
    cmd.args(["-C", cwd, "-c", "core.quotepath=off"]).args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// `git status` names files from the top of the repository. The project may be a folder inside it
/// (`prefix`, e.g. "app/"), and every other command here takes paths from the project folder.
fn from_project(path: &str, prefix: &str) -> String {
    match path.strip_prefix(prefix) {
        Some("") => ".".into(), // the project folder itself is untracked
        Some(rest) => rest.into(),
        None => path.into(),
    }
}

/// Files in the project folder that differ from HEAD, like the VS Code Source Control list.
#[tauri::command]
pub fn git_changes(cwd: String) -> Option<Vec<Change>> {
    let status = git_out(&cwd, &["status", "--porcelain=v1", "--", "."])?;
    let prefix = git_out(&cwd, &["rev-parse", "--show-prefix"])?;
    let prefix = prefix.trim_end_matches(['\r', '\n']);
    let mut counts = std::collections::HashMap::new();
    if let Some(num) = git_out(&cwd, &["diff", "HEAD", "--numstat", "--relative"]) {
        for l in num.lines() {
            let mut p = l.splitn(3, '\t');
            let (a, r, f) = (p.next(), p.next(), p.next());
            if let (Some(a), Some(r), Some(f)) = (a, r, f) {
                let f = f.rsplit(" => ").next().unwrap_or(f).trim_matches(|c| c == '{' || c == '}');
                counts.insert(f.to_string(), (a.parse().unwrap_or(0), r.parse().unwrap_or(0)));
            }
        }
    }
    let mut list = Vec::new();
    for l in status.lines() {
        let b: Vec<char> = l.chars().collect();
        if b.len() < 4 {
            continue;
        }
        let path = l[3..].rsplit(" -> ").next().unwrap_or(&l[3..]);
        let path = from_project(path, prefix);
        let (a, r) = counts.get(&path).copied().unwrap_or((0, 0));
        let (x, y) = (b[0], b[1]);
        if x == '?' {
            list.push(Change { path, status: 'U', staged: false, added: a, removed: r });
            continue;
        }
        if x != ' ' {
            list.push(Change { path: path.clone(), status: x, staged: true, added: a, removed: r });
        }
        if y != ' ' {
            list.push(Change { path, status: y, staged: false, added: a, removed: r });
        }
    }
    Some(list)
}

/// A path from `git status`: relative, and never leaving the project folder.
/// Deleted files no longer exist, so this checks the text instead of the disk.
fn safe_rel(path: &str) -> bool {
    use std::path::{Component, Path};
    !path.is_empty()
        && !path.starts_with('-')
        && Path::new(path).components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
}

/// Stage, unstage or discard one file from the Changes panel.
/// "discard" puts the file back as it is in HEAD; the panel asks the user first.
#[tauri::command]
pub fn git_file_action(cwd: String, path: String, action: String) -> Result<(), String> {
    if !safe_rel(&path) {
        return Err("File is outside the project folder".into());
    }
    let args: &[&str] = match action.as_str() {
        "stage" => &["add", "--"],
        "unstage" => &["reset", "-q", "HEAD", "--"],
        "discard" => &["checkout", "HEAD", "--"],
        _ => return Err(format!("Unknown action {action}")),
    };
    let mut cmd = Command::new("git");
    cmd.args(["-C", &cwd]).args(args).arg(&path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_paths() {
        assert!(safe_rel("src/a.ts"));
        assert!(safe_rel("README.md"));
        assert!(!safe_rel("../outside.txt"));
        assert!(!safe_rel("src/../../x"));
        assert!(!safe_rel("C:/Windows/x"));
        assert!(!safe_rel("/etc/passwd"));
        assert!(!safe_rel("--force"));
        assert!(!safe_rel(""));
    }

    /// Undo in a project that is a subfolder of the repository must not touch a same-named file.
    #[test]
    fn changes_in_a_subfolder_use_project_paths() {
        let root = std::env::temp_dir().join(format!("arolume-git-{}", std::process::id()));
        let app = root.join("app");
        std::fs::create_dir_all(&app).unwrap();
        let git = |args: &[&str]| assert!(git_out(&root.to_string_lossy(), args).is_some(), "git {args:?}");
        git(&["init", "-q"]);
        for f in [root.join("README.md"), root.join("top.txt"), app.join("README.md"), app.join("a.txt")] {
            std::fs::write(f, "old\n").unwrap();
        }
        git(&["add", "-A"]);
        git(&["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "x"]);
        for f in [root.join("README.md"), root.join("top.txt"), app.join("README.md"), app.join("a.txt")] {
            std::fs::write(f, "new\nmore\n").unwrap();
        }
        let cwd = app.to_string_lossy().to_string();
        let list = git_changes(cwd.clone()).unwrap();
        let paths: Vec<_> = list.iter().map(|c| (c.path.as_str(), c.added, c.removed)).collect();
        assert_eq!(paths, [("README.md", 2, 1), ("a.txt", 2, 1)]);
        assert_eq!(git_info(cwd.clone()).unwrap().changed, 2);

        git_file_action(cwd, "a.txt".into(), "discard".into()).unwrap();
        let read = |p: std::path::PathBuf| std::fs::read_to_string(p).unwrap().replace("\r\n", "\n");
        assert_eq!(read(app.join("a.txt")), "old\n");
        assert_eq!(read(app.join("README.md")), "new\nmore\n");
        assert_eq!(read(root.join("README.md")), "new\nmore\n");
        // From the top of the repository nothing changes.
        let all = git_changes(root.to_string_lossy().into()).unwrap();
        assert!(all.iter().any(|c| c.path == "app/README.md") && all.iter().any(|c| c.path == "top.txt"));
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn paths_are_taken_from_the_project_folder() {
        assert_eq!(from_project("src/a.ts", ""), "src/a.ts");
        assert_eq!(from_project("app/src/a.ts", "app/"), "src/a.ts");
        assert_eq!(from_project("app/", "app/"), ".");
    }

    fn info(branch: &str, changed: usize) -> Option<GitInfo> {
        Some(GitInfo { branch: branch.into(), changed })
    }

    #[test]
    fn branch_with_upstream_and_changes() {
        assert_eq!(parse_status("## main...origin/main [ahead 1]\n M a.rs\n?? b.rs\n"), info("main", 2));
    }

    #[test]
    fn new_repo_without_commits() {
        assert_eq!(parse_status("## No commits yet on master\n"), info("master", 0));
    }

    #[test]
    fn detached_head() {
        assert_eq!(parse_status("## HEAD (no branch)\n"), info("HEAD", 0));
    }

    #[test]
    fn not_git_output() {
        assert_eq!(parse_status(""), None);
        assert_eq!(parse_status("fatal: not a git repository"), None);
    }
}
