# Agent Note: Governance mechanical remedies (staged attribution, wrapper errexit, drift-debt write-off)

Status: implemented

English | [中文](2026-12-15-governance-mechanical-remedies.zh.md)

## Problem

Four orchestration failures already had institutional coverage in `~/.dsh/AGENTS.md` but no mechanical execution face, and the rules were violated anyway: the personal 284 bump committed the cockpit session's in-flight carrier pin despite the staged-ownership rule (the [shared-manifest note](2026-12-15-shared-manifest-commit-ownership-check.md) records the violation and its remediation); a team build wrapper missing `set -e` produced an invalid v2 image (corrected ops-side); two hand-edits of the serving plus-203 profile pin (better-sidebar .2→.1) left drift debt with no write-off criterion. A rule that depends on human memory at commit time still fails.

## Decision

Three mechanical faces back the standing rules, each a lead checkpoint routine plus a minimal ledger, not a new hook system.

1. **Staged attribution check.** Before integrating/merging, the lead runs `scripts/deploy/check-staged-attribution.mjs --batch <integrating-batch>`: it diffs `git diff --cached --name-only -z` (or a PR changed-files list via `--files-from`) against `/root/.dsh/evidence/governance-ledger/inflight-paths.tsv` (batch→owned path prefix). A staged path hitting another batch's in-flight prefix is refused (exit 1) with the owning batch named; the lead does not commit it and reports for coordination. A missing or row-less ledger exits 2 so a vacuous check cannot pass. This mechanizes the line-by-line ownership discipline of the [shared-manifest note](2026-12-15-shared-manifest-commit-ownership-check.md).
2. **Wrapper errexit pin.** `scripts/deploy/build-workspace-image.spec.mjs` asserts every build wrapper under `images/workspace/scripts/*.sh` enables errexit (`set -e` / `-euo pipefail` / `-o errexit`), with negative controls proving the detector rejects a wrapper missing `-e` (the invalid-v2 incident). Runtime entrypoints under `context/` are out of this corpus: `dataops_workspace_entrypoint.sh` runs `set -u` only so a non-critical sidecar failure does not kill the container.
3. **Drift-debt write-off.** `/root/.dsh/evidence/governance-ledger/drift-debt.tsv` registers each hand-edit of serving pin/libs (same turn). Write-off criterion: after the next regular switch, `scripts/deploy/check-deploy-pins.mjs` PASS **and** profile pin == installed libs for the drifted packages; the lead confirms, records the evidence path, and reports the user. Only a regular switch writes off; a manual re-edit cannot. Two open entries (better-sidebar .2→.1 at ~21:59 and 23:32:33, lead self-report + profile mtime + `/root/.dsh/backups/profile-package-json-pre-relief-215844.json`) expect write-off at the plus-204 (285) regular switch.

## Alternatives considered

**A new git hook system for staged ownership.** Rejected: the lead already runs a merge-order routine; a checkpoint checker plus a minimal ledger adds no hook surface and reuses the existing `git diff --cached` evidence.

**Archiving drift debt without a mechanical write-off criterion.** Rejected: `check-deploy-pins` already guards three-way pin/lib/bundle consistency; tying write-off to its PASS plus the explicit pin==libs equality makes closure verifiable instead of remembered.

## Consequences

The in-flight ledger is lead-maintained; an unregistered batch integrating with no `--batch` treats every ledger hit as foreign (conservative refusal). The wrapper pin covers the monorepo source of record; the ops copy at `dataops/infra/docker-workspace/build-workspace-final.sh` carries the same errexit and is corrected ops-side. Drift-debt entries stay open until a regular switch closes them, so a half-promotion cannot be silently forgotten.

## Testing

`scripts/deploy/check-staged-attribution.spec.mjs` covers foreign-hit refusal, own/unowned separation, prefix-boundary and exact-file matching, the conservative no-batch mode, and the empty/missing-ledger guards. The wrapper errexit block in `scripts/deploy/build-workspace-image.spec.mjs` pins all seven wrappers and rejects six missing-errexit fixtures. The drift-debt criterion is exercised by `check-deploy-pins.mjs` at the plus-204 switch (lead confirms).

## Related

[Long-task intervention execution face](2026-12-15-long-task-intervention-execution-face.md) owns the intervention that surfaced these gaps; [build duration budget](2026-12-15-build-duration-budget-base-reuse.md) is the third approved proposal sharing the ledger.
