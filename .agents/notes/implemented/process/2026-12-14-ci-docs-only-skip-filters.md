# Agent Note: CI docs-only skip filters

Status: implemented

English | [中文](2026-12-14-ci-docs-only-skip-filters.zh.md)

## Problem

After the [single-job Checks trim](2026-12-14-trim-slow-github-ci.md) (#953), every non-bump pull request still runs `verify-package-dependencies` (a full manifest policy sweep) and `typecheck-changed.ts`. A documentation/spec/Note-only change touches no manifest, so the dependency sweep re-verifies unchanged policy; and `typecheck-changed` classifies a `scripts/*.spec.ts` change as infrastructure, forcing the full repository typecheck on a spec-only PR. The [bump-only filter](2026-12-12-ci-bump-only-skip-filters.md) skips Checks entirely for manifest/lock/Note bumps but does not cover docs/spec changes.

## Decision

The `pr-scope` classifier publishes a third output, `docs-only`, from a mechanical whitelist: `docs/**`, `website/**`, `.agents/notes/**`, root `*.md`, and `*.spec.*` / `*.test.*` files (ts/tsx/mts/cts/js/jsx/mjs/cjs). `vendor/**` and `downstream/**` spec files are excluded (they ride the vendor sync procedure and the plus-line release). No label asserts docs-only; `base-upgrade` always wins; an empty diff is not docs-only.

The Checks job keeps its bump-only job-level skip and its governance step. Two steps gain a step-level skip on docs-only:

- Verify dependency policy (`verify-package-dependencies`): a docs-only set touches no manifest, so the policy it verifies is unchanged.
- Typecheck changed projects (`typecheck-changed.ts`): a docs-only set needs no compiler; this also closes the spec-only-forces-full-typecheck gap, because the step skips before typecheck-changed classifies `scripts/*.spec.ts` as infrastructure.

Each step condition is `needs.pr-scope.outputs.docs-only != 'true'`, which fails open: a failed or skipped classifier leaves the output empty, so both steps run. Plus governance stays on every non-bump PR (it is the Plus composition authenticity gate and cheap).

## Alternatives considered

**Skip the whole Checks job on docs-only.** Rejected: governance is the Plus composition gate and stays; only the two manifest/compiler steps are docs-independent.

**Change typecheck-changed to classify specs as documentation.** Rejected for this batch: that would also drop spec typecheck on pre-push, a broader tradeoff; the step-level CI skip is narrower and leaves pre-push behavior unchanged.

**A docs-only label shortcut.** Rejected: a label cannot prove the diff carries no source (same rationale as `pack-skippable`).

## Consequences

A docs/spec/Note-only PR runs governance plus install only; the dependency sweep and the compiler skip. A spec-only PR no longer forces the full repository typecheck. A source-changing or mixed PR runs every step exactly as before. [scripts/ci-pr-scope.spec.ts](../../../../scripts/ci-pr-scope.spec.ts) pins the whitelist positives/negatives, label precedence, the step-level skip conditions, and fail-open; the introducing PR (mixed diff) is itself the hosted negative control. The bump-only note remains the authority for the bump class; the #953 trim note owns the single-job Checks shape.