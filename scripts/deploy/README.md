# Deployment scripts

English | [中文](README.zh.md)

These run against a live deployment under the DSH home. They live here as the record of the
procedure; the deployment home holds the copies that execute.

| Script | Purpose |
|---|---|
| `dsh-plus-switch <mirror>` | Move the served release to another mirror. Validates the target before touching the service, records each step in a phase file, and rolls back on failure. |
| `fix-nested-links.mjs --release <dir>` | Restore the per-package dependency links a `pnpm install` inside a release rewrites. Reads the scope checker's own report, so the two cannot disagree about what is missing. |
| `migrate-session-v3.mjs [--dry-run]` | Archive a Session's superseded `session.v3.jsonl.zstd` once its v4 log covers every event. |
| `serial-heavy.sh [--light\|--medium\|--heavy] <cmd...>` | Guard concurrent agent builds, tests, and typechecks with kernel `flock` slot locks, `MemAvailable` gates, `NODE_OPTIONS` heap limits, `systemd-run --scope` memory/swap/CPU cgroups, and the host `tsrs` compiler default. Refuses local lint and `typescript6`/`typescript7` fallbacks (CI exempt); `--auto` tiers single-project compiles light, multi-project medium, aggregate programs heavy. Sourcing defines its functions for specs. |
| `dsh-lefthook-wrapper` | Host `lefthook` shim (`/usr/local/bin/lefthook`): locks `DSH_TYPESCRIPT_COMPILER=tsrs`, caps Rust worker pools, and serializes DSH `pre-push` typechecks through `serial-heavy.sh --heavy`. |
| `dsh-wt-setup [<worktree>] [--repo <worktree>]` | Initialize a git worktree with isolated `--offline --ignore-scripts` `node_modules` and cached `native/system` prebuilts keyed by dependency manifest hashes. |
| `dsh-plus-mirror build --tag <tag> --into <mirror> [--reuse-from <prev>]` | Build a deployable Plus release tree (with optional `--reuse-from` verified base cloning via `.dsh-mirror-base.json`), apply source patches, create and relink `profiles/plus`, carry patch state, and check scope. |
| `dsh-verify-3091 <worktree> -- <cmd...>` | Acquire `/root/.dsh/locks/verify-3091.lock`, reset isolated runtime state, start a single-worktree target web server on `:3091` for UI screenshot verification, export authenticated `VERIFY_*` environment variables, and tear down on exit. |
| `dsh-upload-screenshot --repo <remote> --branch <name> --file <path>` | Push verification screenshots directly to a remote branch via a temporary bare git object index (`LEFTHOOK=0`), avoiding full-repo clones while rejecting protected branches. |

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
