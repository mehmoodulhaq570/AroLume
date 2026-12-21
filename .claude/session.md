# Session notes

## Goal
AroLume: a light Windows desktop app for Claude Code with a UI like the VS Code extension. Light on RAM, unlike Electron apps.

## Start here next time
- **0.4.0 released 2026-12-17** (github release v0.4.0 with installer, .sig, latest.json, SHA256SUMS.txt; latest.json checked online). Contains everything from 0.3.1 (never released alone, its notes folded into 0.4.0) plus Ctrl+P Docs, Docs panel, composer queue fix, splash, file editing, effort chip/fast mode. Installed on this PC over 0.3.1 and started. Users on 0.3.0 now get it as an in-app update. Tests: 109 Vitest, 40 Rust.
- **Next step (2026-12-16):** the user is creating a free Microsoft Store developer account (storedeveloper.microsoft.com, individual) and reserving the name "AroLume". When they say it is done: build an MSIX for the Store with the Tauri updater turned off (the Store updates it), write `PRIVACY.md` from the README privacy section (Store needs a privacy URL), write the Store description (must say the Claude Code CLI has to be installed) and take screenshots. Submit with or after the 0.3.1 release. MSIX is signed by Microsoft for free, so no SmartScreen warning; an .exe submission would need a paid code-signing certificate.
- State (2026-12-16): **0.3.0 released** (in-app updates, message queue, context ring, issues #2–#6 fixed). Repo public (github.com/mehmoodulhaq570/AroLume, MIT). Tests then: 89 Vitest, 34 Rust.
- Release assets for 0.3.0: installer, `.sig`, `latest.json`, `SHA256SUMS.txt`. Installed over 0.2.0 on this PC and started fine. 0.3.0 is the first version with the updater; the next release is the first one users get inside the app.
- Uncommitted on purpose: the user's `.gitignore` line `brag-output/`.
- 0.3.1 (2026-12-16): built, signed and installed on this PC only, NOT released online. Rebuilt 19:30 with the Ctrl+P, Docs panel and composer changes and installed again. User wants it released together with the next new changes. Commits 387d7b5 + 09e2d02, not pushed. Contents: folder names under the rail tiles, AroLume logo on the welcome screen. At release time: run `python scripts/release_files.py`, rebuild if more changes land. Rebuilt and installed again 21:27 with the splash change (31ffbeb); rebuild with cached Rust deps took about 7 min.
- Next release: move [Unreleased] in CHANGELOG to a new version; bump the version in package.json, src-tauri/Cargo.toml and src-tauri/tauri.conf.json; set `TAURI_SIGNING_PRIVATE_KEY` (contents of `~/.tauri/arolume.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (`~/.tauri/arolume.key.password`); `npm run tauri build -- --bundles nsis` (about 20 min, about 1.5 GB on D:); `python scripts/release_files.py` (writes latest.json + SHA256SUMS.txt); `git tag -a vX.Y.Z`; push; `gh release create` with the installer, its `.sig`, `latest.json` and `SHA256SUMS.txt`. Without latest.json in the newest release, installed apps see no update.
- Auto-update (2026-12-16): tauri-plugin-updater + process, `UpdateBanner.tsx`, endpoint `releases/latest/download/latest.json`, NSIS passive install. Signing key made 2026-12-16 in `~/.tauri/` (key, .pub, .password). If the key is lost, installed apps can never update again: the user must back it up. 0.2.0 has no updater, so 0.3.0 is a manual install once. Tested 2026-12-16 with a local server: 0.2.0 test build updated itself to a 0.2.1 test build and restarted; a fake higher version in latest.json is rejected (the signature covers the version). Test builds used `--config` with a localhost endpoint and `dangerousInsecureTransportProtocol`; never upload such builds.
- Drive D: is nearly full (about 1.3 GB free after the release build). `D:/cargo-target/arolume/release` (1.5 GB) and `debug/incremental` can be deleted safely. Builds fail with os error 112 when it runs out.
- Demo project for README screenshots: `D:\Projects\todo-demo` (made 2026-12-11; its Claude session was run with `--settings {"disableAllHooks":true}` so the edit hook doesn't show "Didn't work"). The user may delete it.
- Not explained: once, after a rebuild, the fv test project was missing from the rail. Could not reproduce. Maybe WebView2 lost unsaved localStorage when the dev process was killed.

- 2026-12-14 (released in 0.2.0): account chip per project (`accounts.rs`, `src/accounts.ts`), "Allow everything" mode (bypassPermissions; CLI always started with `--allow-dangerously-skip-permissions` so the mode can be switched live), images in messages (`components/images.ts`, `send_message` takes `images`), confirm box (`Confirm.tsx`) for closing a project and for turning on Allow everything. Tested in the dev app: image + command ran with no prompt; account switch saved the chat under `~/.claude-work`. Mockup: `design/Composer-v2.dc.html`.

## Left to do
- 2026-12-20, committed, not pushed, not released (for 0.4.2): CSP `img-src` allows `https:` so README badges show in markdown (8139cd3). Not yet checked in the dev app (needs a full `tauri dev` restart).
- 2026-12-18, committed, not pushed, not released (for 0.4.2): composer row = settings chips left, fixed actions right (context ring, Send now icon, send). Chips shrink in two steps when the row overflows: short labels, then icons (4b23151, a0389fb). Mockup `.claude/mockups/composer-fit.html`.
- 2026-12-18: side-by-side test install "AroLume Test" (identifier `com.arolume.test`, own data folder, no updater files) built from main with `--config` override `%TEMP%/claude/arolume-test/test.conf.json`. Deleted `D:/cargo-target/arolume/debug` (5.9 GB) to make room; next `tauri dev` recompiles from scratch. Not done for 0.4.2: version bump, release.
- 2026-12-18, committed, not pushed, not released (for 0.4.2): model chip shows plain "Default" (`shortRec` in Composer.tsx, menu keeps full text) and can shrink with ellipsis (`.chip-model`) so the send button stays in the box (922095b, 92087b1). Closing a project from the rail lists its unsaved files in the confirm box (`unsavedFiles(folder)`, f98a882). Both checked in the dev app. Tests: 109 Vitest.
- 2026-12-18, committed, not pushed, not released (for 0.4.2): `/effort [level]` and `/fast [on|off]` handled by the app (`slashEffort`/`slashFast` in effort.ts, called from `send` in ProjectView; notes via `notice`). `/effort` alone posts the current level and choices (not the chip menu). `/fast on` goes through the same once-per-project confirm; it is refused with the reason when the CLI reported one (`fastMode.reason`). Checked in the dev app. Tests: 111 Vitest.
- **0.4.1 released 2026-12-17** (tag v0.4.1, installer + .sig + latest.json + SHA256SUMS.txt; latest.json checked online): composer send button 32px round, context ring track `--border-strong`. Not installed on this PC yet: the app here is 0.4.0 and should offer 0.4.1 as an in-app update. A chat running inside AroLume can't install over it (closing the app ends the chat; a scheduled-task workaround did not run).
- 2026-12-17, committed, not pushed, not released: Effort chip + fast mode (mockup `.claude/mockups/effort.html`). CLI gets `--effort <level>` and `fastMode:true` inside `--settings` (`session_settings` in claude.rs). Levels and fast support come from the initialize answer (`supportedEffortLevels`, `supportsFastMode` -> `ModelInfo.efforts/fast`); `fast_mode_state`/`fast_mode_disabled_reason` -> `state.fastMode`. Logic in `src/components/effort.ts`. Saved in `ct.effort:<folder>`, `ct.fast:<folder>`, confirm once `ct.fastOk:<folder>`. Changing either restarts Claude with `--resume`. "Default" = no flag (deviation from the mockup, which marked High as default: the CLI's real default can differ). On this account fast mode stays off: `extra_usage_disabled`. Not done: `/effort` and `/fast` in the / menu. Checked in the dev app: CLI started with `--effort max` and fastMode. Tests: 109 Vitest, 40 Rust.
- 2026-12-17, committed, not pushed, not released: Markdown Edit tab in the file viewer. `write_file` in files.rs (existing files inside the project only, UTF-8 only, ≤2 MB; `expected` text → `CHANGED_ON_DISK` error if the file changed). FileView: `draft`, `leaving` bar, `save(force)`, `withEndings` keeps CRLF. ProjectView: `leaveGuard`/`leave()` wraps everything that closes or swaps the file (Esc, ← Chat, `open_`, Alt+Left, new chat, resume, account switch). Checked in the dev app: dirty dot, Esc bar, conflict bar + overwrite, CRLF kept, Saved bar. Mockup: `.claude/mockups/md-edit.html`. Tests: 101 Vitest, Rust files:: 5.
- 2026-12-17, committed, not pushed, not released: Edit for all text files (not images except SVG, not truncated or binary), Ctrl+F in Edit (`FindBar` `textarea`/`boxText` props: searches from the caret with `pickHit`, marks drawn with CSS highlights on `.fv-edit-mirror`, a copy of the text behind the transparent textarea, because Chromium hides a textarea's selection while the find field has focus), close-window warning (`src/unsaved.ts` registry filled by FileView, `onCloseRequested` in App.tsx, needs `core:window:allow-destroy`). Checked in the dev app. Not done: closing a single project from the rail with unsaved edits does not warn. Tests: 105 Vitest.
- Testing tip: close the dev window with UI Automation WindowPattern.Close (scratchpad `closeuia.ps1`). PostMessage WM_CLOSE to MainWindowHandle broke the webview ("failed to send message to the webview").
- 2026-12-16, committed, not pushed, not released (goes into the next release with 0.3.1): Ctrl+P Docs filter + new layout with highlighted matches (5383f5a), Docs side panel (357ebf8), composer fix (f1b30fb): while Claude works and the box has text, the blue button queues and Send now is a small chip; Stop shows when the box is empty, Esc always stops. Splash minimum 1.2 s (`SPLASH_MIN_MS` in main.tsx, start time `__splashShownAt` set in index.html) (31ffbeb). Tests: 99 Vitest, all pass.
- GitHub issues: #2–#6 fixed, pushed and closed with notes on 2026-12-16 (commits a2f579f, 6cd1149). #1 (terminal) has a note and stays open until the user confirms the PowerShell crash is gone; the reload id bug was one cause.
- More install options (decided 2026-12-16, for later): winget (manifest PR to microsoft/winget-pkgs, pointing at the release .exe; update per release, can be automated with a GitHub Action), Scoop (own bucket repo with a JSON manifest), ARM64 Windows build (target aarch64-pc-windows-msvc; latest.json then needs a windows-aarch64 entry). Not doing: MSI, portable zip, Chocolatey.
- Global audience plan (suggested 2026-12-16, not decided): order winget + Microsoft Store, then macOS `.dmg` (universal, needs Apple Developer $99/yr for notarization, build on GitHub Actions macOS runner) + Homebrew cask, then Linux AppImage (+ .deb/.rpm), then Scoop and ARM64, then UI translations (i18n). Mac/Linux need work first: shell choices (PowerShell/cmd/Git Bash), Windows paths, Cascadia font list.
- Code signing (LightLine uses SignPath), login handling. Auto-update is done (commit 41705be).
- Signing key backed up 2026-12-16 to `D:\arolum-backup` (key, .pub, password), at the user's choice. Same PC: a second copy off this machine would be safer.
- Rename the local folder D:\Projects\claude-terminal to D:\Projects\arolume (only from outside this session; Claude Code's memory path follows the folder).
- Old app data folders `com.local.claudeterminal` in %APPDATA% and %LOCALAPPDATA% are backups and can be deleted.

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
- Changes panel: `git_changes` and `git_file_action` (stage = `git add`, unstage = `git reset HEAD`, discard = `git checkout HEAD`; path checked by `safe_rel`) in gitinfo.rs; `ChangesPanel.tsx` with Working tree / This session tabs. Summary card after each finished reply: `SummaryCard.tsx` (`editsByTurn`), rendered in Chat.tsx. Left out on purpose: "Undo all" and a commit box.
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
- Scratchpad scripts (temporary, re-make if gone): `qa.py` (click/send/chat/wait/idle/js/shot), `drive.py`, `pick4.ps1` (drives the native folder dialog with UI Automation + WM_SETTEXT/BM_CLICK; process name `arolume`), `ram.ps1` (RAM of the app's process tree). Test folders: "fv" and "proj" git repos in the scratchpad.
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
