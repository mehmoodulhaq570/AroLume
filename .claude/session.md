# Session notes

## Goal
A desktop terminal app for Claude Code with a UI like the VS Code extension. Light on RAM, unlike Warp or Electron apps.

## Start here next time
- State (2026-12-11): all work committed, not pushed. Committed today: session titles skip commands, /resume picker (`ResumePicker.tsx`), app commands always in the / menu (`withAppCommands` in slash.ts), /compact notice + meter + reload fix, model menu from the CLI (`models` in the initialize answer -> `toModels` in useClaude, `modelOptions` in Composer, groups/descriptions in Chip), icon zoomed ~5% (viewBox in icon.svg and icon-small.svg). Tests: 58 Vitest, 21 Rust, all pass.
- Not explained: once, after the app was rebuilt, the fv project was missing from the rail. Could not reproduce (close + reload keeps the list). Maybe WebView2 lost unsaved localStorage when the dev process was killed.
- Checked in the real app 2026-12-11: /resume picker (keys and filter), /compact (live notice, meter drops, reloaded chat), /clear, /model haiku (answers claude-haiku-5-5), duplicate-folder warning, Open in editor (VS Code, takes 5-8 s).
- Done 2026-12-11 (after the first list): context meter uses the model's real window, ECC summary runs hidden from the session list, real line numbers in chat diffs, Phase 1 checks passed, Changes panel extras (summary card, tabs, stage/unstage/undo). Tests: 65 Vitest, 23 Rust.
- Rust builds fail with os error 112 when the drive runs out; `debug/incremental` in the cargo target folder can be deleted safely.
- Native folder dialog can be driven with `pick4.ps1` (UI Automation finds the hwnds of Edit 1152 and the "Select Folder" Button, then WM_SETTEXT and BM_CLICK). Scratchpad only.
- Name: AroLume (chosen 2026-12-11; npm, crates, PyPI, GitHub, arolume.app and .dev were free; no product found on the web; no trademark search done). Left before publishing: installer and auto-update (user: later).

- RAM (measured 2026-12-11, release build, one open project): claude.exe 223 MB, MCP server from the ECC plugin (chrome-devtools, node) 222 MB, WebView2 152 MB, AroLume 16 MB; total 624 MB. With MCP off: about 400 MB. The app itself (WebView2 + AroLume) is about 170 MB private; Task Manager shows about 87 MB for "AroLume (7)" because it leaves out memory shared with Windows and Edge. MCP is now off by default (`--strict-mcp-config` in claude.rs), per-project switch in the composer (`ct.mcp:<folder>` in localStorage). Background projects already sleep after 10 min idle (`SLEEP_AFTER_MS` in ProjectView). Release and dev builds keep separate localStorage (different origin), so the release app starts with no projects.
- Release build: `npm run tauri build -- --no-bundle`, about 20 min, needs about 1.5 GB on D:. D: is nearly full (about 2 GB free); delete `D:/cargo-target/arolume/release` after measuring.

- Released 0.1.0 on 2026-12-11: tag v0.1.0, GitHub release with `AroLume_0.1.0_x64-setup.exe` (NSIS, 3 MB, unsigned) and SHA256SUMS.txt. Repo made public, MIT license. Installer built with `npm run tauri build -- --bundles nsis` (about 20 min). The installer was not test-installed. README screenshot from the demo project D:\Projects\todo-demo (session run with hooks off).
- Next release: move [Unreleased] to a new version in CHANGELOG, bump version in package.json, Cargo.toml and tauri.conf.json, build, tag, `gh release create`.

### Where things are
- Chat events: `src/claude/useClaude.ts` (`reducer`, `historyItems`, the event listener that saves thinking and reads helper files). Rust side: `claude.rs` (process, CLI args, `list_commands`), `sessions.rs` (`list_sessions`, `load_session`, `load_helper`, `save_thinking`).
- Slash commands: `list_commands` sends the `initialize` control request; its answer and `system/commands_changed` give names, descriptions and argument hints. `/` menu in `Composer.tsx` with `slash.ts`. The app handles /clear, /resume and /model (before the first message); the rest goes to the CLI. Command output arrives as an assistant message with model `<synthetic>`; saved sessions keep it as `system/local_command`. Terminal-only commands (doctor, color, focus, reload-plugins) are hidden.
- Helper agents: tool calls and messages show as steps under the Agent row (`SubSteps` in ToolRow.tsx). Live events leave out the helper's text, so when an Agent call finishes the app reads `<session>/subagents/agent-*.jsonl` (`load_helper`, matched by `toolUseId` in `.meta.json`). Reloaded chats read the same files.
- Thinking: the CLI streams and stores thinking with empty text unless `showThinkingSummaries` is on. The app passes `--settings {"showThinkingSummaries":true}` (claude.rs), so a summary streams. The app saves it to `<app data>/thinking/<session>.jsonl` (`save_thinking`); `load_session` puts it back by message id. App data: `%APPDATA%/com.arolume.app`.
- File view: `files.rs`, `FileView.tsx`, `QuickOpen.tsx`, `FindBar.tsx`. Mermaid charts (lazy-loaded), images (`read_image` returns a data: URL), relative images in markdown, Open in editor (VS Code `code -g`, else default app), Alt+Left back stack. Esc order: find box, then file, then stop turn.
- Changes panel: `git_changes` and `git_file_action` (stage = `git add`, unstage = `git reset HEAD`, discard = `git checkout HEAD`; path checked by `safe_rel`) in gitinfo.rs, `ChangesPanel.tsx`. Summary card after each finished reply: `SummaryCard.tsx` (`editsByTurn`), rendered in Chat.tsx. Left out on purpose: "Undo all" (git can't undo just one reply) and a commit box.
- Multi-project: tested with 2 projects. Sleep, Ctrl+1..3, terminals kept across sleep, wake resumes the chat. RAM about 330 MB per awake project in dev.
- Name and icon: app is "AroLume" everywhere: productName, window title, npm `arolume`, crate `arolume` / `arolume_lib`, identifier `com.arolume.app`, GitHub repo `AroLume`. Rule (user): "AroLume" for the repo, README and docs; lowercase `arolume` for the exe, build folder, package and crate. Old app data in `%APPDATA%` and `%LOCALAPPDATA%` `com.local.claudeterminal` was copied to `com.arolume.app` by hand (old folders kept as backup). The local folder is still D:\Projects\claude-terminal. localStorage keys keep the `ct.` prefix. Icon sources `design/brand/icon.svg` + `icon-small.svg`; re-make with `python design/brand/make_icons.py`; then `touch src-tauri/build.rs` so Cargo re-embeds the icon.
- Light mode: colours are variables in `:root` of styles.css, light values in `:root[data-theme="light"]`; `src/theme.ts` (localStorage `ct.theme`). Welcome screen `Welcome.tsx` + `envcheck.rs`. Splash in index.html; the window starts hidden and is shown after the splash is drawn.
- Mockups (local only): `design/brand/index.html`, `design/light/index.html`, `design/icons/index.html`, `design/redesign/index.html`, `design/changes/index.html`, `design/markdown/index.html`.
- Tests: 55 Vitest (`npm test`, files `*.test.ts` next to the code), 17 Rust (`cargo test` in src-tauri). FindBar's DOM part is not covered (needs jsdom).

### Running and testing the app
- `npm run tauri dev` with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`. The debug port was on `[::1]:9222` earlier and on `127.0.0.1:9222` on the last run: check `curl http://127.0.0.1:9222/json` and `http://[::1]:9222/json`.
- Scripts `qa.py` (click/send/chat/wait/idle/js/shot) and `drive.py` (key:/type:/js:/wait:) are in the session scratchpad, which is temporary. Test folder: a git repo "fv" in the scratchpad. Re-make them if gone.
- Every project has its own status bar and chat: pick visible elements (`offsetParent`). Chip menus react to mousedown, so use real CDP mouse events, not `.click()`.
- Editing ProjectView.tsx makes vite do a full reload, which starts a fresh Claude session (not a bug).
- The global edit hook (Fact-Forcing Gate) also runs inside Claude sessions the app starts, so a first Edit there often shows "Didn't work". Not an app bug.
- Git Bash turns a leading `/word` argument into a Windows path (`/context` -> `C:/Program Files/Git/context`). Use `MSYS_NO_PATHCONV=1` when passing slash commands to the CLI from a shell.
- Python on this machine defaults to cp1252: set `PYTHONUTF8=1` and use `encoding="utf8"`.
- Anthropic's trademark page bans implying endorsement or affiliation; it does not say whether "for Claude Code" in a description is allowed.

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
- Rust build output goes to D:\cargo-target\arolume (moved from C: on 2026-12-11, C: was full). Set in src-tauri/.cargo/config.toml. A debug build is about 3.4 GB; D: has about 5 GB free.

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
- Decide on hiding ECC summary sessions (see Start here).
- Changes panel extras (summary card, "This session" tab, undo/stage).
- Before publishing: public name, installer, auto-update, login handling.

## Open questions
- None right now.

## Testing notes
- Drive the app with CDP, never SendKeys (SendKeys once typed into another window).
