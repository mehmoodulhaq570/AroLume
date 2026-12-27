---
name: store-submit
description: Guide a Microsoft Store update for AroLume (download the MSIX from GitHub, make Store images, walk Partner Center step by step)
argument-hint: "[version, e.g. 0.6.1; empty = latest release]"
disable-model-invocation: true
---

Store update for version `$ARGUMENTS` (empty: the latest published GitHub release). Store ID `9MXSBRLXTWSF`, identity `MehmoodUlHaq.AroLume`.

1. Check the build. The `Store package` workflow runs on every `v*` tag. Find its run for `v<version>`: `gh run list --workflow store.yml -L 5`. It must have passed. If there is none, `gh workflow run store.yml --ref v<version>` and wait. Never build the MSIX on this PC.
2. Download: `gh run download <run-id> -n msix -D "$USERPROFILE/Downloads/AroLume-<version>-msix"`. The file is `AroLume_<store version>_x64.msix`, where the store version is major+1 (0.6.0 -> 1.6.0.0, see `store_version` in `scripts/make_msix.py`). Each upload must have a higher version than the last one.
3. Images, only if the UI or the trailer changed: `python .claude/skills/store-submit/make_store_art.py <video> <icon folder> <out folder>`. The icon folder needs `1600x1600.png`, `300x300.png` and `150x150.png` from `npx tauri icon design/brand/icon.svg -o <folder> --png 1600,300,150`. It makes 4 screenshots, poster art, box art and app tiles. Look at the results before handing them over.
4. Walk the user through Partner Center one page at a time. They paste each page; answer with what to pick. Updates: Partner Center > AroLume > "Update" makes a new submission that copies the last one, so usually only Packages and "What's new" change.
   - Packages: upload the new MSIX, Windows 10/11 Desktop only. Remove the old package only if Partner Center asks.
   - Store listings: update "What's new" from the CHANGELOG section of the version.
   - All other text and answers: `listing.md` in this folder. If features changed, update the description and features there first.
5. After submitting: note it in `.claude/session.md` (date, submission number, store version) and commit.

Certification takes 1 to 3 business days. If it fails, read the report with the user and fix the cause. Known risk areas: the app needs the CLI (the certification notes explain this), the `runFullTrust` reason, links to GitHub downloads in images or text.
