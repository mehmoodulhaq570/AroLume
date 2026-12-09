//! Branch name and number of changed files for the status bar. Uses the `git` command.
//! Returns None when the folder is not a repository or git is missing.

use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
pub struct GitInfo {
    branch: String,
    changed: usize,
}

#[tauri::command]
pub fn git_info(cwd: String) -> Option<GitInfo> {
    let mut cmd = Command::new("git");
    cmd.args(["-C", &cwd, "status", "--porcelain=v1", "-b"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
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

/// Files that differ from HEAD, like the VS Code Source Control list.
#[tauri::command]
pub fn git_changes(cwd: String) -> Option<Vec<Change>> {
    let status = git_out(&cwd, &["status", "--porcelain=v1"])?;
    let mut counts = std::collections::HashMap::new();
    if let Some(num) = git_out(&cwd, &["diff", "HEAD", "--numstat"]) {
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
        let path = l[3..].rsplit(" -> ").next().unwrap_or(&l[3..]).to_string();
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
