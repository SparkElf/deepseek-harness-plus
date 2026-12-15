# Agent Note: Build duration budget and required reuse when the base has not changed

Status: implemented

English | [中文](2026-12-15-build-duration-budget-base-reuse.zh.md)

## Problem

User order (2026-12-15): the base has not changed, so a build should take no more than half an hour; over that is a problem and the build process must be governed. The 9-hour registry-align task's personal `build:official` took only 107s — the slowness was the repeated defect cycle (3–4 hours waiting for the next production release to expose the next problem), three VM crash retries, waiting for the heavy resource slot, and repeated publish runs; all of these are governable items, not the compile itself. Reusing an unchanged base already existed (`dsh-plus-mirror build --reuse-from`) but was optional, so an unforced full rebuild could redo archive, patch replay, tsc, and build for nothing.

## Decision

- **Duration budgets.** personal-mirror ≤1800s (30 minutes), team-image ≤2700s (45 minutes, including VM compile). Over budget → stop before publish/switch and report so the lead dispatches a governance subagent immediately, without waiting for the 30-minute rule. `dsh-plus-mirror` measures `cmd_build` wall time, prints the result, and appends a `build-durations.tsv` row when the record directory exists (`DSH_GOVERNANCE_LEDGER_DIR`, default `/root/.dsh/evidence/governance-ledger`); the personal budget can be overridden with `DSH_MIRROR_BUILD_BUDGET_SECONDS`.
- **Required reuse when the base has not changed.** `scripts/deploy/mirror-base-fingerprint.mjs` is the single source for the base fingerprint (tagCommit + dsh-source patch set + dsh-plus-build signature + Node ABI, sha256). When it matches a recorded base under `$DSH_HOME/releases/plus/*/.dsh-mirror-base.json`, `dsh-plus-mirror build` refuses a full rebuild unless `--reuse-from <prev>` or `--force` is given, and prints the reuse command. Reuse skips archive, patch replay, tsc, and full build, and still reruns profile/relink/carry/exemptions/repair. `--force` is only for a full rebuild with a stated reason (for example, a suspected corrupt base).
- **Incremental patch-set changes.** When only the patch set changes, replay the incremental patches and recompile the affected packages (invalidate tsbuildinfo correctly, then run tsrs incremental; #980 fixed stale tsbuildinfo causing emit to be skipped). An unconditional full `build:official` with an unchanged base is forbidden.
- **Build duration record table.** `build-durations.tsv` has 8 columns (recorded_at_utc, batch, kind, segment, seconds, budget_seconds, verdict, attribution); segments are base-compile/install/profile/carry/publish-wave/heavy-wait/vm-crash-retry plus the automatically recorded mirror-build, defect-loop, and other. `scripts/deploy/check-build-duration.mjs` checks the required budget per kind (lowering a budget to hide an overrun is rejected), checks that the verdict matches the seconds, and requires an explanation on every OVER row (an unexplained OVER row is marked as a failure until the cause is recorded).

## Alternatives considered

**A full build on hosted CI for every PR.** Rejected: CI is deliberately kept fast (2 jobs, 15-minute cap); the budget check is a local checkpoint for the lead/worker, not another heavy hosted job.

**Manual timing without a record table.** Rejected: the 9-hour task had no segment records, so avoidable waiting was invisible until the read-only review reconstructed it; the record table makes every batch's over-budget segments visible and explainable.

**Optional reuse.** Rejected: a full rebuild with an unchanged base is pure waste; make reuse required with a `--force` escape rather than relying on the operator remembering `--reuse-from`.

## Consequences

The check only covers mirrors that have a recorded base fingerprint: old builds (plus-200/201/203/204) have no `.dsh-mirror-base.json`, so the check does not fire until the first recorded base exists. The budgets are fixed governance values from the user order, not plugin settings. An OVER row blocks finishing the batch until the lead records the cause, linking the build process to the [intervention procedure](2026-12-15-long-task-intervention-execution-face.md).

## Deferred

The team-image budget is recorded by the lead per batch; timing and required-reuse wiring inside `build-workspace-final.sh` (team side) and `build-personal-release.sh` (personal side) are left to a later batch in merge order. The first base with a recorded fingerprint arrives with the personal 285 mirror build (lead coordinates personal-next-batch to write `.dsh-mirror-base.json` in its build flow).

## Testing

`scripts/deploy/dsh-plus-mirror-reuse.spec.mjs` covers refusal when an identical prior base exists, no refusal when the base differs, skipping the check when `--reuse-from` is given, and no refusal when no fingerprint record exists yet. `scripts/deploy/check-build-duration.spec.mjs` covers the fixed required budgets, verdict consistency with seconds, required explanation on OVER rows, and rejection when the record table is empty or missing. First duration record: personal `build:official` 107s passing, plus the 9 hours broken down into defect-loop/vm-crash-retry/heavy-wait/publish-wave segments.

## Related

[Intervention procedure for a task over 30 minutes](2026-12-15-long-task-intervention-execution-face.md) defines the dispatch trigger when a build is over budget; [three automated governance checks](2026-12-15-governance-mechanical-remedies.md) share the same governance record table.
