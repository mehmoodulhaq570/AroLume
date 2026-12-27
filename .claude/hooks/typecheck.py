"""PostToolUse hook: type-check the frontend after Claude edits a .ts/.tsx file.

Exit 2 sends the tsc errors back to Claude so it fixes them right away.
"""
import json
import os
import subprocess
import sys

data = json.load(sys.stdin)
path = (data.get("tool_input") or {}).get("file_path", "")
if not path.endswith((".ts", ".tsx")):
    sys.exit(0)

root = os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
cache = os.path.join(root, "node_modules", ".cache", "tsc-hook.tsbuildinfo")
result = subprocess.run(
    f'npx tsc --noEmit --incremental --tsBuildInfoFile "{cache}" -p tsconfig.json',
    cwd=root, shell=True, capture_output=True, text=True, timeout=110,
)
if result.returncode != 0:
    errors = (result.stdout + result.stderr).strip().splitlines()
    print("TypeScript errors after this edit (fix them):\n" + "\n".join(errors[:30]), file=sys.stderr)
    sys.exit(2)
