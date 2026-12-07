# Agent Note: Disable whole-repo type-aware lint in CI by default

Status: implemented

English | [中文](2026-12-07-disable-ci-repo-type-aware-lint.zh.md)

## Problem

[Lint and compiler resource-gate coverage](2026-12-07-lint-tsc-resource-gate-coverage.md) locked out local lint with no escape while still running whole-repo type-aware Oxlint (`tsgolint`) in GitHub CI gates (`check:ci`, `check:ci:linux-primary`, `check:ci:lint:contracts-ready`, and `pnpm run lint`). On this codebase, whole-repo type-aware lint across all packages regularly stalls or burns CI runner budget during release and PR validation without adding signal beyond strict `tsrs` typechecking, documentation code-block typechecking, and focused tests. Meanwhile, isolated contract probe suites in [oxlint-contract.spec.ts](../../../../scripts/oxlint-contract.spec.ts) still need to exercise [run-oxlint.ts](../../../../scripts/run-oxlint.ts) with temporary `.oxlintrc.contract-*.json` configs and `.oxlintrc.staged.json` under `CI=true`.

## Decision

**Disable whole-repo type-aware lint in CI by default while keeping the strict non-CI local ban.** [run-oxlint.ts](../../../../scripts/run-oxlint.ts) exports `ALLOW_TYPE_AWARE_LINT_ENV` (`DSH_ALLOW_TYPE_AWARE_LINT`), continues to refuse every non-CI invocation regardless of environment overrides, and now also exits 2 in `CI=true` unless `DSH_ALLOW_TYPE_AWARE_LINT=1` or the explicit `--config` points to `.oxlintrc.staged.json` or an isolated `.oxlintrc.contract-*.json` probe config.

**Omit the whole-repo lint step from default CI gates.** In [run-gates.ts](../../../../scripts/run-gates.ts), `ci-lint-contracts-ready` prepares `host-contracts` and runs `lint` only when `DSH_ALLOW_TYPE_AWARE_LINT=1`, and `ciPrimaryGates()` includes the `lint` gate and its dependency in `ciBuildGate` only when `DSH_ALLOW_TYPE_AWARE_LINT=1` (default CI primary runs require `typecheck` and `doc-typecheck` without waiting on whole-repo lint). Obsolete `DSH_OXLINT_THREADS` settings are removed from [ci-master.yml](../../../../.github/workflows/ci-master.yml) and [ci.yml](../../../../.github/workflows/ci.yml).

## Alternatives considered

- **Remove `scripts/run-oxlint.ts` and Oxlint integration completely.** Rejected: contract tests still verify Oxlint configuration invariants and preserved syntax linting without type-aware overhead, and keeping an explicit `CI=true DSH_ALLOW_TYPE_AWARE_LINT=1` opt-in preserves targeted CI runs without editing workflows.
- **Allow `DSH_ALLOW_TYPE_AWARE_LINT=1` locally too.** Rejected: preserves the strict non-CI local lint ban established after the host freeze incident so local runs remain protected with no override.

## Consequences

Default PR and release CI pipelines skip whole-repo type-aware lint while keeping `tsrs` typecheck, `doc-typecheck`, unit tests, build, and verification gates intact. Running `pnpm run lint` directly exits 2 both locally and in CI unless `CI=true` and `DSH_ALLOW_TYPE_AWARE_LINT=1` are set together; [scripts/AGENTS.md](../../../../scripts/AGENTS.md), [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh), and [development documentation](../../../../docs/development.md) reflect this default, and the CI-lint-active clause of [Lint and compiler resource-gate coverage](2026-12-07-lint-tsc-resource-gate-coverage.md) is superseded.
