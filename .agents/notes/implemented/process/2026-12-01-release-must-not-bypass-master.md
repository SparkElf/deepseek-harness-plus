# Agent Note: Release must not bypass master: source-base sync governance

Status: implemented

English | [中文](2026-12-01-release-must-not-bypass-master.zh.md)

## Problem

The plus-123 deployment ran official base 0.2.3 while the fork's committed official source stayed at 0.1.6. The bundle pin (`dshPlus.runtime.version`) had been bumped to 0.2.3 without refreshing the fork's official package source, and the release builds official packages from the registry per the pin — so the release shipped code master did not contain. No merge prompt appeared because the fork's remote was equally stale; the new base existed only in the release build's upstream reference.

## Decision

- Added a source-base sync check to `scripts/verify-plus-governance.ts`: every non-private `@deepseek-ai/` package checked out under `packages/` must equal `dshPlus.runtime.version`; otherwise the gate fails with the stale list. This makes a divergent release fail before it ships.
- Codified the ordering in `dsh-base-upgrade` and `dsh-promote-deployment`: refresh master's official source to the new base and commit FIRST, prove the gate green, THEN build/release.
- The gate is intentionally red on a stale tree; that red is the block signal, not a warning to ignore.

## Alternatives considered

**A warning on a stale tree.** Rejected: the gate is intentionally red on a stale tree; the red is the block signal, not a warning to ignore. A release that ships code master does not contain must fail before it ships.

**Rely on the base-upgrade merge prompt.** Rejected: no prompt appeared because the fork's remote was equally stale; the new base existed only in the release build's upstream reference.

## Consequences

- Aligning master to 0.2.3 is a session-subsystem base upgrade (core/session v3→v4, new v3-to-v4 and persistence-sqlite packages, catalog exports, p-limit, locale), not a two-package copy; it is a separate authorized task.
- The worker cold-read offload remains a deployment patch on the current base until that alignment lands.
