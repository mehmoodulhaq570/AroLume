# Session notes

## Goal
A desktop terminal app for Claude Code with a UI like the VS Code extension. Light on RAM, unlike Warp or Electron apps.

## Start here next time
- State (2026-12-10): file view and Ctrl+F find are committed (last b6b0371) and were checked in the running app (Ctrl+P, Source/Diff, Ask Claude, Esc order, Changes panel click, waiting bar, Reload bar, find in all three modes). Not pushed.
- File view: `files.rs`, `FileView.tsx`, `QuickOpen.tsx`, `FindBar.tsx` (CSS Custom Highlight API, no DOM changes; matches may cross inline tags but not blocks). Esc order: find box, then file, then stop turn. Mockup: `design/markdown/index.html` (v2).
- File view extras done (2026-12-10): Mermaid charts (lazy-loaded), Open in editor (VS Code `code -g`, else default app), Alt+Left back stack, image files (`read_image` returns a data: URL), relative images in markdown.
- Test folder for the file view: a git repo with README.md in the session scratchpad, added as project "fv" via localStorage. The scratchpad is temporary; make a new one if it is gone.
- The global edit hook (Fact-Forcing Gate) also runs inside Claude sessions the app starts, so a first Edit there often shows "Didn't work". Not an app bug.
- Changes panel built (`git_changes`, `ChangesPanel.tsx`, title bar button). Left: summary card in chat, "This session" tab, undo/stage buttons. Mockup: `design/changes/index.html`.
- Multi-project (Phase 2) is committed and was tested with 2 projects. Checked 2026-12-10: sleep (timer set to 20 s for the test), Ctrl+1..3, terminal kept across sleep, wake resumes the chat, RAM about 330 MB per awake project in dev. Not checked: duplicate-folder warning (needs the native picker; test by hand). Waking resumes the saved session, so thinking blocks and subagent output of the old chat are lost.
- Not checked in Phase 1: permission card button row, model chip menu, starter click. Gaps: Edit diffs in chat have no line numbers; context window is assumed 200k.
- Tests: Vitest, `npm test` (29 tests: historyItems, toHunks/diffCounts/relPath, lastPlanFile, parseDiff/resolveLink/isMarkdown). Test files sit next to the code (`*.test.ts`). Not covered yet: FindBar (needs a DOM, e.g. jsdom), the event reducer `applyEvent`, Rust code.
- Name and icon (2026-12-10): app is "Ember" (user picked from design/brand section 0). Only user-visible names changed (window title, productName, index.html, README, one error text). npm/crate name, folder and identifier `com.local.claudeterminal` stay: changing the identifier would reset saved projects. Icon 33 Glow window with a purple spark instead of the orange asterisk. Sources `design/brand/icon.svg` + `icon-small.svg`; re-make all icon files with `python design/brand/make_icons.py`. Rail logo and welcome logo: `src/components/AppIcon.tsx` (`full` = with window dots).
- Cargo does not notice icon changes: `touch src-tauri/build.rs` to re-embed the icon in the exe.
- Light mode (2026-12-10): all colours are variables in `:root` of styles.css; light values in `:root[data-theme="light"]`. `src/theme.ts` keeps the choice (localStorage `ct.theme`, default system) and sets the title bar (capability `core:window:allow-set-theme`). Switch: `ThemeSwitch.tsx` in the status bar and on the welcome screen. xterm has DARK/LIGHT themes and recolours live.
- Welcome screen: `Welcome.tsx` (shown when no project is open). Rust `envcheck.rs`: `env_check` runs `claude --version`, `claude auth status --json`, `git --version`; `claude_login` opens a console with `claude auth login`. Recent list: localStorage `recentFolders`, written when a project is closed.
- Splash: static `#splash` in index.html (inline theme script picks colours before paint); main.tsx fades it out after the first frame and fills in the version.
- No dark flash at start: the window starts hidden (`visible: false`); an inline script at the end of index.html's splash calls `plugin:window|show`, main.tsx calls show() as backup, and Rust `setup` shows it after 3 s as a last resort. Tested: with the fallback at 15 s the window still showed at 3.6 s in dev, so the page call works. Dev start is ~3.5 s of nothing visible (Vite serves many files); a built app loads from disk and is faster.
- Testing tip: every project has its own status bar, so pick visible elements in CDP (`offsetParent`).
- Before publishing (checked 2026-12-10): Anthropic's trademark page bans implying endorsement or affiliation and changing their marks; it does not say whether "for Claude Code" in a description is allowed. Name "Ember" clashes: "Ember Code" (PyPI ignite-ember) is an AI coding terminal tool, and Ember.js is a big JS framework. User to decide on the name.
- Next: Phase 3 rest (installer, auto-update; Phase 3 checks list in the plan below).
- Running the app: `npm run tauri dev` with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`. Brave holds 127.0.0.1:9222, so the app is only on `http://[::1]:9222`. Driver script `drive.py` (steps key:/type:/js:/wait:, then a screenshot) is in the session scratchpad; copy it forward if the scratchpad is cleared. Editing ProjectView.tsx makes vite do a full reload, which restarts the Claude session.
- Python on this machine defaults to cp1252: set `PYTHONUTF8=1` and use `encoding="utf8"` when editing source files with Python.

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
- Multi-project layout: `claude.rs` keeps a map project id -> process; every command takes `project` and every `claude://event` / `claude://exit` carries it. `useClaude(projectId)` filters on it. `ProjectView.tsx` is one project (stays mounted, `hidden` when not shown, so chat and terminals survive switching). `App.tsx` is only the rail, banners, Ctrl+1..9 and the project list (localStorage `projects`, `activeProject`; old `lastFolder` is migrated). Types in `src/projects.ts`.
- Sleep rule: a project that is not shown starts asleep (no process) and wakes by resuming its saved session when first shown; a shown-never project or one idle in the background for 10 min (`SLEEP_AFTER_MS` in ProjectView) is stopped with `sleep()`. Closing a project calls `stop_session` from App, not from an unmount cleanup, because StrictMode runs cleanups in dev and would kill a fresh process.
- Status bar memory comes from `memory_mb` (sysinfo, working set of the app and all its child processes). It counts shared pages, so it reads higher than Task Manager's private figures (849 MB with one Claude process in dev). Treat it as a rough number.
- Tauri command args are camelCase in JS (`sessionGen`, `requestId`); `gen` is a reserved word in Rust 2024, so use another variable name.
- Several Claude sessions may edit this repo at once (the Changes panel and file view were built in another session). Check `git status` before committing and do not commit files you did not write without telling the user.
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
- Helper agents: tool calls and messages show as steps under the Agent row. Live events leave out the helper's text, so when an Agent call finishes the app reads `<session>/subagents/agent-*.jsonl` (`load_helper`, matched by `toolUseId` in `.meta.json`). Reloaded chats read the same files.
- Thinking: the CLI stores thinking with empty text and streams it empty unless `showThinkingSummaries` is on. The app passes `--settings {"showThinkingSummaries":true}` (claude.rs), so a summary streams (checked 2026-12-10). When text does stream, the app saves it to `<app data>/thinking/<session>.jsonl` (`save_thinking`) and `load_session` puts it back by message id.
- Slash commands (2026-12-10): `list_commands` sends the `initialize` control request; its answer and `system/commands_changed` give names, descriptions and argument hints. `/` menu in the Composer (`slash.ts`). App handles /clear, /resume and /model before the first message; the rest goes to the CLI. Command output comes as an assistant message with model `<synthetic>`; saved sessions keep it as `system/local_command`.
- Stop / Esc tested in the app (stops in about 0.3 s, shows "Stopped."). Plan mode, multi-select and the Keep planning note were also tested in the app.
- Tests: 55 Vitest (`npm test`), 17 Rust (`cargo test` in src-tauri).
- No automated tests yet.
- Later, for shipping: installer, auto-update, login handling.

## Open questions
- None right now.

## Testing notes
- Drive the app with CDP, never SendKeys: run with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`, then use a script against http://127.0.0.1:9222. SendKeys once typed into another window.
