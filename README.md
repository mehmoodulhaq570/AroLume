# Claude Terminal

A light desktop app for Claude Code on Windows. It shows Claude's work as a chat with tool calls, like the VS Code extension, without the weight of Electron.

It runs your installed `claude` CLI in stream-json mode and draws its events. Your normal Claude Code login, settings, skills and hooks apply.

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

## Build output

`src-tauri/.cargo/config.toml` puts Rust build output in `C:\Users\mehmo\.cargo-target\claude-terminal` because drive D: is nearly full. Remove that file to build in `src-tauri/target` again.

## Layout

- `src-tauri/src/claude.rs`: starts `claude`, writes messages to it, emits each output line as an event.
- `src/claude/useClaude.ts`: turns those events into chat items.
- `src/components/`: chat, tool rows, markdown, message box.
- `design/`: the design mockup the UI follows.
