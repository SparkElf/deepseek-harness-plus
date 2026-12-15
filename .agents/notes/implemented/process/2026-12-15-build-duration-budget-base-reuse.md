# Agent Note: Build duration budget and base-unchanged mandatory reuse

Status: implemented

English | [中文](2026-12-15-build-duration-budget-base-reuse.zh.md)

## Problem

User order (2026-12-15): the base has not changed, so a build should take no more than half an hour; over that is a problem and the build flow must be governed. The 9h registry-align task's personal `build:official` was only 107s — the slowness was the defect loop (3–4h of waiting for the next production release to expose the next layer), three VM crash retries, heavy-gate waiting, and publish waves, all governable items rather than the compile itself. Reuse of an unchanged base existed (`dsh-plus-mirror build --reuse-from`) but was optional, so a full rebuild could redo archive/patch-replay/tsc/build for nothing.

## Decision

- **Duration budgets.** personal-mirror ≤1800s (30min), team-image ≤2700s (45min, incl VM compile). Over budget → stop before publish/switch and report the lead to dispatch a governance subagent immediately, not waiting for the 1h rule. `dsh-plus-mirror` measures `cmd_build` wall time, prints the verdict, and appends a `build-durations.tsv` row when the ledger dir exists (`DSH_GOVERNANCE_LEDGER_DIR`, default `/root/.dsh/evidence/governance-ledger`); the personal budget is env-overridable via `DSH_MIRROR_BUILD_BUDGET_SECONDS`.
- **Base-unchanged mandatory reuse.** `scripts/deploy/mirror-base-fingerprint.mjs` is the single authority for the base fingerprint (tagCommit + dsh-source patch set + dsh-plus-build signature + Node ABI, sha256). When it matches an existing stamped mirror under `$DSH_HOME/releases/plus/*/.dsh-mirror-base.json`, `dsh-plus-mirror build` refuses a full rebuild unless `--reuse-from <prev>` or `--force` is given, and prints the reuse command. Reuse skips archive/patch-replay/tsc/full build and still reruns profile/relink/carry/exemptions/repair. `--force` is the justified-full-rebuild escape (e.g. suspect base corruption).
- **patchSet incremental change.** When only the patch set changes, replay the incremental patches and recompile the affected packages (tsbuildinfo correctly invalidated, then tsrs incremental; #980 fixed the stale-tsbuildinfo skip-emit). An unconditional full `build:official` with an unchanged base is forbidden.
- **Duration ledger.** `build-durations.tsv` carries 8 columns (recorded_at_utc, batch, kind, segment, seconds, budget_seconds, verdict, attribution); segments are base-compile/install/profile/carry/publish-wave/heavy-wait/vm-crash-retry plus the auto mirror-build, defect-loop, and other. `scripts/deploy/check-build-duration.mjs` validates the canonical budget per kind (lowering it to hide an overrun is rejected), verdict consistency with seconds, and requires attribution on every OVER row (an unattributed OVER is a red flag pending attribution).

## Alternatives considered

**Per-PR hosted full build.** Rejected: CI is deliberately fast (2 jobs, 15min cap); the budget gate is a local lead/worker checkpoint, not a hosted heavy job.

**Manual timing without a ledger.** Rejected: the 9h task had no segment account, so the avoidable waiting was invisible until the read-only audit reconstructed it; the ledger makes each batch's over-budget segments red and attributable.

**Optional reuse.** Rejected: a base-unchanged full rebuild is pure waste; make reuse mandatory with a `--force` escape rather than relying on the operator remembering `--reuse-from`.

## Consequences

The guard's corpus is stamped mirrors only: old builds (plus-200/201/203/204) carry no `.dsh-mirror-base.json`, so the guard does not fire until the first stamped base exists. The budgets are governance constants from the user order, not plugin tunables. An OVER row blocks closure until the lead attributes it, tying the build flow to the [intervention execution face](2026-12-15-long-task-intervention-execution-face.md).

## Deferred

The team-image budget is lead-recorded per batch; timing/mandatory-reuse wiring inside `build-workspace-final.sh` (team face) and `build-personal-release.sh` (personal face) rides a later merge-ordered batch. The first stamped base lands with the personal 285 mirror build (lead coordinates personal-next-batch to write `.dsh-mirror-base.json` in its build chain).

## Testing

`scripts/deploy/dsh-plus-mirror-reuse.spec.mjs` covers refusal on an identical prior base, no refusal on a differing base, guard skip when `--reuse-from` is given, and no refusal when no stamp exists yet. `scripts/deploy/check-build-duration.spec.mjs` covers the canonical-budget pin, verdict-consistency, OVER-attribution red flag, and the empty/missing-ledger guards. First duration instance: personal `build:official` 107s PASS plus the 9h decomposed into defect-loop/vm-crash-retry/heavy-wait/publish-wave segments.

## Related

[Long-task intervention execution face](2026-12-15-long-task-intervention-execution-face.md) owns the over-budget dispatch trigger; [governance mechanical remedies](2026-12-15-governance-mechanical-remedies.md) shares the governance ledger.
