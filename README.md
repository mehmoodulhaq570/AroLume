<div align="center">

<img src="src-tauri/icons/128x128.png" alt="AroLume icon" width="96" height="96">

# AroLume

**A light desktop app for Claude Code on Windows.**

[![Platform](https://img.shields.io/badge/platform-Windows%2010%2B-0078D6?logo=windows&logoColor=white)](#get-started)
[![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/backend-Rust-DEA584?logo=rust&logoColor=white)](src-tauri/Cargo.toml)
[![React](https://img.shields.io/badge/UI-React%20%2B%20TypeScript-3178C6?logo=typescript&logoColor=white)](package.json)
[![Microsoft Store](https://img.shields.io/badge/Microsoft%20Store-Get%20AroLume-0078D6)](https://apps.microsoft.com/detail/9MXSBRLXTWSF)
[![Release](https://img.shields.io/github/v/release/mehmoodulhaq570/AroLume?color=blue)](https://github.com/mehmoodulhaq570/AroLume/releases/latest)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

<br>

<img src="docs/screenshot.png" alt="AroLume showing a Claude Code chat: an edit with line numbers, a test run, a card listing the 4 files the reply changed, and the Changes panel on the right" width="820">

</div>

---

AroLume shows Claude Code as a chat, like the VS Code extension, in its own small window. It runs the `claude` program you already have, so your sign-in, settings, skills, plugins and hooks all apply. Each project gets its own chat, terminals and list of changed files, and you can keep several projects open at once.

It is built with Tauri and Rust instead of Electron, so the app itself uses about 170 MB of RAM ([details](#ram-use)).

AroLume is an independent project. It is not made by or affiliated with Anthropic.

## Features

- **Chat with Claude Code**: replies stream in with Markdown, code and Mermaid charts. Each tool Claude uses is a row you can open; file reads and searches in a row fold into one line. Claude's thinking shows as a short folded summary.
- **Edits you can read**: every Edit and Write shows a red/green diff with the file's real line numbers. When a reply changed files, a card at the end lists them with added and removed lines.
- **Permission prompts**: allow once, always allow, or deny with a note to Claude, with keys 1, 2 and 3. Plan mode shows the plan to approve or keep refining. Questions from Claude show as cards with options.
- **Several projects at once**: a rail on the left holds your open folders, each with its own Claude session. Switch with a click or Ctrl+1 to 9. A dot shows whether a project is working, ready or asleep, and a badge counts questions waiting in projects you are not looking at.
- **Changes panel**: see every file that differs from git, or only the ones Claude changed in this chat. Hover a file to stage it, unstage it, or undo its changes (undo asks first).
- **File view**: open any project file in place of the chat, with Rendered, Source and Diff views, find with Ctrl+F, images, and "Open in editor". Select text and press "Ask Claude" to send it with your next message.
- **Terminal panel**: PowerShell, Git Bash and Command Prompt in tabs, with Ctrl+\` to show or hide it.
- **Slash commands**: type `/` for every command Claude Code offers in the folder, including skills and plugins. `/resume` picks a past session, `/model` picks a model, `/clear` starts fresh, `/compact` shows how much the context shrank.
- **Model menu and context meter**: pick from the models your account offers. A meter under the message box shows how full the context window is.
- **Past sessions**: every chat in the folder is listed by its first message. Opening one brings back its messages, tools, helper-agent steps and thinking.
- **Light on RAM**: projects you are not looking at go to sleep after 10 idle minutes and wake when you open them. MCP servers are off by default and can be turned on per project.
- **Light and dark themes**, or follow Windows.

## Get started

You need:

- Windows 10 or 11 (WebView2 comes with Windows)
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) installed and signed in, so `claude` runs in a terminal

Then:

1. Install AroLume from the [**Microsoft Store**](https://apps.microsoft.com/detail/9MXSBRLXTWSF). Or download **`AroLume_x.y.z_x64-setup.exe`** from the [latest release](https://github.com/mehmoodulhaq570/AroLume/releases/latest) and run it.
2. Open AroLume. The welcome screen checks that Claude Code and git are found and that you are signed in.
3. Click **Open folder** and pick a project.

The Store updates its version for you. The downloaded version checks GitHub for updates itself. Its installer isn't code-signed yet, so Windows may show **"Windows protected your PC"** the first time. Click **More info**, then **Run anyway**.

**Build it yourself** (needs [Node.js](https://nodejs.org) 20+ and [Rust](https://rustup.rs)):

```powershell
git clone https://github.com/mehmoodulhaq570/AroLume.git
cd AroLume
npm install
npm run tauri dev
```

To start in a folder directly: `npm run tauri dev -- -- D:\path\to\project`. To build the installer: `npm run tauri build`.

`src-tauri/.cargo/config.toml` puts Rust build output in `D:\cargo-target\arolume`, outside the repo. Remove that file to build in `src-tauri/target` instead.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Enter` / `Shift+Enter` | Send / new line |
| `Esc` | Stop Claude's turn; in a file, go back to the chat |
| `1` `2` `3` | Answer a permission prompt |
| `/` | Slash commands |
| `@` | Add a file to the message |
| `Ctrl+P` | Find a file in the project |
| `Ctrl+F` | Find in the open file |
| `` Ctrl+` `` | Show or hide the terminal |
| `Ctrl+1` to `Ctrl+9` | Switch project |
| `Alt+Up` / `Alt+Down` | Move the selected project in the left bar (or drag it) |
| `Alt+Left` | Back to the previous file, then the chat |

## RAM use

Measured on the release build with one project open (private memory):

| Part | RAM |
| --- | --- |
| AroLume (Rust) | 16 MB |
| Window (WebView2) | 152 MB |
| Claude Code CLI | 223 MB |
| MCP servers, when turned on | about 220 MB (depends on your servers) |

The app itself is about 170 MB. Task Manager shows less (about 90 MB) because it leaves out memory shared with Windows and Edge. Claude Code's own process is the same with or without AroLume.

## How it works

AroLume starts `claude -p` in stream-json mode for each project and draws the events it prints. Permission prompts come back over the same pipe and your answers go to Claude's input.

- `src-tauri/src/claude.rs`: starts Claude, sends messages and permission answers, passes each output line to the window.
- `src-tauri/src/sessions.rs`: lists and loads past sessions from Claude Code's own files.
- `src-tauri/src/gitinfo.rs`, `files.rs`: git status, diffs and stage/unstage/undo, and the file view.
- `src-tauri/src/pty.rs`: shells for the terminal panel.
- `src/claude/useClaude.ts`: turns Claude's events into chat items.
- `src/components/`: chat, tool rows, diffs, message box, cards, panels.

Tests: `npm test` (Vitest) and `cargo test` in `src-tauri`.

## Privacy

AroLume collects no usage data. On its own it only asks GitHub whether a newer release exists, at start and every 6 hours; that request carries no personal data. The Microsoft Store version skips this check, because the Store handles updates. Your messages and the files Claude reads go to Anthropic through your installed Claude Code, with your own account, as they would in a terminal.

AroLume keeps its settings and open projects in `%LOCALAPPDATA%\com.arolume.app`, and summaries of Claude's thinking in `%APPDATA%\com.arolume.app`. Chats are Claude Code's own session files. Undo in the Changes panel runs `git checkout` on that one file, after asking.

## Documentation

- [Changelog](CHANGELOG.md): what changed in each release

## License

[MIT](LICENSE)
