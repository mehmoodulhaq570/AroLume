---
name: release
description: Release a new AroLume version (bump, changelog, commit, tag, draft release on GitHub)
argument-hint: "[version, e.g. 0.5.2]"
disable-model-invocation: true
---

Release version `$ARGUMENTS`. If it is empty, suggest one from `[Unreleased]` in CHANGELOG.md and ask.

1. Check: on `main`, no uncommitted changes to tracked files, `[Unreleased]` is not empty, tag `v<version>` does not exist.
2. Bump the version:
   - `npm version <version> --no-git-tag-version` (package.json, package-lock.json)
   - `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`: edit by hand
   - `cargo update -p arolume --offline --manifest-path src-tauri/Cargo.toml` (Cargo.lock)
3. In CHANGELOG.md, add `## [<version>] - <today>` under `## [Unreleased]`, so the entries move to it. The release notes come from this section.
4. Run `npm test` and `cargo test --manifest-path src-tauri/Cargo.toml`. Stop if anything fails.
5. Commit as `Release <version>`.
6. Ask before pushing. Then `git push`, `git tag -a v<version> -m "AroLume <version>"` and `git push origin v<version>`.
7. Watch the Release workflow with `gh run watch` (about 10 min). It makes a **draft** release.
8. Check the draft has the installer, `.sig`, `latest.json` and `SHA256SUMS.txt`.
9. Tell the user to try the installer and press Publish. Installed apps see no update until then. Do not publish it yourself.
