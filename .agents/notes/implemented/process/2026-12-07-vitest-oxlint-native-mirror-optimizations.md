# Agent Note: Optimize Vitest resolution, native/notices caching, deploy mirror reuse, and host lint guards

Status: implemented

English | [中文](2026-12-07-vitest-oxlint-native-mirror-optimizations.zh.md)

## Problem

Routine local test, hook, native addon build, and mirror deployment workflows repeated expensive setup work unnecessarily and risked host saturation when heavy type-aware lint ran alongside concurrent typechecks.

1. Every Vitest configuration loaded the external `vite-tsconfig-paths` plugin instead of Vite 8's built-in `resolve.tsconfigPaths: true` option, adding an extra external plugin dependency and startup resolution overhead.
2. Two detached-descendant sampler tests in [run-gates.spec.ts](../../../../scripts/run-gates.spec.ts) waited on `runGate()`'s hard-coded 2,000 ms sample interval and 4,000 ms escalation delay, accounting for roughly 20 seconds of a single test file.
3. [native/system/scripts/build.ts](../../../../native/system/scripts/build.ts) invoked `cc` / `musl-gcc` unconditionally on every `pnpm run test`, `pnpm run build`, or `build:native-system` run even when inputs and binaries were unchanged.
4. The `pre-commit` `third-party notices (staged)` hook in [lefthook.yml](../../../../lefthook.yml) ran full Rollup/Rolldown and Vite browser graph resolution (`render()`) on every `packages/*/*/src/**` or `apps/*/src/**` edit, costing ~10–12 seconds even when no import, export, asset link, or manifest changed.
5. [dsh-plus-mirror](../../../../scripts/deploy/dsh-plus-mirror) lacked verified base reuse across consecutive builds sharing the same upstream tag and source patch set, while [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) routed full-repo `oxlint` invocations into `--light` without Rust thread caps or local full-lint protection. Empirically benchmarking `oxlint@1.96.0` with `tsrs@7.1.0-beta.tsrs5` (`tsrs --lint headless`) showed 11 threads, 3.39 GiB `tsrs` RSS (+ 1.04 GiB `oxlint`), and hangs/timeouts locally, whereas local dev already gets fast syntax feedback via `.oxlintrc.staged.json`, `tsrs` incremental typecheck, and GitHub PR CI for full type-aware lint.

## Decision

1. **Switch Vitest configurations to Vite 8 native `resolve.tsconfigPaths: true`.** All eight Vitest configs drop `vite-tsconfig-paths`, `package.json` removes `vite-tsconfig-paths`, `THIRD_PARTY_NOTICES.md` is regenerated, and documentation references (`tsconfig.base.json`, [development.md](../../../../docs/development.md), [testing.md](../../../../docs/testing.md)) are updated within doc word budgets.
2. **Parameterize `runGate()` timing intervals for deterministic tests.** [run-gates.ts](../../../../scripts/run-gates.ts) exports `RunGateTimings` (`sampleIntervalMs`, `escalationDelayMs`, `quiescenceTimeoutMs`) as an optional parameter defaulting to production values; the two sampler tests in [run-gates.spec.ts](../../../../scripts/run-gates.spec.ts) pass tightened sub-second intervals, cutting the file runtime cleanly.
3. **Cache native addon builds by content SHA-256.** [native/system/scripts/build.ts](../../../../native/system/scripts/build.ts) writes atomic JSON stamps in `.release/native-stamps/` hashing the build script, `prebuilds.json`, C source, Node-API header directory, compiler `--version` signature, target flags, and built output binary bytes, skipping compilation when valid unless `--force` is passed.
4. **Add `--staged` fast-path to third-party notice generation.** [gen-third-party-notices.ts](../../../../scripts/gen-third-party-notices.ts) exports `shouldRegenerateNoticesForStaged` and `hasNoticeEdgeInDiff`, skipping `render()` when all staged changes are non-deletion additions/modifications inside `packages/<group>/<pkg>/src/` or `apps/<app>/src/` whose unified-0 staged diff contains no import, export, require, asset tag, CSS `@import`, or block-comment fence changes. Full `--check` and `gen-third-party-notices.spec.ts` verification remain unchanged.
5. **Add verified mirror base reuse, host lint guards, and `pre-push` `tsrs` lock-in.** [dsh-plus-mirror](../../../../scripts/deploy/dsh-plus-mirror) records `.dsh-mirror-base.json` (`tagCommit`, `nodeAbi`, `buildScriptSha256`, `patchSetSha256`, `baseSignature`) and supports `--reuse-from <mirror>` (cloning base artifacts excluding `./profiles` before re-running all profile, relink, state-carry, exemption, and shadow-repair steps, and refusing any mismatch). [dsh-wt-setup](../../../../scripts/deploy/dsh-wt-setup) also accepts a positional worktree path. [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) bounds `RAYON_NUM_THREADS` / `TOKIO_WORKER_THREADS` to 4, moves non-staged `oxlint` out of `--light` into `--heavy`, disables local lint entirely unless `CI=true` (the `DSH_ALLOW_LOCAL_LINT` escape was removed by the [lint and compiler gate coverage](2026-12-07-lint-tsc-resource-gate-coverage.md) decision), and disables local `typescript6`/`typescript7` fallback unless `DSH_ALLOW_LOCAL_TS6=1`/`TS7=1`. [dsh-lefthook-wrapper](../../../../scripts/deploy/dsh-lefthook-wrapper) locks `DSH_TYPESCRIPT_COMPILER=tsrs` and serializes `pre-push` typechecks through `serial-heavy.sh --heavy`.

## Alternatives considered

- **Upgrade repository CI lint to `oxlint >= 1.92` (`tsrs-lint`) immediately.** Tested empirically with `oxlint@1.96.0` + `tsrs@7.1.0-beta.tsrs5` on WSL2 and declined: `tsrs --lint headless` spawned 11 threads, consumed 3.39 GiB RSS (+ 1.04 GiB `oxlint`), and failed to finish within 30s on `scripts/` alone or within 90s+ on the full repo. The repository keeps `oxlint@1.81.0` + `oxlint-tsgolint@7.0.2001` and retains the [verify-typescript-compiler.ts](../../../../scripts/verify-typescript-compiler.ts) guard until a future `tsrs-lint` release proves fast and stable.
- **Remove `lint (staged)` from `lefthook.yml`.** Initially declined here because [oxlint-contract.spec.ts](../../../../scripts/oxlint-contract.spec.ts) enforced the staged hook (`typeAware: false`, no TypeScript program loaded); the user later ordered local lint banned outright, so the hook is removed and the contract spec asserts its absence ([lint and compiler gate coverage](2026-12-07-lint-tsc-resource-gate-coverage.md)).

## Consequences

- `vite-tsconfig-paths` is no longer required by Vitest or declared in `package.json`.
- Repeated `pnpm run build:native-system` runs skip `cc` when inputs and artifacts match, while `--force` forces a full rebuild.
- Most routine `pre-commit` edits inside `src/` skip the browser graph bundle walk without losing soundness on import/export/manifest changes.
- Multi-worktree hosts using [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) prevent accidental local full-lint stalls while keeping GitHub PR CI coverage intact, and mirror builds on the same tag/patches can skip the upstream extract/build phase safely via `--reuse-from`.
