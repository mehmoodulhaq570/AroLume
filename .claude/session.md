# Session notes

## Goal
A desktop terminal app for Claude Code with a UI like the VS Code extension. Light on RAM, unlike Warp or Electron apps.

## Start here next time
- Next task: pick from Left to do (AskUserQuestion/ExitPlanMode UI, subagent output, Esc test, automated tests). Step 5 committed (7896333). Step 6 is tested but not committed.
- Run: `npm run tauri dev` (first Rust build ~7 min, then ~1 min).
- Repo: https://github.com/mehmoodulhaq570/claude-terminal (private). Only the first commit is pushed. Step 4 and the terminal are committed locally (1a357df), not pushed. Step 3 is uncommitted.

## Decisions
- Personal use first, ship later. Keep auth and packaging easy to change.
- Tauri 2 (Rust) + React + TypeScript. Electron dropped for RAM.
- Rust spawns `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio` and emits each stdout line as `claude://event`. No Node sidecar.
- The UI picks a generation number per Claude process so late events from an old process are ignored.
- The CLI sends `system/init` only after the first message, so a session is "ready" as soon as the process spawns.
- Build order changed by the user: terminal (step 7) was done before diffs (step 3).
- System fonts (Segoe UI, Cascadia Mono) instead of web fonts.
- Rust build output goes to C:\Users\mehmo\.cargo-target\claude-terminal (D: is nearly full). Set in src-tauri/.cargo/config.toml.

## Done
- Design mockup: https://claude.ai/artifact/T6p3VQen59fjErD1e4wWXT, source in `design/`.
- Steps 0-2: scaffold, layout, live streaming chat. Tested in the real app.
- Step 4: permission cards.
  - CLI sends `control_request` {subtype: can_use_tool, tool_name, input, permission_suggestions, tool_use_id}.
  - We answer `control_response` {subtype: success, request_id, response: {behavior: allow, updatedInput, updatedPermissions?} | {behavior: deny, message}}.
  - Other control_request subtypes get an error reply so the CLI never hangs.
  - Tested: allow once, deny with a note, always allow (rule saved to .claude/settings.local.json).
- Step 7: terminal panel.
  - `src-tauri/src/pty.rs` uses portable-pty (ConPTY); events `pty://data` / `pty://exit`.
  - Exit is detected with child.wait(), because the ConPTY output pipe stays open after the shell quits.
  - The UI picks a fresh pty id per xterm mount (StrictMode safe). Each tab keeps the folder it opened in.
  - Tested: pwsh 7.7, Git Bash with colors and Unicode, Ctrl+` toggle while typing, exit marks the tab ended, no leaked processes.
- Step 3: `DiffView.tsx` (shared by ToolRow and PermissionCard). Edit/MultiEdit/Write rows open with a diff and +N −M. Typecheck passes. Tested in the real app: chat row shows +1 −1 diff, permission card shows the same diff.
- Step 5: model select (restarts session with --model, only before first message), mode select (set_permission_mode control request, no restart; also passed as --permission-mode on restart), @ menu (Rust list_files, skips .git/node_modules/target etc, 5000 files max). Tested in the real app: @ menu picks a file, Haiku pick answers as claude-haiku-5-5, mode change gives no error. NOT checked: that a live mode change actually changes behaviour (plan mode blocking edits).
- Step 6: `src-tauri/src/sessions.rs` (list_sessions, load_session; reads CLAUDE_CONFIG_DIR or ~/.claude, folder key = path with non-alphanumerics as `-`). `historyItems()` in useClaude.ts turns stored lines into chat items. Sidebar lists past sessions (30 max, refreshed when status becomes ready/exited). Tested in the real app: list, resume with tool rows and diff, Claude remembers the old conversation. History has no thinking blocks and no subagent output.
- Memory (dev build): app 5 MB + WebView2 ~133 MB private. claude CLI ~236 MB on top. One pwsh tab ~37 MB.

## Left to do
- AskUserQuestion and ExitPlanMode arrive as can_use_tool and show the generic card. They need their own UI (answers go in updatedInput).
- Subagent output (events with parent_tool_use_id) is ignored for now.
- Stop / Esc (interrupt) is wired but not tested in the app.
- No automated tests yet.
- Later, for shipping: installer, auto-update, login handling.

## Open questions
- None right now.

## Testing notes
- Drive the app with CDP, never SendKeys: run with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`, then use a script against http://127.0.0.1:9222. SendKeys once typed into another window.
