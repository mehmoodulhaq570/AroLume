# Session notes

## Goal
AroLume: a light Windows desktop app for Claude Code with a UI like the VS Code extension. Light on RAM, unlike Electron apps.

## Start here next time
- **PR #7** (branch `claude/adoring-albattani-zqq7uj`, opened 2026-12-28, not merged when this was written): the four worst findings of a code review. All tests pass on Windows CI. Next: try it in the real app (below), merge, then take the "Code review" list under Left to do. Not released; notes are under [Unreleased] in CHANGELOG.
- Check live before merging PR #7: the trust question shows once per already open project; Undo in the Changes panel, in a project that is a subfolder of a repo, changes only the picked file.
- Published release: **0.6.0** (2026-12-27). Tests on PR #7: 119 Vitest, 42 Rust.
- 0.6.0 published 2026-12-27. Store: submission 1 (MSIX 1.6.0.0) sent for certification 2026-12-27. Next: wait for the result (1-3 business days), fix anything it reports. Store images in Downloads\AroLume-0.6.0-msix; privacy policy is PRIVACY.md.
- Store package: `scripts/make_msix.py` + `.github/workflows/store.yml`, MSIX is the `msix` run artifact (unsigned, version 1.6.0.0, updater off). First run not verified yet. Then: upload in Partner Center, `PRIVACY.md`, Store text, screenshots. Store ID `9MXSBRLXTWSF`. Untested in MSIX: notifications, AppData redirection for the `claude` child process.
- Builds happen on GitHub, not on this PC (global rule).
- Claude setup (2026-12-27): skills `drive-app` (live checks, `qa.py`, `ram.ps1`) and `/store-submit` (Store updates, text in `listing.md`); hooks in `.claude/hooks` (tsc after TS edits, ~10 s; block edits to latest.json, lock files, src-tauri/gen); agent `ipc-checker`; context7 MCP (local scope).
- Release with `/release <version>` (`.claude/skills/release/SKILL.md`). GitHub builds it (`release.yml`, needs the two `TAURI_SIGNING_*` repo secrets).
- Signing key: `~/.tauri/arolume.key` (+ `.password`), copy in `D:\arolum-backup`. If lost, installed apps can never update. A copy off this PC would be safer.
- Older release and feature notes: `.claude/history.md` (not needed at session start).

## Left to do
- Code review 2026-12-28, not fixed yet (found by reading the code unless marked):
  - Changes panel: file names with spaces fail, because git puts quotes around them (reproduced for Stage). Fix: `git status --porcelain=v1 -z` in `git_changes`.
  - Chat loads any `https:` image by itself (`img-src` in tauri.conf.json, `Markdown.tsx`): a prompt injection could leak data in an image URL. Block or click-to-load in chat; README badges in the file view use it too.
  - Almost all Tauri commands are sync, so they run on the main thread and can freeze the window (git, `list_files`, `load_session`, `memory_mb` every 10 s). Make them async.
  - If `claude` can't start, the chat stays on "Starting Claude…" (`start` in useClaude.ts: the catch never leaves "starting").
  - `Command::new("claude")` finds only `claude.exe`; an npm install normally has `claude.cmd`. Not checked on Windows.
  - "Open in editor" without VS Code uses the default app, which runs a `.bat` (`open_in_editor` in files.rs).
  - Closing the window warns about unsaved files but not about a chat that is still working (App.tsx).
  - `list_sessions` reads up to 200 lines of every chat after each turn, then keeps 30. Sort by date first.
- Notifications: installed build (id `com.arolume.app`) and a background chat's permission prompt are not checked live.
- Issue #1 (terminal) stays open until the user confirms the PowerShell crash is gone.
- Microsoft Store: account and name done. Store text must say Claude Code CLI is required.
- Later: winget, Scoop, ARM64 build, macOS, Linux, UI translations (details in history.md).
- Code signing and login handling.
- Background chats: permission prompts and queued messages in a hidden chat are not checked live. Past chats in the sidebar have no menu.
- The user asked for an alternative to the account chip.
- Rename the local folder to D:\Projects\arolume (from outside a session; Claude's memory path follows the folder).
- Can be deleted: old `com.local.claudeterminal` folders in %APPDATA% and %LOCALAPPDATA%, `D:\Projects\todo-demo`.
- Disk: D: and C: run low. Builds fail with os error 112; `cargo-target/.../release` and `debug/incremental` are safe to delete.

## Open questions
- None right now.

## Where things are
- Chat events: `src/claude/useClaude.ts` (`reducer`, `historyItems`, the event listener that saves thinking and reads helper files). Rust: `claude.rs` (process, CLI args, `list_commands`), `sessions.rs` (`list_sessions`, `load_session`, `load_helper`, `save_thinking`).
- Claude is started as `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio --settings {"showThinkingSummaries":true}`, plus `--model`, `--permission-mode`, `--resume`, and `--strict-mcp-config` unless the project turned MCP on.
- Slash commands: `list_commands` sends the `initialize` control request; its answer gives commands and models. `/` menu in `Composer.tsx` with `slash.ts`. The app handles /clear, /resume (`ResumePicker.tsx`) and /model; the rest goes to the CLI. Terminal-only commands are hidden.
- Model menu: `models` from the initialize answer -> `toModels` (useClaude) -> `modelOptions` (Composer), groups and descriptions in `Chip.tsx`. Context meter uses `modelUsage[model].contextWindow` from each result.
- Helper agents: steps under the Agent row (`SubSteps` in ToolRow.tsx); full text read from `<session>/subagents/agent-*.jsonl` (`load_helper`).
- Thinking: summaries saved to `%APPDATA%/com.arolume.app/thinking/<session>.jsonl`; `load_session` puts them back by message id.
- File view: `files.rs`, `FileView.tsx`, `QuickOpen.tsx`, `FindBar.tsx`. Esc order: find box, then file, then stop turn.
- Ctrl+P: `QuickOpen.tsx` (`rank`, `marks` for highlights, `ago`), All/Docs filter in localStorage `ct.qoFilter`, styles scoped to `.qo-p` (the /resume picker shares `.qo`). Docs: `list_docs` in claude.rs (markdown files, newest first); `DocsPanel.tsx` (`groupDocs`, sort in `ct.docsSort`) opens from the Changes | Docs switch in the right panel (`panel` state in ProjectView.tsx).
- Folder trust: `src/trust.ts` (localStorage `ct.trusted:<folder>`, lower case), `TrustGate.tsx` in place of the project, a confirm box in App.tsx when a project changes folder. Needed because `claude -p` skips the CLI's trust question and runs the folder's hooks at start.
- Changes panel: paths are relative to the project folder (`from_project` in gitinfo.rs), and only files inside it are listed. `git_changes` and `git_file_action` (stage = `git add`, unstage = `git reset HEAD`, discard = `git checkout HEAD`; path checked by `safe_rel`) in gitinfo.rs; `ChangesPanel.tsx` with Working tree / This session tabs. Summary card after each finished reply: `SummaryCard.tsx` (`editsByTurn`), rendered in Chat.tsx. Left out on purpose: "Undo all" and a commit box.
- Diffs: `DiffView.tsx`; `patchHunks` uses the Edit result's `structuredPatch` for real line numbers.
- MCP switch: chip in the composer, `ct.mcp:<folder>` in localStorage, off by default. Switching restarts Claude with `--resume`, so the chat stays.
- Multi-project: `App.tsx` (rail, banners, Ctrl+1..9, project list in localStorage), `ProjectView.tsx` (one project, stays mounted). Background projects sleep after 10 idle min (`SLEEP_AFTER_MS`) and wake by resuming the session.
- Theme: variables in `:root` of styles.css, light values in `:root[data-theme="light"]`; `src/theme.ts` (localStorage `ct.theme`). Welcome screen `Welcome.tsx` + `envcheck.rs`. Splash in index.html.
- Name and icon: "AroLume" for the repo, README, docs and window; lowercase `arolume` for the exe, build folder, npm package and crate (`arolume_lib`); identifier `com.arolume.app`. localStorage keys keep the `ct.` prefix. Icon sources `design/brand/icon.svg` + `icon-small.svg`; re-make with `python design/brand/make_icons.py`, then `touch src-tauri/build.rs`.
- Mockups (in the repo, not online): `design/`.
- Tests: Vitest (`npm test`, `*.test.ts` next to the code), Rust (`cargo test` in src-tauri). FindBar's DOM part is not covered (needs jsdom).

## RAM (measured 2026-12-11, release build, one open project, private memory)
- claude.exe 223 MB, MCP server from the ECC plugin (chrome-devtools, node) 222 MB, WebView2 152 MB, AroLume 16 MB: 624 MB total, about 400 MB with MCP off.
- The app itself is about 170 MB. Task Manager shows about 87 MB for "AroLume (7)" because it leaves out shared memory.
- The status bar's memory number (`memory_mb`, sysinfo working set of the app and its children) counts shared pages, so it reads higher.

## Running and testing the app
- `npm run tauri dev` with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`. If the installed AroLume is open, WebView2 fails with 0x8007139F; also set `WEBVIEW2_USER_DATA_FOLDER` to a scratch folder. Playwright `connect_over_cdp` works for driving it.
- Accounts: an account id is the config folder path, "" = default. Default `~/.claude` keeps `.claude.json` in the home folder; other folders keep it inside. Saved per project in localStorage `ct.account:<folder>`; "Allow everything" confirmation in `ct.bypassOk:<folder>`.
- `dragDropEnabled: false` in tauri.conf.json so HTML drag and drop of image files works. Check both `http://[::1]:9222/json` and `http://127.0.0.1:9222/json`.
- App-driving helpers now live in `.claude/skills/drive-app/` (`qa.py`, `ram.ps1`). `pick4.ps1` (native folder dialog) is gone; `qa.py open` sets the project through localStorage instead. Test folders: "fv" and "proj" git repos in the scratchpad.
- Release and dev builds keep separate localStorage (different origin), so the release app starts with no projects.
- Pick visible elements (`offsetParent`): every project has its own chat and status bar. Chip menus react to mousedown, so use real CDP mouse events.
- Drive the app with CDP, never SendKeys (SendKeys once typed into another window).
- Editing ProjectView.tsx makes vite do a full reload, which starts a fresh Claude session (not a bug).
- The global edit hook (Fact-Forcing Gate) also runs in sessions the app starts, so a first Edit there often shows "Didn't work". Not an app bug.
- Git Bash turns a leading `/word` argument into a Windows path; use `MSYS_NO_PATHCONV=1`. Python defaults to cp1252: set `PYTHONIOENCODING=utf-8` / `PYTHONUTF8=1`.

## Decisions
- Tauri 2 (Rust) + React + TypeScript; Electron dropped for RAM. No Node sidecar.
- One Claude process per project; idle ones sleep. The UI tags each process with a generation number so late events from an old process are ignored.
- Closing a project calls `stop_session` from App, not from an unmount cleanup (StrictMode runs cleanups in dev).
- Tauri command args are camelCase in JS; `gen` is reserved in Rust 2024.
- Several Claude sessions may edit this repo at once: check `git status` before committing.
- The CLI sends `system/init` only after the first message, so a session is "ready" as soon as the process spawns.
- System fonts (Segoe UI, Cascadia Mono), no web fonts.
- Rust build output in `D:\cargo-target\arolume` (src-tauri/.cargo/config.toml), because C: is nearly full.
- MCP off by default to save RAM (user, 2026-12-11).
- Anthropic's trademark page bans implying endorsement or affiliation; README and app say "not made by or affiliated with Anthropic".

## Claude Code protocol notes
- Permission: CLI sends `control_request` {subtype: can_use_tool, tool_name, input, permission_suggestions, tool_use_id}; we answer `control_response` {subtype: success, request_id, response: {behavior: allow, updatedInput, updatedPermissions?} | {behavior: deny, message}}. Other subtypes get an error reply so the CLI never hangs.
- ExitPlanMode input is empty; the plan is the Write just before it to `plans/*.md`. AskUserQuestion answers go in `updatedInput.answers` keyed by question text.
- `/compact` gives `system/compact_boundary` with `compact_metadata` (live) or `compactMetadata` (saved); the saved summary is a user line with `isCompactSummary: true`.
- Saved Edit results carry `toolUseResult.structuredPatch`; live events carry it as `tool_use_result`.
- Terminal: `pty.rs` with portable-pty (ConPTY); exit detected with child.wait() because the ConPTY pipe stays open.
