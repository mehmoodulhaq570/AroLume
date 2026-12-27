"""PreToolUse hook: block hand edits to generated and release files.

latest.json tells every installed AroLume where updates are; a broken one stops updates for all users.
Lock files and src-tauri/gen are made by tools (npm version, cargo update, tauri build).
"""
import json
import sys

data = json.load(sys.stdin)
path = (data.get("tool_input") or {}).get("file_path", "").replace("\\", "/")
name = path.rsplit("/", 1)[-1]

blocked = name in ("latest.json", "package-lock.json", "Cargo.lock") or "/src-tauri/gen/" in path
if blocked:
    print(f"Blocked: {name} is generated. Change it with its tool (npm version, cargo update, the release workflow), not by hand.", file=sys.stderr)
    sys.exit(2)
