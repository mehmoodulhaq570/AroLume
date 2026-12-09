# Session notes

## Goal
A desktop terminal app for Claude Code with a UI like the VS Code extension. Light on RAM, unlike Warp or Electron apps.

## Start here next time
- Changes panel (board 1 of `design/changes/index.html`) is built: `git_changes` in gitinfo.rs, `ChangesPanel.tsx`, title bar button. tsc and cargo check pass; not yet checked in the running app. Left: diff view on click (board 3), summary card in chat (board 2), "This session" tab, undo/stage buttons.
- Next task: Phase 2 (multi-project), after committing. Phase 1 steps 1-9 are built (uncommitted; last commit b5e5db2; pushed up to 89306eb). Checked in the real app: title bar, empty state, chips, sidebar groups, tool rows and groups, diff card, Claude label, terminal tabs, status bar. NOT checked: permission card button row, model chip menu, starter click, git branch in status bar (scratchpad is not a repo).
- Phase 1 gaps vs the mockup: Edit diffs have no line numbers (only Write does; Edit does not know its place in the file). Status bar has no memory figure yet. Context window is assumed 200k.
- A stray vite (pid 19136) may still hold port 1420; `tauri dev` fails until it is stopped. The debug exe can be run directly against it.
- CDP screenshots: Brave holds 127.0.0.1:9222, so the app's WebView2 is only on `http://[::1]:9222`.
- Run: `npm run tauri dev` (first Rust build ~7 min, then ~1 min).
- Repo: https://github.com/mehmoodulhaq570/claude-terminal (private). Only the first commit is pushed. Step 4 and the terminal are committed locally (1a357df), not pushed. Step 3 is uncommitted.

## Action plan (from the redesign mockup, agreed to start 2026-12-09)
Order: visual pass first, then multi-project, because multi-project reshapes `App.tsx` and the Rust state. Mockup: `design/redesign/index.html` (6 boards; terminal and multi-project boards are proposed only).

Phase 1: visual pass (CSS and components, no logic). One screenshot check in the real app per step, `tsc` stays clean.
1. Title bar: folder name, shortened path with hover tooltip, Terminal button with `Ctrl+`` hint and active state.
2. Empty state: icon, folder name, 3 starter prompts, tips row.
3. Message box: custom model and mode chips (not native selects), context meter, bigger send button.
4. Tool rows: paths relative to the project, consecutive reads/searches grouped on one line, failures shown calmly.
5. Diffs: file header with +N −M, line numbers, "Show N more lines".
6. Permission card: three buttons in one row, "tell Claude why" input beside them.
7. Sidebar: Today and Earlier groups, hover and active states.
8. Reply label: small "Claude" label above each reply.
9. Terminal panel: tabs, resize handle, status bar (branch, memory, tokens, model).

Phase 2: multi-project (largest and riskiest part).
1. Rust: replace the single Claude process with a map keyed by project id; every event (`claude://event`, `pty://*`) carries that id.
2. React: one session state per project, kept when switching.
3. Project rail: icons, Ctrl+1 to 9, add-folder button.
4. Status dots: working, needs you, asleep. Amber badge counts pending permissions.
5. Attention banner with a Switch action when another project waits on the user.
6. Sleep idle projects: stop the CLI after N idle minutes, resume on first click (resume already works).
7. Terminals per project, each in its own folder, kept running when switching away.
8. Warning (not a block) when a second session starts in the same folder.
9. Status bar with real numbers (working, asleep, memory).
Test: 2 test folders at once, trigger a permission in the background one, switch and answer; sleep and wake keeps history; re-measure RAM with 3 projects (a CLI is ~236 MB each).

Phase 3: finish. Automated tests (`historyItems`, `toHunks`, plan-file fallback); check live mode change blocks edits in plan mode, multi-select answers, "Keep planning" note, Esc/interrupt; subagent output; CHANGELOG [Unreleased]; then installer, auto-update, login handling.

## Decisions
- Multi-project: one Claude process per project; idle ones sleep to save RAM. Mockups stay local, not online.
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
- Plan and question cards: `PlanCard.tsx` (ExitPlanMode) and `QuestionCard.tsx` (AskUserQuestion). ExitPlanMode input is empty in this CLI; the plan is the content of the Write just before it to a `plans/*.md` file, so Chat passes that as fallbackPlan. Approve sends updatedPermissions setMode (default or acceptEdits) and the picker follows. Question answers go in updatedInput.answers keyed by question text. Tested in the real app. Also fixed: genRef starts at Date.now() (reload showed a false "Claude stopped").
- UI redesign mockup (local only): `design/redesign/index.html` shows today vs proposed side by side; the screens are `Main`, `Proposed-Empty`, `Current-Chat`, `Proposed-Chat`, `Proposed-Terminal`, `Proposed-Multi` (.dc.html). Waiting for user go-ahead on the plan (title bar, empty state, message box chips, grouped tool rows, diff cards, permission row, sidebar groups). A private online copy with 2 of the 4 boards exists: https://claude.ai/artifact/W3rMMt3663kHXbMgHspS6h (user asked to keep mockups local, not online).
- Memory (dev build): app 5 MB + WebView2 ~133 MB private. claude CLI ~236 MB on top. One pwsh tab ~37 MB.

## Left to do
- Subagent output (events with parent_tool_use_id) is ignored for now.
- Stop / Esc (interrupt) is wired but not tested in the app.
- No automated tests yet.
- Later, for shipping: installer, auto-update, login handling.

## Open questions
- None right now.

## Testing notes
- Drive the app with CDP, never SendKeys: run with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`, then use a script against http://127.0.0.1:9222. SendKeys once typed into another window.
