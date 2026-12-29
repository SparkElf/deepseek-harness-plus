# Syncing `@sparkelf/dsh-better-sidebar`

- Upstream: `omdsh-dev/DSH-better-sidebar`, tag `v0.37.0` (commit `ede7f7dc2fe9ea822af932f53b7f925e0de3c03d`),
  synced 2026-12-29 via three-way merge; published as `0.37.0-sparkelf.1`.
- Previous sync line: upstream `v0.35.1` (commit `4306b053bee98a5e6c5ea6285a4d697adea4f28d`), fork version
  `0.35.2-sparkelf.4` (published as `0.35.2-sparkelf.3`, `.4` is the local unreleased fork state merged here).
- The monorepo tree is the authoritative fork source. GitHub
  `SparkElf/DSH-better-sidebar` main stops at `0.30.1-sparkelf.21` and is NOT
  the sync source; `.23`–`.25` and `.33`–`.35` were published from this tree.
- Upstream v0.35.1 → v0.37.0 was another large release: DSH 0.4.0-rc.1
  baseline (engines/peers/Node/schemastery), kebab-case file naming across
  `src/client/`, markdown live preview + font stepper, touch long-press tree
  menu, OS share-sheet downloads, `subagents.live` fold cache, natural numeric
  file-tree name ordering, realpath canonicalization for host open/reveal,
  changelog fragment tooling and antfu ESLint config.
- Sync steps (the 0.33.0 / 0.35.1 precedent):
  1. Clone upstream into a scratch dir; check out base tag `v0.35.1`.
  2. Overlay this tree's tracked files as the "ours" commit; merge `v0.37.0`.
  3. Resolve conflicts: keep sparkelf features (KB save-events, HTML sandbox
     confirm dialog + opaque blob frame, null-path guards, reveal bus +
     revealInExplorer + tree selection/scroll, native tab menu, TabBar
     copy/download rows, file-tree mtime/size/sort/filter/extraMenuItems +
     hideRoot/selectionBar/dirLabel, subagents.live degraded 200, sidebar_open
     default on, BottomToggle More-menu entry, explorerTime style, large HTML
     rendered preview); adopt upstream kebab-case paths and new features
     (markdown live mode, touch menu, share-sheet download, fold cache,
     natural name order, realpath open-in-app), drop upstream-only `.github`,
     `README_ZH.md` and lockfiles.
  4. Copy the merged tree back into the monorepo worktree (exclude `.git`,
     `node_modules`, `lib`, upstream `README_ZH.md`, lockfiles), reconcile
     upstream deletions, rebuild `README.zh.md` from upstream `README_ZH.md`
     plus the monorepo nav line, update `upstream.json`, version (`package.json`
     + `SIDEBAR_SERVICE_VERSION`; upstream removed `dsh.plugin.json`),
     `README.i18n.yaml` and both CHANGELOGs.
  5. Keep six compatibility re-export files under `src/client/` for
     knowledge-base's source imports (FileTree, file-icons, file-tree-sort,
     reference-in-chat, resource-address, upload); `FileTree.tsx` now points at
     `./explorer/file-tree.tsx`.
  6. Run gates (typecheck, tests, build) in the worktree; publish with
     `--tag sparkelf` (via `scripts/release/plugins/publish-package.mjs`) and
     open the pin PR.
- Do not copy `lib/`, `node_modules/`, `pnpm-lock.yaml`, or `pnpm-workspace.yaml` from upstream.
- Known follow-up for the pin PR: `package.json` now carries upstream's new
  ESLint devDependencies (`@antfu/eslint-config`, `@eslint-react/eslint-plugin`,
  `eslint-plugin-react-refresh`) and drops the old lint stack; the monorepo
  `pnpm-lock.yaml` importer entry for this fork still needs regeneration
  (not modified in the merge worktree per scope).
