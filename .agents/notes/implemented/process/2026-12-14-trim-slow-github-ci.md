# Agent Note: Trim slow pull-request CI workflows

Status: implemented

English | [中文](2026-12-14-trim-slow-github-ci.zh.md)

## Problem

After [bump-only skip filters](2026-12-12-ci-bump-only-skip-filters.md), ordinary pull requests still triggered heavy upstream-oriented workflows (~6 minutes wall time and ~15+ runner-minutes per pull request, plus duplicate runs after every merge to `master`). Observed timings on pull request #947 (`Release (dsh)`, `CI`, `Release (vendor)`):

- `Release (dsh) / Dependency layout` took **6m04s (`364.0s`)**, spending `4m29s` (`269.13s`) inside `verify-npm-install-layout` simulating npm publish resolution across 380 `@deepseek-ai/*` official packages even though this Plus fork source-links `@deepseek-ai/*` instead of republishing them.
- `Release (dsh) / Pack npm tarballs` took **3m19s (`199.0s`)** building and packing 380 official tarballs plus vendor and Landlock tarballs on every non-bump pull request and every `master` push, while `Release (vendor) / Pack npm tarballs` added another **1m51s (`111.0s`)**.
- `CI / contract gates` took **3m33s (`213.0s`)**, including ~40s of cold `pnpm install --frozen-lockfile` (`actions/cache/restore@v4` without any cache-saving job) and `143.96s` compiling multiple full TypeScript programs across 17 repository audit scripts.
- `CI / declarations` (`declarations base` `20.0s`, `declarations (before)` `87.0s`, `declarations (after)` `89.0s`, `declarations verdict` `70.0s`) ran across four runners without pnpm store caching.
- Five upstream-only workflows (`build-preview-cloudflare.yml`, `issue-lifecycle.yml`, `issue-policy.yml`, `weighted-approval.yml`, `weighted-approval-review-event.yml`) ran skipped, no-op, or `startup_failure` jobs on every pull request or review event.

## Decision

1. **Delete the five dead/upstream-only workflows and preview-workflow clutter**: removed `build-preview-cloudflare.yml` (plus `.github/preview-sizing/` and `scripts/preview-workflow.spec.ts`), `issue-lifecycle.yml`, `issue-policy.yml`, `weighted-approval.yml`, and `weighted-approval-review-event.yml`.
2. **Switch `release.yml` (`Release (dsh)`) and `release-vendor.yml` (`Release (vendor)`) to `workflow_dispatch:` only**: removed `pull_request` and `push: branches: [master]` triggers and their `pr-scope` wrapper jobs while leaving manual release rehearsal dispatches intact. Manual publishing workflows (`release-publish.yml`, `release-publish-plus.yml`, `release-vendor-publish.yml`) already repack fresh tarballs on dispatch.
3. **Replace the heavy `CI` workflow with a single fast `checks` job (`pr-scope` + `checks`)**: removed the four-runner `declarations*` chain and the slow `check:ci:contracts` PR step (keeping `pnpm run check:ci:contracts` locally in [run-gates.ts](../../../../scripts/run-gates.ts)). Enabled read-write pnpm store caching with `actions/cache@v4` in `.github/workflows/ci.yml` and scoped PR checks to Plus governance (`pnpm run verify:plus-governance`), workspace dependency policy (`pnpm run verify-package-dependencies`), and focused `tsrs` typechecking ([typecheck-changed.ts](../../../../scripts/typecheck-changed.ts)).
4. Updated [scripts/ci-pr-scope.spec.ts](../../../../scripts/ci-pr-scope.spec.ts), [scripts/ci-pr-scope.mjs](../../../../scripts/ci-pr-scope.mjs), and [.github/AGENTS.md](../../../../.github/AGENTS.md) to match the streamlined workflow layout.

## Alternatives considered

**Keep `check:ci:contracts` with cache fixes.** Rejected: even with a cached pnpm store, `check:ci:contracts` itself spent `143.96s` spawning full TypeScript program scans on every code pull request. Contributors retain `pnpm run check:ci:contracts` for local runs.

**Delete `release.yml` and `release-vendor.yml` completely.** Rejected: keeping them as manual `workflow_dispatch` triggers preserves on-demand release packaging tests and avoids churn across existing documentation and script specs that reference those filenames.

## Consequences

Pull requests run only `PR scope` and (unless bump-only) a single `Checks` job with read-write pnpm store caching, eliminating `Dependency layout` (6m04s), `Pack npm tarballs` (3m19s + 1m51s), the `declarations` chain, post-merge `master` pack runs, and the five upstream noise/failure workflows. Noticeable tradeoffs: full `.d.ts` API diff checks (`compare-declarations.ts`) and the 17 upstream repository audit scripts (`check:ci:contracts`) are no longer run automatically on every GitHub PR and remain manual/local checks when needed.
