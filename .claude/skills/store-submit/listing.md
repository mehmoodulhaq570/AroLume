# Store text for AroLume (paste into Partner Center)

Used for submission 1 on 2026-12-27. Update "What's new" each time; change the rest only when features change.

## Store listing (English, United States)

**Product name:** AroLume

**Description:**
```
AroLume is a light Windows desktop app for Claude Code. It gives Claude Code a chat window with a clean interface, while using far less memory than Electron-based apps.

Requirements: AroLume needs the Claude Code command-line tool (CLI) installed and signed in with a Claude account. If it is missing, the app shows a setup screen that explains how to install it. Git is recommended.

What you can do:
- Chat with Claude Code in your project folders, with several projects open side by side.
- See every file edit as a diff, and stage, unstage or discard changes from the Changes panel.
- Open and search files with Ctrl+P, and read Markdown docs in the app.
- Choose the model, effort and permission mode for each chat.
- Resume past chats, with Claude's thinking summaries kept.
- See your context use and plan usage limits in the status bar.
- Get a Windows notification when a chat finishes or needs you.
- Use more than one Claude account, and light or dark theme.

AroLume is not made by Anthropic. Claude and Claude Code are products of Anthropic.
```

**What's new in this version:** one or two sentences from the CHANGELOG section of the version.

**Product features:**
- Chat with Claude Code in a desktop window
- Several projects open at once
- File edits shown as diffs, with a Changes panel
- Quick file open (Ctrl+P) and Markdown docs
- Plan usage limits and context use in the status bar
- Notifications when a chat finishes or needs you
- Light on memory

**Short description:** A light Windows desktop app for Claude Code. Needs the Claude Code CLI.

**Search terms:** claude, claude code, ai, coding, developer, terminal, anthropic

**Copyright:** © 2026 Mehmood Ul Haq

**Developed by:** Mehmood Ul Haq

**Additional license terms:** empty.

**Trailer:** video `brag-output/brag.mp4`, thumbnail `trailer-thumbnail.png`, title "AroLume: Claude Code in its own window". Needs `super-hero-art.png`.

## Properties
- Category: Developer tools. Privacy: Yes, URL `https://github.com/mehmoodulhaq570/AroLume/blob/main/PRIVACY.md`.
- Website `https://github.com/mehmoodulhaq570/AroLume`, support `https://github.com/mehmoodulhaq570/AroLume/issues`.
- System requirements: keyboard and mouse minimum; memory 4 GB minimum, 8 GB recommended.

## Pricing and availability
All markets, public, discoverable, release as soon as possible, base price Free.

## Age ratings
IARC questionnaire, All Other App Types, no ratings board. No to violence, sex, drugs, gambling, user interaction. Yes to generative AI.

## Submission options
Publish as soon as it passes certification.

**Notes for certification:**
```
AroLume is a desktop app for the Claude Code command-line tool (CLI). It needs the Claude Code CLI installed and signed in with a Claude account.

Install: open PowerShell and run
  irm https://claude.ai/install.ps1 | iex
then run "claude" once and sign in.

Without the CLI, AroLume shows a setup screen that explains what to install, with links. This is expected behavior.

To test: open AroLume, click Open folder, pick any folder, and type a message such as "list the files here". Claude answers in the chat.
```

**Why runFullTrust:**
```
AroLume is a Win32 desktop app (built with Tauri and Rust) packaged as MSIX. It needs runFullTrust to run as a normal desktop app and to:
1. Start the Claude Code CLI (claude.exe), which the user installs separately, as a child process and talk to it over standard input and output.
2. Read and write files in project folders the user opens, show their Git changes, and run git commands in those folders.
3. Open a terminal (PowerShell) inside the app for the user's project.
The app does not install services, drivers or anything outside its own package, and it collects no data.
```
