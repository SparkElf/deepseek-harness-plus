# Agent Note: Three automated governance checks (staged-change ownership, wrapper error handling, confirming fixes for hand-edited files)

Status: implemented

English | [中文](2026-12-15-governance-mechanical-remedies.zh.md)

## Problem

Four kinds of task-coordination failures already had rules in `~/.dsh/AGENTS.md` but no automated checks, and the rules were still broken: the personal 284 version-bump commit committed the cockpit session's in-flight carrier pin together with the bump, even though the rule for checking who owns staged changes already existed (the [shared-manifest note](2026-12-15-shared-manifest-commit-ownership-check.md) records the violation and its fix); a team build wrapper script missing `set -e` produced an invalid v2 image (corrected on the ops side); two manual edits of the running plus-203 profile pin (better-sidebar .2→.1) left unresolved problems with no criterion for when they count as fixed. A rule that depends on people remembering it at commit time still fails.

## Decision

Three automated checks support the existing rules; each is a routine for the lead at checkpoints plus a minimal record table, not a new hook system.

1. **Staged-change ownership check.** Before integrating or merging, the lead runs `scripts/deploy/check-staged-attribution.mjs --batch <integrating-batch>`: it compares `git diff --cached --name-only -z` (or a PR changed-files list passed via `--files-from`) with `/root/.dsh/evidence/governance-ledger/inflight-paths.tsv` (batch → path prefixes owned by that batch). A staged path that falls under another batch's in-flight prefix is refused (exit 1) and the owning batch is named; the lead does not touch or commit it and reports for coordination. A missing record file or a batch with no ownership rows exits 2, so an empty check cannot pass. This makes the line-by-line ownership rule in the [shared-manifest note](2026-12-15-shared-manifest-commit-ownership-check.md) an automatic check.
2. **Build wrapper scripts must enable errexit.** `scripts/deploy/build-workspace-image.spec.mjs` checks that every build wrapper script under `images/workspace/scripts/*.sh` enables errexit (`set -e` / `-euo pipefail` / `-o errexit`), with counterexample tests proving the checker rejects a wrapper script missing `-e` (the invalid-v2 incident). Runtime entrypoints under `context/` are outside this check: `dataops_workspace_entrypoint.sh` sets only `set -u` so a non-critical sidecar failure does not stop the container.
3. **Confirming fixes for hand-edited running files.** `/root/.dsh/evidence/governance-ledger/drift-debt.tsv` records each manual edit of a running pin/libs entry in the same turn. It counts as fixed when, after the next regular switch, `scripts/deploy/check-deploy-pins.mjs` passes **and** the profile pin equals the installed libs for the affected package; the lead confirms it, records the evidence path, and reports to the user. Only a regular switch can confirm the fix and close the record; another manual edit does not. Two records remain open (better-sidebar .2→.1 at ~21:59 and 23:32:33, with the lead's own report, profile mtime, and `/root/.dsh/backups/profile-package-json-pre-relief-215844.json`) and are expected to close at the plus-204 (285) regular switch.

## Alternatives considered

**A new git hook system for staged-change ownership.** Rejected: the lead already follows a merge-order routine; a checkpoint checker script plus a minimal record table adds no hook mechanism and reuses the existing `git diff --cached` evidence.

**Recording manual-edit problems without a criterion for when they are fixed.** Rejected: `check-deploy-pins` already checks that pin, lib, and bundle agree; making the close condition its pass **and** pin==libs lets us verify at completion that the problem is really fixed instead of relying on memory.

## Consequences

The in-flight path record table is maintained by the lead; an unregistered batch that integrates without `--batch` treats any hit in the record as belonging to another batch (a deliberately cautious refusal). The wrapper requirement covers the authoritative source in the monorepo; the ops copy at `dataops/infra/docker-workspace/build-workspace-final.sh` has the same errexit setting and is corrected on the ops side. Entries stay open until a regular switch closes them, so an upgrade that bumps versions without installing the new packages, running checks, or restarting cannot be silently forgotten.

## Testing

`scripts/deploy/check-staged-attribution.spec.mjs` covers: refusal when a path hits another batch, separate handling of own and unowned paths, path-prefix boundaries and exact-file matching, the cautious mode when no batch is named, and rejection when the record file is empty or missing. The wrapper errexit part of `scripts/deploy/build-workspace-image.spec.mjs` requires all seven wrapper scripts to pass and rejects six test fixtures that lack errexit. The manual-edit fix criterion is exercised by `check-deploy-pins.mjs` at the plus-204 switch (lead confirms).

## Related

[Intervention procedure for a task over 30 minutes](2026-12-15-long-task-intervention-execution-face.md) describes the review that surfaced these gaps; [build duration budget](2026-12-15-build-duration-budget-base-reuse.md) is the third approved proposal that shares the record table.
