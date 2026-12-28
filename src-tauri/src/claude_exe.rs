//! Finds the `claude` program. The native installer gives `claude.exe`, which Windows finds by itself.
//! An npm install gives `claude.cmd`, a small script that Windows does not find under the plain name.

use std::path::{Path, PathBuf};
use std::process::Command;

/// What to run: a program and the arguments that come before ours.
#[derive(Debug, PartialEq)]
struct Found {
    program: PathBuf,
    first: Option<PathBuf>,
}

/// Look through `dirs` (PATH, in order). `claude.exe` anywhere wins over an npm script.
fn find_in(dirs: &[PathBuf]) -> Option<Found> {
    let exe = dirs.iter().map(|d| d.join("claude.exe")).find(|p| p.is_file());
    if let Some(program) = exe {
        return Some(Found { program, first: None });
    }
    let dir = dirs.iter().find(|d| d.join("claude.cmd").is_file())?;
    // Start what the script would start. Stopping a chat ends the process we started, and with
    // the script that is only cmd.exe, not Claude.
    let package = dir.join("node_modules").join("@anthropic-ai").join("claude-code");
    let native = package.join("bin").join("claude.exe");
    if native.is_file() {
        return Some(Found { program: native, first: None });
    }
    let script = package.join("cli.js");
    if script.is_file() {
        let beside = dir.join("node.exe");
        let node = if beside.is_file() { Some(beside) } else { dirs.iter().map(|d| d.join("node.exe")).find(|p| p.is_file()) };
        if let Some(program) = node {
            return Some(Found { program, first: Some(script) });
        }
    }
    Some(Found { program: dir.join("claude.cmd"), first: None })
}

fn path_dirs() -> Vec<PathBuf> {
    let Some(path) = std::env::var_os("PATH") else { return Vec::new() };
    // A relative entry would depend on the current folder, so it is skipped.
    std::env::split_paths(&path).filter(|d| Path::new(d).is_absolute()).collect()
}

/// A command that runs the Claude CLI. PATH is read each time, so a new install is found.
pub fn command() -> Command {
    let found = if cfg!(windows) { find_in(&path_dirs()) } else { None };
    match found {
        Some(f) => {
            let mut cmd = Command::new(f.program);
            cmd.args(f.first);
            cmd
        }
        None => Command::new("claude"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(p: &Path) {
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, "x").unwrap();
    }

    #[test]
    fn finds_every_kind_of_install() {
        let root = std::env::temp_dir().join(format!("arolume-exe-{}", std::process::id()));
        let (npm, node, native) = (root.join("npm"), root.join("node"), root.join("native"));
        let dirs = [npm.clone(), node.clone(), native.clone()];
        let package = npm.join("node_modules").join("@anthropic-ai").join("claude-code");
        assert_eq!(find_in(&dirs), None);

        // Only the script is known: run it.
        touch(&npm.join("claude.cmd"));
        assert_eq!(find_in(&dirs), Some(Found { program: npm.join("claude.cmd"), first: None }));
        // The JavaScript package needs node.
        touch(&package.join("cli.js"));
        assert_eq!(find_in(&dirs).unwrap().program, npm.join("claude.cmd"));
        touch(&node.join("node.exe"));
        assert_eq!(find_in(&dirs), Some(Found { program: node.join("node.exe"), first: Some(package.join("cli.js")) }));
        // Newer packages hold a real program.
        touch(&package.join("bin").join("claude.exe"));
        assert_eq!(find_in(&dirs), Some(Found { program: package.join("bin").join("claude.exe"), first: None }));
        // The native install wins, also when it comes later on PATH.
        touch(&native.join("claude.exe"));
        assert_eq!(find_in(&dirs), Some(Found { program: native.join("claude.exe"), first: None }));
        std::fs::remove_dir_all(&root).ok();
    }
}
