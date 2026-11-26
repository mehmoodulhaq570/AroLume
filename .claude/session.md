# Session notes

## Goal
A desktop terminal app for Claude Code with a UI like the VS Code extension. Light on RAM, unlike Warp or Electron apps.

## Decisions
- Personal use first, ship later. Keep auth and packaging easy to change.
- Tauri 2 (Rust) + React + TypeScript. Electron dropped for RAM.
- Rust spawns `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages` and emits each line as `claude://event`. No Node sidecar.
- The UI picks a generation number per process so late events from an old process are ignored.
- The CLI sends `system/init` only after the first message, so a session is "ready" as soon as the process spawns.
- System fonts (Segoe UI, Cascadia Mono) instead of web fonts.
- Rust build output goes to C:\Users\mehmo\.cargo-target\claude-terminal (D: is nearly full). Set in src-tauri/.cargo/config.toml.

## Done
- Design mockup: https://claude.ai/artifact/T6p3VQen59fjErD1e4wWXT, source in `design/`.
- Steps 0-2: scaffold, layout, live streaming chat. Tested in the real app: Read tool row, bold markdown, second turn in the same session.
- Memory (dev build): app 5 MB + WebView2 ~133 MB private. claude CLI ~236 MB on top.

## Left to do
- Step 3: tool cards and diffs for Edit/Write.
- Step 4: permission buttons. Right now tools that need permission are denied (print mode default). Likely `--permission-prompt-tool stdio` + control_request `can_use_tool`; verify.
- Step 5: @file mentions, model and mode pickers.
- Step 6: session list and resume (`--resume <id>` is already wired in start_session).
- Step 7: PowerShell panel (xterm.js + portable-pty).
- Subagent output (events with parent_tool_use_id) is ignored for now.
- Interrupt (Stop / Esc) is wired but not yet tested in the app.
- No tests yet.

## Testing notes
- Drive the app with CDP, never SendKeys: run with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`, then use a script against http://127.0.0.1:9222. SendKeys once typed into another window.
