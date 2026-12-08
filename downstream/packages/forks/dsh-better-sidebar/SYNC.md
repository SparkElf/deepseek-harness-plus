# Syncing `@sparkelf/dsh-better-sidebar`

- Upstream: `omdsh-dev/DSH-better-sidebar`, tag `v0.33.0` (commit `0f4b87c4`),
  synced 2026-12-09 via three-way merge; published as `0.33.0-sparkelf.1`.
- The monorepo tree is the authoritative fork source. GitHub
  `SparkElf/DSH-better-sidebar` main stops at `0.30.1-sparkelf.21` and is NOT
  the sync source; `.23`–`.25` were published from this tree.
- Sync steps (the 0.33.0 precedent):
  1. Clone upstream into a scratch dir; branch at the previous upstream base
     tag (`v0.30.1`).
  2. Overlay this tree's tracked files as the "ours" commit; merge the new
     upstream tag.
  3. Resolve conflicts: retire sparkelf fences upstream superseded (the admit
     fence, the team dual-host adapter); keep sparkelf features (KB save-events,
     sandbox confirm dialog, null-path guard, reveal bus, tab menu, host-only
     inheritance split, degraded live route).
  4. Copy the merged tree back into a dedicated worktree: exclude
     `.git`/`.github`/`node_modules`/`lib`/lockfiles/`README_ZH.md`, reconcile
     upstream deletions, rebuild `README.zh.md` from upstream `README_ZH.md`
     plus the monorepo nav line and evidence-archive screenshot paths.
  5. Update `upstream.json`, the version triple (package.json / dsh.plugin.json /
     SIDEBAR_SERVICE_VERSION) and both CHANGELOGs; run gates (typecheck, focused
     tests, build) in the worktree; publish with `--tag sparkelf` and open the
     pin PR.
- Do not copy `lib/`, `node_modules/`, `pnpm-lock.yaml`, or `pnpm-workspace.yaml`.