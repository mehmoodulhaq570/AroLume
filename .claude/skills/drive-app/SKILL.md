---
name: drive-app
description: Start the AroLume dev app and drive it over CDP to check a change in the real app (open a project, send a message, click, read text, screenshot, measure RAM). Use for any live check or screenshot of AroLume.
---

Helpers in this folder (`.claude/skills/drive-app/`): `qa.py` (CDP commands, run it with no args for the list) and `ram.ps1` (RAM of the app's process tree).

## Start the dev app
Run in the background (it takes a while on a cold build):
```
WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 WEBVIEW2_USER_DATA_FOLDER=<scratchpad>/webview npm run tauri dev
```
- The scratch `WEBVIEW2_USER_DATA_FOLDER` avoids error 0x8007139F when the installed AroLume is open, and keeps test projects out of the real profile.
- Then `python .claude/skills/drive-app/qa.py wait`.

## Typical check
```
python .claude/skills/drive-app/qa.py open D:/path/to/test-repo
python .claude/skills/drive-app/qa.py send "list the files here"
python .claude/skills/drive-app/qa.py idle
python .claude/skills/drive-app/qa.py shot <scratchpad>/check.png
```
Then Read the screenshot. One final screenshot per UI change unless the user asks for more.

## Rules
- Drive the app only through CDP. Never use SendKeys; it once typed into another window.
- Every project has its own chat and status bar, all mounted. Only pick visible elements (`qa.py` adds `:visible`).
- Chip menus open on mousedown: use `qa.py click`, which sends real mouse events, not `element.click()` in `js`.
- Release and dev builds keep separate localStorage, so test projects in dev do not show in the installed app.
- Use test repos in the scratchpad, never the user's real projects. Messages sent in the app use the user's Claude plan.
- Native dialogs (the folder picker) cannot be driven over CDP; use `qa.py open` instead.
- RAM: `pwsh -File .claude/skills/drive-app/ram.ps1` (private memory; Task Manager shows less because it leaves out shared memory).
- Stop the dev app when done.
