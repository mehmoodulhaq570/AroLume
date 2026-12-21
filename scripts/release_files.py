"""Write latest.json (for the in-app updater) and SHA256SUMS.txt next to the NSIS installer.

Run after `npm run tauri build -- --bundles nsis` with TAURI_SIGNING_PRIVATE_KEY set:
    python scripts/release_files.py
Then upload the installer, its .sig, latest.json and SHA256SUMS.txt to the GitHub release.
Optional: --url-base to point the download URL somewhere else (used for local tests).
"""

import argparse
import datetime
import hashlib
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = "mehmoodulhaq570/AroLume"
BUNDLE = Path(os.environ.get("CARGO_TARGET_DIR", "D:/cargo-target/arolume")) / "release/bundle/nsis"


def changelog_notes(version: str) -> str:
    """The CHANGELOG section for this version, without its heading."""
    text = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    m = re.search(rf"^## \[{re.escape(version)}\][^\n]*\n(.*?)(?=^## \[|\Z)", text, re.S | re.M)
    return m.group(1).strip() if m else ""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url-base", help="download folder URL; default is the GitHub release for this version")
    ap.add_argument("--version", help="version to write in latest.json; default is the one in tauri.conf.json")
    args = ap.parse_args()

    conf = json.loads((ROOT / "src-tauri" / "tauri.conf.json").read_text(encoding="utf-8"))
    built = conf["version"]
    version = args.version or built
    exe = BUNDLE / f"AroLume_{built}_x64-setup.exe"
    sig = exe.with_name(exe.name + ".sig")
    for f in (exe, sig):
        if not f.exists():
            print(f"missing: {f} (build with TAURI_SIGNING_PRIVATE_KEY set)", file=sys.stderr)
            return 1

    base = (args.url_base or f"https://github.com/{REPO}/releases/download/v{built}").rstrip("/")
    entry = {"signature": sig.read_text(encoding="utf-8").strip(), "url": f"{base}/{exe.name}"}
    latest = {
        "version": version,
        "notes": changelog_notes(built),
        "pub_date": datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "platforms": {"windows-x86_64": entry, "windows-x86_64-nsis": entry},
    }
    (BUNDLE / "latest.json").write_text(json.dumps(latest, indent=2) + "\n", encoding="utf-8")

    digest = hashlib.sha256(exe.read_bytes()).hexdigest()
    (BUNDLE / "SHA256SUMS.txt").write_text(f"{digest}  {exe.name}\n", encoding="utf-8")
    print(f"wrote {BUNDLE / 'latest.json'} and SHA256SUMS.txt for {exe.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
