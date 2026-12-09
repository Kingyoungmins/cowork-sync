# Changelog

All notable changes to commonhold (formerly cowork-sync) are recorded in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html);
preview versions carry a `-preview` suffix.

## [Unreleased]

### Changed

- The plugin is renamed from cowork-sync to commonhold: the marketplace and the
  plugin are `commonhold`, the repository is
  [Kingyoungmins/commonhold](https://github.com/Kingyoungmins/commonhold), and the
  command is `/commonhold:cowork`. The old command names `/cowork-sync:cowork`
  and `/cowork` are still accepted where Claude Code passes them on.
- **Reinstall needed, in this order.** Claude Code sees commonhold as a new
  plugin, and `claude plugin uninstall` deletes a plugin's data folder unless
  `--keep-data` is passed. So: stop sync in each clone with
  `/cowork-sync:cowork stop`; run `/plugin marketplace add Kingyoungmins/commonhold`
  and `/plugin install commonhold@commonhold`; turn the old plugin off with
  `claude plugin disable cowork-sync@cowork-sync`; open one Claude Code session
  (it copies the settings, see the next item); then remove the old plugin with
  `claude plugin uninstall cowork-sync@cowork-sync --keep-data`, and start sync
  again with `/commonhold:cowork start`. Uninstalling the old plugin without
  `--keep-data` before that first session loses those settings.
- The plugin data folder moves from `plugins/data/cowork-sync-cowork-sync` to
  `plugins/data/commonhold-commonhold`. At the start of every Claude Code
  session, in any folder and whether or not sync runs there, commonhold copies
  `user.json` and `repos.json` from the old folder when its own folder does not
  have that file yet. It never overwrites a file and never changes or deletes
  the old folder. The IPC key and the runtime copy are not copied; they are
  made anew.
- `--version` prints `commonhold <entry> <version>`, the MCP server reports the
  name `commonhold` (its tools keep the `cowork_` names), and messages to Claude
  start with `[commonhold]`.
- The `.gitattributes` attribute `commonhold=off` works like `cowork-sync=off`,
  which stays supported.

### Fixed

- The daemon now notices when you disable the plugin in Claude Code's
  `enabledPlugins` settings and shuts down. Before, its check looked for the
  wrong name and never matched.

## [0.2.0-preview] - 2026-12-04

The product is now called commonhold. The plugin is still installed and invoked
as `cowork-sync` (`/cowork-sync:cowork ...`); a full rename comes later. Use it
on a test repository only.

### Added

- Holds and change-sets: a change that would silently undo a teammate's work is
  held for you to confirm instead of being published.
- Regions and claims (code-unit claims, the publish gate and the edit check) in
  the engine, with many fixes from a full review of the November work.

### Fixed

- The `START_REFUSED_CUSTOM_REFS` refusal no longer tells you to set
  `host.fallbackNamespace` in `.cowork/config.json`: this preview does not read
  that key, so setting it changed nothing.
- Windows: a board commit with many claimed paths no longer stops the fold on
  Windows peers (command-line length).

### Known limitations

- Claude Code session integration (hooks and MCP tools) is not enabled in this
  preview; Claude's edits sync like any other saved file.
- A plain editor save that changes a line a teammate added recently is held as a
  possible revert until you confirm it (by design).
- When two people change the same line at once, the later version is kept as a
  conflict record and both disks show the earlier one; one peer's bookkeeping can
  stay one board behind until the next change.
- A host that refuses pushes to `refs/cowork/*` cannot be used: there is no
  fallback namespace yet.
- The viewer does not yet re-scan the teammate text it shows for secrets, and
  the CLI does not yet check `dist/viz.js` against `dist/SHA256SUMS`.
## [0.1.0-preview] - 2026-10-09

The first preview. It contains the sync engine and the core of the read-only
viewer. Use it on a test repository only.

### Added

- Live sync of one branch's working tree between several clones, through the
  git remote only: custom refs `refs/cowork/<branch>/board` (the authority, fast
  forward only) and `refs/cowork/<branch>/code` (a mirror), leased fast-forward
  pushes, merges with `git merge-tree` and explicit bases.
- A sync daemon per clone (`dist/daemon.js run | recover | resume`): genesis on
  the first PC and join on the others, restart after a crash or a stop,
  rebuilding lost local state, and a freeze when the board's history is
  rewritten, with `recover` to restore it.
- A verifying writer: a file is written only if it still holds the bytes the
  daemon last read, and a group of files is written all or none.
- A team-wide push budget of 12 pushes a minute, falling back to 6 after any
  throttling.
- Same-line conflicts keep both versions: one wins on the board, the other is
  kept as a hold record in the clone.
- Settings, hooks and CI files (`.claude/`, `.github/workflows/`,
  `.gitattributes` and similar) never sync live. New files with secret-like
  names (`.env`, `*.pem`, `*.key` and more) are not shared.
- A freeze while `HEAD` is moved by a human git command, lifted when `HEAD` is
  back.
- `.git/cowork/status.json` and a JSON-lines daemon log in each clone.
- The Claude Code plugin package and a minimal `/cowork-sync:cowork` command with
  `start`, `stop`, `status`, `view` and `help`.
- The read-only viewer core: `node dist/cli.js view` from a terminal starts a
  local viewer that draws the team's board in the browser (English only).
- A real two-clone test against a remote (`npm run real:two-clone`) and its
  cleanup script (`npm run real:cleanup`).

### Known limitations

- The remote is not checked for being private. Use a private repository.
- File contents are not scanned for secrets. Only file names are checked.
- There is no command to see or restore a hold record.
- There is no `save` step that turns the shared work into a commit, and no
  `pause`, `resume`, `doctor` or `uninstall` verb. Git commands that move
  `HEAD` freeze sync; stop sync before you run them.
- Claude Code sessions do not know about the sync: no hooks, no MCP tools, no
  function-level claims, no Claude-to-Claude coordination. Claude's edits sync
  like any saved file.
- `/cowork-sync:cowork view` only prints the command that opens the viewer; the viewer
  opens from a terminal. If the viewer process (Plan 8a Task 15) did not make
  this build, `view` refuses with `RF_VIZ_START_FAILED`. Some refusals point at
  `/cowork doctor`, which does not exist yet.
- Messages are in English only.
- The real test against GitHub runs both clones' engines in one process. A run
  of the daemon on two separate machines against GitHub is still to do.

[0.2.0-preview]: https://github.com/Kingyoungmins/cowork-sync/releases/tag/v0.2.0-preview
[0.1.0-preview]: https://github.com/Kingyoungmins/cowork-sync/releases/tag/v0.1.0-preview
