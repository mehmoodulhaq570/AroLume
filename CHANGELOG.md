# Changelog

## [Unreleased]

### Fixed
- After a page reload in dev, the old process's exit was shown as "Claude stopped" on the new session.
- Diffs of whole files no longer end with an empty added line.

### Added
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
