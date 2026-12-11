# AroLume

A light desktop app for Claude Code on Windows. AroLume is an independent project, not made by Anthropic. It shows Claude's work as a chat with tool calls, like the VS Code extension, and has a real terminal panel. It uses Tauri instead of Electron to keep memory use low.

It runs your installed `claude` CLI in stream-json mode and draws its events. Your normal Claude Code login, settings, skills and hooks apply.

## Features

- Chat with Claude Code in a project folder. Replies stream in with markdown.
- Tool calls shown as rows. Click one to see its output.
- Permission prompts: allow once, always allow, or deny with a note to Claude. Keys 1, 2, 3.
- Terminal panel with PowerShell, Git Bash and Command Prompt tabs. Ctrl+` shows or hides it.
- Stop the current turn with the Stop button or Esc.

## Needs

- Windows 10 or 11 (uses the built-in WebView2)
- Node.js 20+
- Rust (stable, MSVC)
- Claude Code installed and logged in (`claude` on PATH)

## Run

```
npm install
npm run tauri dev
```

Open a folder from the title bar. To start in a folder directly:

```
npm run tauri dev -- -- D:\path\to\project
```

## RAM use

Measured on the release build with one project open (private memory, 2026-12-11):

| Part | RAM |
|---|---|
| AroLume (Rust) | 16 MB |
| Window (WebView2) | 152 MB |
| Claude Code CLI | 223 MB |
| MCP servers, when turned on | about 220 MB (depends on your servers) |

The app itself is about 170 MB. Task Manager shows less (about 90 MB) because it leaves out memory shared with Windows and Edge. MCP servers are off by default; turn them on per project with the MCP chip under the message box. Projects you are not looking at go to sleep after 10 minutes and free their RAM.

## Build output

`src-tauri/.cargo/config.toml` puts Rust build output in `D:\cargo-target\arolume`, outside the repo. Remove that file to build in `src-tauri/target` again.

## Layout

- `src-tauri/src/claude.rs`: starts `claude`, sends messages and permission answers, emits each output line as an event.
- `src-tauri/src/pty.rs`: runs shells in a pseudo-terminal for the terminal panel.
- `src/claude/useClaude.ts`: turns Claude's events into chat items and permission requests.
- `src/components/`: chat, tool rows, markdown, message box, permission card, terminal panel.
- `design/`: the design mockup the UI follows.
