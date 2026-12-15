# Deployment scripts

English | [中文](README.zh.md)

These run against a live deployment under the DSH home. They live here as the record of the
procedure; the deployment home holds the copies that execute.

| Script | Purpose |
|---|---|
| `dsh-plus-switch <mirror>` | Move the served release to another mirror. Validates the target before touching the service, records each step in a phase file, and rolls back on failure. |
| `fix-nested-links.mjs --release <dir>` | Restore the per-package dependency links a `pnpm install` inside a release rewrites. Reads the scope checker's own report, so the two cannot disagree about what is missing. |
| `repair-release-links.mjs --release <dir> [--check] [--json]` | Restore every workspace copy's declared dependency links across the release, including the nested installed copies of shipped packages. Refuses when a hard dependency has no source. Runs in `preflight-start.mjs` and `dsh-plus-build`. |
| `migrate-session-v3.mjs [--dry-run]` | Archive a Session's superseded `session.v3.jsonl.zstd` once its v4 log covers every event. |
| `serial-heavy.sh [--light\|--medium\|--heavy] <cmd...>` | Guard concurrent agent builds, tests, and typechecks with kernel `flock` slot locks, `MemAvailable` gates, `NODE_OPTIONS` heap limits, `systemd-run --scope` memory/swap/CPU cgroups, and the host `tsrs` compiler default. Refuses local lint and `typescript6`/`typescript7` fallbacks (CI exempt); `--auto` tiers single-project compiles light, multi-project medium, aggregate programs heavy. Aggregate gates (`doc-sync`/`hygiene`/`check:ci:contracts`/`build:artifacts`/website build and the `run-gates.ts`/`scripts/build.ts`/`website/build.ts` entries) promote explicit `--light`/`--medium` to heavy; the single `heavy.lock` slot serializes them host-wide. ci-contracts aggregates also default `DSH_GATE_CONCURRENCY` to 1 unless the caller sets it. TERM/INT/HUP/EXIT traps kill only the wrapper's own child tree and release its flock slot. Sourcing defines its functions for specs. `dsh-plus-build` re-executes itself under `--heavy` (`DSH_HEAVY_GATED` prevents recursion; CI exempt). |
| `dsh-lefthook-wrapper` | Host `lefthook` shim (`/usr/local/bin/lefthook`): locks `DSH_TYPESCRIPT_COMPILER=tsrs`, caps Rust worker pools, and serializes DSH `pre-push` typechecks through `serial-heavy.sh --heavy`. |
| `dsh-wt-setup [<worktree>] [--repo <worktree>]` | Initialize a git worktree with isolated `--offline --ignore-scripts` `node_modules` and cached `native/system` prebuilts keyed by dependency manifest hashes. |
| `dsh-plus-mirror build --tag <tag> --into <mirror> [--reuse-from <prev>]` | Build a deployable Plus release tree (after checking `.dsh-mirror-base.json`, `--reuse-from` can reuse the same base), apply source patches, create and relink `profiles/plus`, carry patch state, regenerate the profile after carry, and check scope. |
| `registry-frozen-apply.mjs --tarball <plus.tgz> [--edition <name>] [--evidence-out <json>]` | Run a full trial install of the shipped per-edition profile lockfile through the complete `dsh-plus apply` flow in an isolated DSH_HOME mirror: clone the official sourceBase, stage the carrier, run isolated fetch and frozen offline install, check the installation results and deploy pins, then run boot/turn/recovery through the implementation shared with the boot-smoke. Before a real publish, `publish-plus.mjs` requires its passing evidence (`--frozen-apply-evidence`) and no longer asks for a separate boot-smoke evidence; `rehearse-release.mjs` runs it as the `frozen-apply` phase and does not run a separate boot-smoke. |
| `registry-flow-inventory.json` (+ `registry-flow-inventory.spec.ts`) | Summary checklist of six kinds of registry-flow defects: fix commits, test locations, counterexample tests, and source markers. The `frozen-apply` phase runs every test listed in the checklist; the test guarding this checklist fails when a marker, a counterexample case, or the check's call path disappears. |
| `dsh-verify-3091 <worktree> -- <cmd...>` | Acquire `/root/.dsh/locks/verify-3091.lock`, reset isolated runtime state, start a single-worktree target web server on `:3091` for UI screenshot verification, export authenticated `VERIFY_*` environment variables, and tear down on exit. |
| `dsh-upload-screenshot --repo <remote> --branch <name> --file <path>` | Push verification screenshots directly to a remote branch via a temporary bare git object index (`LEFTHOOK=0`), avoiding full-repo clones while rejecting protected branches. |
| `verify-kit/` | Shared UI acceptance harness (`@sparkelf/dsh-verify-kit`, private repo-level tool package): Playwright-style fixtures over ego-browser, one login/boot/shot/assert/flows logic source; the ops home's `/root/.dsh/verify-lib/` shims delegate here. `verify-verify-kit-usage` rejects new ad-hoc acceptance code. See [verify-kit/README.md](verify-kit/README.md). |

## Why the step order matters

A running supervisor rewrites its manifest on every progress phase: `announce()` calls
`writeStatus()`, not only `stop()`. A manifest written before a multi-second acceptance step is
therefore the supervisor's own older copy by the time the reload reads it. Measured: the manifest
named the new mirror, `profile-guard accept` ran for seconds, and the reload adopted the previous
mirror — a promotion that reports success while serving the old release.

The order that holds is `link → accept → manifest → reload → verify`.

The switch also runs itself through `systemd-run` before touching the unit: started from a
session inside the runtime unit, its `systemctl stop` would kill the very process issuing it.

## Why the link fixer exists

A release installs its own graph, and that install rewrites which packages resolve from the
profile. The scope check reports each package whose dependencies stopped resolving; the fixer
restores exactly those links. Skipping it leaves a deployment that starts and then fails every
tool call with `reading 'prepare'`, because the duplicate module instances give two scheduler
Symbols.

## Why the release link gate exists

A profile `pnpm install` reconciles the profile's hoisted graph against the union links that point
into the release sources. When the profile manifest changed since the last install, that reconcile
replaces a union symlink with the registry copy and deletes the linked release directory's own
`node_modules`. Measured 2026-12-07 on a minimal fixture: after the profile manifest gained a
dependency, the re-install deleted `packages/util/values/node_modules` outright; plus-134 needed
1321 workspace links and 17 nested-copy links restored by hand before it could boot.

`fix-nested-links.mjs` restores only what the profile-scope checker names, and the checker walks the
workspace sources, not the installed copies under `node_modules`. `repair-release-links.mjs` walks
both: every workspace package and every nested real-directory copy of a shipped package. It restores
each missing or broken link from the pnpm topology (workspace source, release root, profile, virtual
store) and refuses when a hard dependency of a platform-supported package has no source anywhere.
Peer and optional dependencies are restored when a source exists but never refuse, because
`autoInstallPeers: false` and platform-optional packages leave them legitimately absent.

The gate runs on both mandatory paths: `preflight-start.mjs` before every start, and `dsh-plus-build`
after the root install on a mirror it first proves is not in use. It replaces the retired
`scripts/release/repair-release-links.py`, which skipped the nested copies and never refused.

## Why the registry export carries two spellings

`dsh-plus-build`, `build-personal-release.sh`, and `dsh-plus-mirror` export `DSH_PLUS_REGISTRY` as both `npm_config_registry` and `PNPM_CONFIG_REGISTRY`. pnpm 11 reads settings from `PNPM_CONFIG_*` environment variables and ignores npm's `npm_config_*` spelling; pnpm 10 does the opposite. With only the npm spelling exported, the pinned pnpm 11.28.5 resolves from the user `~/.npmrc` registry instead of the override, which on a mainland host stalls installs on `registry.npmjs.org`. The plus CLI's [`registryOrder`](../../packages/bundle/plus/src/profile.ts) reads `npm_config_registry` from `process.env`, so the npm spelling stays exported. The [registry-env Agent Note](../../.agents/notes/implemented/process/2026-12-11-plus-build-registry-env-spelling.md) records the measured version matrix and the rejected alternatives.

## Why the v3 log is archived

A Session that predates the v3→v4 format migration keeps both generations in one directory. The
persistence layer resolves the highest generation present, so it reads v4 and never re-runs the
migration — the v3 file stays behind carrying syntax v4 refuses (`source.kind: "plugin"`, tool
results without a tool-role message). A read that reaches those rows fails with "format v4 message
requires a producer-owned source kind" while the Session is otherwise healthy, which reads as a
failed run rather than a stale file.

`migrate-session-v3.mjs` moves the orphan aside. It moves rather than deletes, and it refuses any
file whose events the v4 log does not fully contain, so the archive can only hold data the live log
already reproduces.
