# Changelog

## [Unreleased]

### Added
- AroLume is now on the [Microsoft Store](https://apps.microsoft.com/detail/9MXSBRLXTWSF).
- Change the order of projects in the left bar: drag one up or down, or select it and press Alt+Up or Alt+Down. Ctrl+1 to 9 follow the new order.

### Fixed
- Opening a tool row whose result is an image, like a PNG Claude read, now shows the image instead of `[image]`.
- Narrow table columns no longer split numbers and short words over two lines.
- Bold text next to punctuation, like `3**,**000` or `**Note:**text`, no longer shows raw stars.

## [0.6.1] - 2026-12-28

### Added
- AroLume asks once per folder whether you trust it before Claude starts there, because a folder's own settings can run commands. Projects you already have open are asked once too.

### Changed
- Images from the web are no longer loaded in chats and files, because their address could be used to send data out. They show as links that open in your browser. Images in your project still show.
- Closing the window asks first when Claude is still working or waiting for you.
- "Open in editor" without VS Code opens scripts, web pages and other files that could run in Notepad, instead of running them.

### Fixed
- In a project that is a subfolder of a git repository, Undo, Stage and Unstage could act on a different file with the same name. The Changes list now shows only files inside the project folder.
- "Allow everything" no longer stays on when you change a project to another folder.
- Changing the project folder now asks about unsaved edits instead of dropping them.
- Claude Code installed with npm is now found.
- The window no longer freezes while git or a large folder is being read.
- Files with spaces or brackets in their name can be staged, unstaged and undone in the Changes panel.
- When Claude can't be started, the chat shows the error instead of staying on "Starting Claude…".
- The list of past chats loads faster in folders with many chats.

## [0.6.0] - 2026-12-26

### Added
- A Windows notification and a flashing taskbar icon when a chat finishes or needs you and AroLume is not in front. Clicking it opens that chat.
- Plan usage limits in the status bar: the tightest limit, and both limits with their reset times on click. Shown only for accounts with plan limits.

## [0.5.1] - 2026-12-24

### Fixed
- The Docs panel can now be opened in folders without git, with a Docs button in the title bar.

## [0.5.0] - 2026-12-23

### Added
- A ⋯ menu on the current chat in the sidebar: New chat, Copy session ID and Delete chat. Delete asks first, then removes the chat from disk and starts a new one.

### Changed
- Starting or opening another chat no longer stops a reply in progress. The chat keeps working and is listed under "Still open" in the sidebar, marked working or needs you. When it finishes, it moves back to the past chats. Changing the project folder or closing the project still stops it.

### Fixed
- Mermaid charts now show their colours and styles. Before, the installed app's security policy blocked them.

## [0.4.2] - 2026-12-21

### Added
- `/effort [level]` and `/fast [on|off]` in the `/` menu. They do the same as the Effort chip and the fast mode switch. `/effort` alone shows the current level and the choices.

### Changed
- Message box: the model chip shows "Default" instead of "Default (recommended)". The model chip can shrink when space is short, so the send button stays inside the box.

### Fixed
- Markdown files now show images from the web, such as README badges. Before, the app's security policy blocked them.
- Closing a project from the left rail now warns when it has files with unsaved edits, and lists them.
- Message box: the send button no longer leaves the box while Claude is working. The row now has two parts: settings on the left, which get shorter labels and then only icons when space is short, and the context ring, Send now and send on the right, which always keep their size. Send now is a round icon button. The context ring shows no number; the status bar and the ring's tooltip still show it.

## [0.4.1] - 2026-12-17

### Changed
- Message box: the send button is round and matches the height of the chips. The context ring has a clearer grey track, so it no longer looks like a loading spinner.

## [0.4.0] - 2026-12-17

### Changed
- The project rail shows each folder name under its tile, up to two lines.
- The welcome screen of a new chat shows the AroLume logo.

### Added
- An Effort chip in the message box picks how much Claude thinks: Default, Low, Medium, High, Extra high or Max. Only the levels the chosen model supports are shown. Saved per project.
- Fast mode switch in the Effort menu, for models that support it. It asks once per project because it costs more. If Claude Code keeps it off (for example when extra usage is turned off), the chip says "Fast (off)" and the menu says why.
- First-run setup steps on the welcome screen: what you need, how to install Claude Code (copy the command or "Run it for me"), Git, and sign-in. Once everything is ready it shows how to use the app.
- A "?" button on the project rail opens the setup steps again.
- Claude Code or Git installed while AroLume is open is found without restarting the app.
- Ctrl+P has a Docs filter that lists only markdown files, newest first, with how long ago each changed. Tab switches between All and Docs. The last choice is remembered.
- Ctrl+P has a cleaner layout: a search icon, an All/Docs switch, a label over the list, and the matched letters shown in blue.
- A Docs panel next to Changes lists every markdown file in the project, grouped by folder or newest first, with a filter box. Docs Claude changed in this chat get a dot.
- Text files can be edited in the file viewer: Markdown, code and other text files (not images or files over 2 MB). The new Edit tab shows the text with line numbers; save with Save or Ctrl+S. Unsaved changes are marked with a dot, and leaving the file asks first. If Claude or another program changes the file while you edit, you choose to reload or overwrite. Line endings are kept.
- Ctrl+F works in the Edit tab. Matches are marked in the text; Enter and Shift+Enter search from the cursor.
- Closing the window with unsaved edits asks first and lists the files.

### Fixed
- While Claude is working and you have typed a message, the blue button now adds it to the queue instead of stopping Claude. "Send now" is a smaller chip with an icon; Ctrl+Enter is in its tooltip. Esc, or the button with an empty box, stops Claude.
- The splash screen stays on screen for at least 1.2 seconds and fades out more slowly, so it no longer flashes by too fast to see.
- The file viewer's top bar no longer wraps button text onto two lines. When the pane is narrow, the buttons show only their icons, and the file name stays visible.

## [0.3.0] - 2026-12-16

### Added
- Message queue (#4). While Claude works, Enter adds your message to a queue above the message box. Queued messages go out one by one when Claude is free. You can edit or remove them. Ctrl+Enter, or "Send now", stops Claude and sends that message right away. Stop pauses the queue until you press "Send queue".
- "Latest" button in long chats (#2). It shows when you scroll up, says "New messages" when Claude wrote more, and jumps to the end. The End key does the same when the message box is empty.
- Markdown files: a "Full width" switch and an "Outline" button (#3). Both are remembered. The outline hides itself when the pane is narrow.
- Opening an old chat shows its size at once (#6). If it is over 100k tokens, a note says the next message sends all of it, with "Compact first" and "Start a new chat". Opening a chat sends nothing to Claude.
- Terminal: when a shell ends, a notice shows the exit code with "Restart" and "Close tab" (#1).
- Updates inside the app. AroLume checks GitHub for a new release at start and every 6 hours. A bar offers "Update and restart" or "Later". If Claude is working, the bar says so, because updating closes the app. Versions 0.2.0 and older must install this release by hand once.

### Changed
- The context meter is now a small ring that fills up, blue, then amber from 60% and red from 85%. Hover or click it for the exact count and a "Compact now" button.
- The account chip shows the name and the plan as a small badge. In a narrow window the chips get shorter labels.
- New look for Claude's question card. Options have radio or checkbox marks, and picked options are tinted. Each question has a number, and a tick once it's answered. The header shows how many are answered. "(Recommended)" is shown as a badge. Option previews are shown when the option is picked.
- Number keys 1–9 pick an option in the focused question. Ctrl+Enter sends. The footer says which questions still need an answer.

### Fixed
- While Claude is working and you have typed a message, the blue button now adds it to the queue instead of stopping Claude. "Send now" is a smaller chip with an icon; Ctrl+Enter is in its tooltip. Esc, or the button with an empty box, stops Claude.
- The chips under the message box wrapped onto two lines when space ran out (#5). They now stay on one line.
- Markdown tables were squeezed until words broke in the middle (#3).
- Terminal: the cursor was drawn in the wrong place when the prompt used Nerd Font icons (oh-my-posh, Starship), so it looked missing (#1). The terminal now uses an installed Nerd Font for icons and draws with WebGL, so text and cursor stay in line.
- Terminal: after the app's page reloaded, a new shell could be taken for ended right away and stop taking input (#1).
- Before Claude's first reply the meter assumed a 200k window, so a resumed 1M chat read "223k / 200k". Chats already over 200k now show "/ 1M".
- The "type your own answer" box in the question card was squashed to a thin line. It is now a full-height "Something else" row.
- Long question tags no longer wrap onto two lines.

## [0.2.0] - 2026-12-14

### Added
- Account chip under the message box. Each project can use its own Claude login. The app finds every `~/.claude-*` folder that has a login and shows its email and plan. Switching starts a new chat. The built-in terminal and /resume use the project's login too.
- New permission mode "Allow everything". Claude edits files and runs commands without asking. The app asks you to confirm once per project before turning it on.
- Shift+Tab in the message box switches between permission modes.
- Images in messages. Paste them with Ctrl+V, drop them on the message box, or use the image button. PNG, JPEG, GIF and WebP up to 5 MB, at most 10 per message. Images stay visible in the chat and come back with /resume.

### Changed
- Closing a project now asks first. The question says so when Claude is still working or waiting for permission.

## [0.1.0] - 2026-12-11

First release.

### Added
- MCP servers are off by default to save RAM. Turn them on per project with the new MCP chip under the message box. Switching restarts Claude and keeps the chat.
- A card at the end of each reply that changed files lists them with added and removed lines. Click a file to open it, or Open Changes to show the panel.
- The Changes panel has two tabs: Working tree (every changed file) and This session (only files Claude changed in this chat).
- Hover a file in the Changes panel to stage it (+), unstage it (−) or undo its changes (↶). Undo asks first and is not offered for new files.
- New app icon: a dark terminal window with a glowing purple-to-orange frame, a prompt and a purple spark. Sizes 32 px and below use a simpler form without the window dots. The logo at the top of the project rail uses the same icon.
- Light mode. A switch in the status bar picks System, Light or Dark; System follows Windows. The terminal and the window title bar change with it.
- Welcome screen when no project is open. It checks that the Claude Code CLI is installed and signed in and that git is installed, has a Sign in button that opens `claude auth login`, and lists recently closed folders.
- Splash screen while the app starts. The window stays hidden until the splash is drawn, so it no longer flashes dark in light mode.
- File view: opens any project file in place of the chat (the message box stays). Markdown shows Rendered with a heading outline; every file has Source and Diff (against git HEAD). Open files from the Changes panel, the "Open" link on edit rows, the sidebar list or Ctrl+P. Esc goes back to the chat.
- Select text in the file view and press "Ask Claude" to send it with your next message.
- A bar offers Reload when the open file changes on disk.
- Automated tests (Vitest, `npm test`) for loading saved chats, edit diffs, project-relative paths, the plan-file fallback, and the file view's git diff parser and link resolver.
- Ctrl+F finds text in the open file (Rendered, Source and Diff). Enter and Shift+Enter move between matches; Esc closes the find box, a second Esc goes back to the chat.
- Several projects at once. A rail on the left lists the open folders, each with its own Claude session, chat, terminals and changes. Switch with a click or Ctrl+1 to 9. Add a folder with the + button; close one with the × on hover. Open projects are remembered.
- Dots on the rail show whether a project is ready, working or asleep. An amber badge counts permission questions waiting in a project you are not looking at.
- A banner on top says when another project waits for permission, with a Switch button.
- Projects in the background stop their Claude process after 10 idle minutes and wake, resuming the old session, when you open them. Projects restored at start begin asleep.
- Opening a folder that is already open shows a warning, because two sessions in one folder can overwrite each other's edits.
- Status bar shows how many projects are working, need you or are asleep, and the memory used by the app and its processes.
- Changes panel: a title bar button opens a list of files that differ from git HEAD (staged and unstaged, +/- counts). Files Claude edited in the chat get a "Claude" tag.
- Helper agents: the tools an Agent call uses (Read, Grep and so on) show under its row in the chat, with the last 6 and a count of earlier ones.
- Questions that allow several answers say "Pick one or more".
- Slash commands: typing / at the start of a message lists every command the Claude Code CLI offers in this folder (built-in, skills, plugins, your own), with descriptions. Arrows to move, Tab to fill in, Enter to run. Terminal-only commands (/doctor, /color, /focus, /reload-plugins) are left out.
- The model menu lists the models Claude Code offers for your account (such as Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5), each with a short description. Older models are under "More models". Before, the menu had only Default, Opus, Sonnet and Haiku.
- /clear starts a new session, /model opus|sonnet|haiku picks the model before the first message, and /resume opens a list of past sessions of the folder to pick from (type to filter, arrows and Enter). Other commands go to Claude Code as typed; output such as /context or /usage shows in the chat.
- Helper agents: their messages show under the Agent row too, as one line that opens to the full text.
- Claude's thinking shows again, as a short summary in a folded "Thought" line, as in Claude Code's own screen. The app turns on the CLI's `showThinkingSummaries` setting for the sessions it starts; your settings file is not changed.
- File view: Mermaid charts in markdown are drawn as charts. A chart with an error shows its text with a note.
- File view: image files (PNG, JPEG, GIF, WebP, BMP, ICO, SVG, AVIF) are shown. SVG files also have Source and Diff.
- File view: images with a relative path in markdown are loaded from the project folder.
- File view: an "Open in editor" button opens the file in VS Code if it is installed, or else in the default app for its type.
- File view: Alt+Left goes back to the file you came from after following a link, then to the chat.
- More automated tests: live Claude events (streamed text, tools, helper agents, Stop), find in file, and Rust tests (`cargo test`) for session titles, git status and image loading.

### Fixed
- While Claude is working and you have typed a message, the blue button now adds it to the queue instead of stopping Claude. "Send now" is a smaller chip with an icon; Ctrl+Enter is in its tooltip. Esc, or the button with an empty box, stops Claude.
- A chat reopened after its project slept, or from the session list, now shows its helper-agent steps and messages, slash commands with their output, and thinking. Thinking text is saved by the app as it streams, because Claude Code often stores it without the text.
- "Keep planning" with a note now makes Claude revise the plan with that note. Before, Claude often ignored it.
- Pressing Stop or Esc shows "Stopped." instead of "Turn ended: error_during_execution".
- A prompt stopped before Claude answered is kept in the loaded chat, and the session list uses it as the title instead of "[Request interrupted by user]".
- Find in file put the highlight in the wrong place after characters that change length when lower-cased (such as "İ").
- After a page reload in dev, the old process's exit was shown as "Claude stopped" on the new session.
- Diffs of whole files no longer end with an empty added line.
- File view: a bar says when Claude waits for an answer in the chat, with a Back to chat button. Before, the question was hidden behind the file.
- Going back from a file to the chat now scrolls to the latest message, so a waiting permission card is not hidden under the message box.
- The "Claude" tag in the Changes panel shows only after an edit is done, not while it waits for approval.
- Source view no longer shows an empty extra line at the end of files that end with a newline.
- The status letter of the open file in the sidebar stays right-aligned.
- A session that starts with a command such as /context is now titled by its first real message. A session with only commands keeps the command as its title.
- Typing /resume and pressing Enter could run a plugin command with "resume" in its name, because the CLI does not list /resume in this mode. The app's own /clear, /resume and /model are now always in the / menu.
- The context meter used a fixed 200k limit. It now uses the window Claude Code reports for the model (1M for the current models) after the first reply. The status bar does the same.
- Edit and Write diffs in the chat show the file's real line numbers once the edit is done, also in reopened chats. Before the edit (while it waits for approval) the diff has no numbers, as before.
- Sessions the ECC plugin starts to write a summary ("Below is a conversation log…") are no longer listed as past sessions.
- The app icon is a little bigger, so it matches the size of other icons in the taskbar.
- /compact now shows "Conversation compacted (55.6k → 18.1k tokens)." in the chat and lowers the context meter. Before, nothing showed. A reopened chat shows the same note instead of the long summary as if you had typed it.

### Added
- Message box: model and permission mode are now small pills with a menu, a context meter shows tokens used out of 200k, and the send button is bigger.
- Tool rows are cards with plain verbs (Read, Edited, Ran) and paths relative to the project. Several reads and searches in a row show as one line. Failures show "Didn't work" in calm colours.
- Edit, MultiEdit and Write diffs are cards with the file name, +N −M and "Show N more lines". New files show line numbers.
- A small "Claude" label above each reply.
- Permission card: the buttons sit in one row with the "tell Claude why" box beside them. The title names the file and shows +N −M.
- Sidebar: blue New session button, past sessions grouped as Today and Earlier with short times.
- Terminal tabs show a status dot and the folder. Status bar at the bottom shows the git branch, changed files, running terminals, tokens and model.
- New empty session screen: icon, "What should we work on in <folder>?", three starter prompts you can click, and a line of key tips.
- Title bar shows the folder name in bold with a shortened path next to it. Hover for the full path. The Terminal button shows its Ctrl+` shortcut.
- Desktop app built with Tauri 2 and React.
- Chat with Claude Code in a chosen folder. Replies stream in as they are written.
- Markdown in replies, with links opening in the browser.
- Tool calls shown as rows with status. Click a row to see its output.
- Claude's plan (ExitPlanMode) shows as formatted text with Approve (ask before edits or accept edits) and Keep planning with a note.
- Claude's questions (AskUserQuestion) show as option buttons, with a box for your own answer.
- Past sessions for the folder are listed in the sidebar. Click one to resume it. Its messages and tool rows show again (thinking is left out).
- Model picker (Default, Opus, Sonnet, Haiku) under the message box. It can be changed until the first message.
- Permission mode picker (Ask before edits, Accept edits, Plan mode). It changes the running session.
- Type @ in the message box to pick a file from the project folder.
- Edit, MultiEdit and Write show a red/green diff in the chat, with +/- line counts. The permission card uses the same diff.
- Thinking shown as a collapsed section.
- Stop button and Esc to stop the current turn.
- Model name and context size under the message box.
- New session button and folder picker. The last folder is remembered.
- Start in a folder by passing its path on the command line.
- Permission prompts: when Claude wants to edit a file or run a command, a card asks you to allow once, always allow (uses Claude Code's suggested rule), or deny. Keys 1, 2, 3.
- Deny can include a note that tells Claude what to do instead.
- Edits show a red/green preview in the prompt. New files show their content.
- Tool rows show "Waiting for you" while a prompt is open, and "Denied" after a deny.
- Terminal panel at the bottom: PowerShell, Git Bash and Command Prompt tabs, opened in the session's folder.
- Show or hide the terminal with Ctrl+` or the Terminal button. Drag its top edge to resize; the height is remembered.
- In the terminal, Ctrl+C copies when text is selected, and Ctrl+V pastes.
- A tab is marked as ended when its shell exits.
