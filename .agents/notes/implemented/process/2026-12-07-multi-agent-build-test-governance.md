# Agent Note: Multi-agent build, test, and verification governance

Status: implemented

English | [中文](2026-12-07-multi-agent-build-test-governance.zh.md)

## Problem

Concurrent worktree agents on a `19.5 GiB` Linux host hit multi-hour stalls and memory exhaustion across three bottlenecks:

- A single coarse mutex (`heavy.lock`) forced fast focused tests and single-package builds to queue behind 10-minute full builds and container image tasks, while running them without memory cgroups, swap caps, or V8 heap limits risked starving live services (`3080`) through swap thrashing.
- Local Vitest runs ignored resource tiers (`--light` slots vs `--medium`/`--heavy`), committed `.bak-*` artifacts remained tracked in `scripts/` and the repository root, and [parallelism.spec.ts](../../../../scripts/parallelism.spec.ts) and [run-gates.spec.ts](../../../../scripts/run-gates.spec.ts) drifted behind the local worker budget (`4` and `2` in [parallelism.ts](../../../../scripts/parallelism.ts)).
- Worktree bootstrapping, mandatory post-task UI verification, and screenshot artifact uploads repeatedly ran slow online installs, mutated live services or shared bundles directly, or performed full repository clones.

## Decision

**Keep repository defaults and host wrappers aligned with bounded concurrency and tier-aware test workers.** [parallelism.ts](../../../../scripts/parallelism.ts) adds `localTestWorkerBudget`, which honors positive integer `DSH_LOCAL_TEST_WORKERS` overrides, clamps Vitest defaults to `1` inside `serial-heavy.sh --light` (`DSH_SERIAL_HEAVY_ACTIVE_TIER=light`), and otherwise preserves `LOCAL_TEST_PARALLELISM_CAP` (`2`) while `CI=true` retains Vitest's runner defaults in [vitest.config.ts](../../../../vitest.config.ts). `package.json` `test:focused` and `test:stage-package` pass `--maxWorkers=1` so focused checks fit inside 2 GiB/3 GiB `--light` cgroups, [parallelism.spec.ts](../../../../scripts/parallelism.spec.ts), [run-gates.spec.ts](../../../../scripts/run-gates.spec.ts), and [development.md](../../../../docs/development.md) match current caps, and accidentally committed `.bak-*` copies in `scripts/` and root are removed.

**Version-control the host execution and isolation wrappers in `scripts/deploy/`.** [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) enforces three kernel `flock` tiers (`--light`: 3 slots / 2.5G gate / 1536M heap / `2G:3G` cgroup + `MemorySwapMax=256M`, `--medium`: 2 slots / 4G gate / 3072M heap / `3500M:4500M` + `512M` swap, `--heavy`: 1 slot / 7G gate / 4096M heap / `8G:10G` + `1G` swap) and forces non-CI host TypeScript runs to `tsrs`, refusing local lint and `typescript6`/`typescript7` fallbacks ([lint and compiler gate coverage](2026-12-07-lint-tsc-resource-gate-coverage.md)). [dsh-wt-setup](../../../../scripts/deploy/dsh-wt-setup) initializes per-worktree isolated `--offline --ignore-scripts` dependencies with cached `native/system` prebuilts keyed by manifest hashes instead of cross-directory `node_modules` symlinks. [dsh-verify-3091](../../../../scripts/deploy/dsh-verify-3091) serializes the sole UI verification server under `/root/.dsh/locks/verify-3091.lock`, resets an isolated runtime home per target worktree before booting on `:3091`, exports authenticated `VERIFY_*` environment variables, and tears down cleanly on exit. [dsh-upload-screenshot](../../../../scripts/deploy/dsh-upload-screenshot) writes verification screenshots directly into bare git object trees and pushes to feature branches with `LEFTHOOK=0` while rejecting protected branches. All four tools are registered in [install-deploy-tools.sh](../../../../scripts/deploy/install-deploy-tools.sh) and documented in [scripts/deploy/README.md](../../../../scripts/deploy/README.md), complementing the rebuild and pre-push checks recorded in [the build-chain guard note](../bug-fix/2026-12-07-build-chain-rebuild-prepush-deploy-pin-guards.md).

## Alternatives considered

- **Keep host ops scripts untracked in `$DSH_HOME` only.** Rejected: untracked host scripts drift from the repository record and cannot be audited with `install-deploy-tools.sh --check --mode copy`.
- **Share the main checkout's `node_modules` across worktrees via symlink and copy `.tsbuildinfo`.** Rejected: ext4 hardlinks from pnpm's offline store install quickly without symlinking internal `workspace:*` realpaths across worktrees, whereas cross-worktree `.tsbuildinfo` copies invalidate by path/mtime and symlinked `node_modules` cause Vite/Vitest to read the wrong checkout.
- **Overwrite partial bundle files in place onto a continuously running `:3091` server.** Rejected: concurrent worktree edits leave mixed chunks and stale session/login state across runs; restarting the isolated `:3091` instance under a kernel `flock` guarantees clean per-worktree state.
- **Default host checks to `DSH_TYPESCRIPT_COMPILER=typescript7` on 19.5 GiB WSL.** Rejected: measured full typechecks with `typescript7` peak near `13 GiB` RSS versus `tsrs` (`4.5–7 GiB`), leaving no headroom beside live `3080` and sibling services; named verification tools still start `typescript6` explicitly for subtle edge differences, while selection itself is locked to `tsrs` ([gate coverage](2026-12-07-lint-tsc-resource-gate-coverage.md)).

## Consequences

Focused agent checks run concurrently inside `--light` slots with single-worker Vitest budgets and kernel `flock` auto-release on OOM or `SIGKILL`, while full builds serialize cleanly under `--heavy` without stalling interactive services through unbounded swap thrashing. Deployed host tools stay synchronized with the repository via `install-deploy-tools.sh --check --mode copy`, and worktrees execute isolated offline installs and clean `:3091` screenshot verification without mutating live `:3080` state or cloning the repository.
