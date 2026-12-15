# Syncing `@sparkelf/dsh-better-sidebar`

- Upstream: `omdsh-dev/DSH-better-sidebar`, tag `v0.35.1` (commit `4306b053bee98a5e6c5ea6285a4d697adea4f28d`),
  synced 2026-12-15 via three-way merge; published as `0.35.1-sparkelf.1`; 0.35.2-sparkelf.1 republishes the real scoped package row name for DSH 0.3.0-rc.2 client-module resolution.
- The monorepo tree is the authoritative fork source. GitHub
  `SparkElf/DSH-better-sidebar` main stops at `0.30.1-sparkelf.21` and is NOT
  the sync source; `.23`–`.25` and `.33`–`.35` were published from this tree.
- Upstream v0.33.0 → v0.35.1 was a large refactor: sources moved to
  `src/shared`, `src/host`, `src/client/<domain>`; the plugin's own side-chat
  backend was retired in favour of the official
  `@deepseek-ai/dsh-client-ui-sidechat` plugin; Clues and Timeline were added;
  UI kit and stylesheets were unified; DSH 0.3.0 became the baseline.
- Sync steps (the 0.33.0 precedent):
  1. Clone upstream into a scratch dir; check out base tag `v0.33.0`.
  2. Overlay this tree's tracked files as the "ours" commit; merge `v0.35.1`.
  3. Resolve conflicts: retire fork fences upstream superseded (self-built
     sidechat backend, `sidechat-inheritance` host split, `dsh.plugin.json`
     registry manifest, third-party locale overlay); keep sparkelf features
     (KB save-events, HTML sandbox confirm dialog + opaque blob frame,
     null-path guards, reveal bus, native tab menu, TabBar copy/download rows,
     file-tree mtime/size/sort/filter/extraMenuItems, subagents.live degraded
     200).
  4. Copy the merged tree back into the monorepo worktree (exclude `.git`,
     `.github`, `node_modules`, `lib`, upstream `README_ZH.md`, lockfiles),
     reconcile upstream deletions, rebuild `README.zh.md` from upstream
     `README_ZH.md` plus the monorepo nav line, update `upstream.json`,
     version (`package.json` + `SIDEBAR_SERVICE_VERSION`; upstream removed
     `dsh.plugin.json`) and both CHANGELOGs.
  5. Add six compatibility re-export files under `src/client/` for
     knowledge-base's source imports (FileTree, file-icons, file-tree-sort,
     reference-in-chat, resource-address, upload).
  6. Run gates (typecheck, focused tests, build) in the worktree; publish with
     `--tag sparkelf` (via `scripts/release/plugins/publish-package.mjs`) and
     open the pin PR.
- Do not copy `lib/`, `node_modules/`, `pnpm-lock.yaml`, or `pnpm-workspace.yaml` from upstream.
