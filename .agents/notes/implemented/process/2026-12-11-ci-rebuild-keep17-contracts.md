# Agent Note: CI rebuild to the retained contract suite

Status: implemented

English | [中文](2026-12-11-ci-rebuild-keep17-contracts.zh.md)

## Problem

The pull-request CI had grown to nine jobs across enterprise, self-hosted standby, and larger-runner pools, with a `DSH_CI_FAILOVER` switch, fail-fast aggregation, and a long tail of prose/style gates. Several pools were offline (a master run queued eighteen hours; the larger-runner pool held 121 dead runs), emptied baselines turned style gates into whole-tree false positives, and one gate referenced a test file that does not exist. The user's discretion was explicit: 「没有必要的ci就删除了，留他干嘛保持干净不是什么ci都需要的不是什么ci都需要修复的」 — delete unnecessary CI, keep it clean, not every CI is needed and not every CI needs fixing.

## Decision

Keep the gates that protect runtime, release, and data-contract truth; delete pure prose/style gates, emptied-baseline style gates, broken gates, and dead-pool workflows. The retained inventory is seventeen contract gates (KEEP17), re-registed as the `ci-contracts` mode of `scripts/run-gates.ts` and the `check:ci:contracts` script: product-use, locale-metadata, client-packages, optional-dependency-imports, plugin-record-callers, cordis-root, plugin-entry-exports, type-equiv, cordis-inspect-catalog, workflow-guest, plugin-packages, persistence-formats, persistence-changes, persistence-catalog, package-paths, repository-references, and the documentation-site checks. The gate-to-protected-object-to-authority mapping lives in the CI-CONTRACTS working table.

The rebuilt `.github/workflows/ci.yml` runs on hosted `ubuntu-latest` with no `DSH_CI_FAILOVER` expression and no self-hosted pool. `DSH_GATE_FAIL_FAST` is deliberately unset so every gate runs to completion and one red contract never hides the others. The declarations contract (type declarations before and after the pull request) is preserved on a hosted runner with a `fail-fast: false` before/after matrix: each side emits its package declarations with the repository's bundle-free contract compilation (`compile-referenced-projects.ts host-contracts` then `client`) and stages the `.d.ts` tree into a clean directory before upload (a `find` that prunes `node_modules` avoids the pnpm symlink chains whose traversal raised `ELOOP` in the upload glob), and a verdict job runs [scripts/compare-declarations.ts](../../../../scripts/compare-declarations.ts) to fail when the head drops a public export the base carried. The original external `deepseek-harness/deepseek-harness-check` action resolves to a missing repository, so the job is self-contained in-repo with no external action. The full workflow deletion and the failover-runbook supersession land in the companion CI-delete change, which removes the dead workflows and keeps the documentation-pages deploy (a release surface, not a CI gate).

Three retained gates needed a scope correction rather than a code revert, because each was flagging a form its own protected contract does not forbid:

- `plugin-record-callers` admits downstream fork plugins (`downstream/packages/forks/`) as ignorable plugin-record writers. A fork's plugin-owned informational state uses the ignorable record, not a `SessionEventMap` member: a member is required-on-read and enters the released-schema inventory, so a build without the fork would refuse the whole Session. The [retain-ignorable-external-session-events decision](../architecture/2026-08-30-retain-ignorable-external-session-events.md) owns this; an earlier migration direction was superseded by that note's evidence and is not adopted.
- `package-paths` excludes archived, proposed, and rejected notes and two named historical-topic implemented notes (the experimental agent-teams packages and their retirement). Those records name a package layout as it was, not a drifted current-state reference. Current-reality implemented notes and subsystem pages carry current paths.
- `repository-references` exempts functional build pins, patch baselines, and acceptance evidence by precise path or pattern (`images/workspace/inputs.lock.json`, `docker-bake.hcl`, the build scripts and Dockerfile, `acceptance/*.json`, `downstream/upstream.lock.json`, `CLEAN-FORK.md`, `packages/bundle/plus/patches/*.json`). The build fetches and verifies those pinned revisions; they are not prose commit citations. Prose commit references and organization URLs elsewhere stay protected.

## Alternatives considered

**Fix every red gate.** Rejected because the style gates' emptied baselines produce whole-tree false positives and the dead pools never run; fixing them spends effort on checks that protect no current contract.

**Keep the failover pools.** Rejected because the standby and larger-runner pools are offline and queue runs indefinitely; hosted runners are available and the contract suite fits them.

**Migrate the fork plugin record to a `SessionEventMap` event.** Rejected because the event would be required-on-read and a build without the fork would refuse the Session; the ignorable record is the designed mechanism for external plugin-owned informational state.

**Fail-fast on the hosted suite.** Rejected because one red contract would hide the remaining gates; the rebuild wants every contract visible in one run.

## Consequences

The contract suite is the pull-request CI surface; the deleted prose/style gates and dead workflows no longer run. Contributors see `check:ci:contracts` as the local equivalent of the hosted job, with fail-fast off. Local runs go through [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh), which promotes the aggregate to the heavy tier and defaults `DSH_GATE_CONCURRENCY` to 1 unless the caller sets it: the default 3-worker TS-program fan-out measured ~8.7G on current master, above the heavy 6G `memory.high` ([aggregate promotion and owned teardown](2026-12-12-serial-heavy-aggregate-promotion-owned-teardown.md)). The three scope corrections are recorded in each gate's docstring and spec, and the functional-pin exemption preserves brand and provenance hygiene for prose while leaving build pins intact. The companion CI-delete change archives the superseded failover and dead-pool notes.

Superseded runs cancel within each `${{ github.workflow }}-${{ github.ref }}` group: the rebuilt `ci.yml` and the credential-free dsh pack validation (`release.yml`) set `cancel-in-progress: true`, while the vendor pack validation (`release-vendor.yml`) keeps `cancel-in-progress: false`. The reusable [Python runtime builder](../../../../.github/workflows/build-exe-for-python-sdk.yml) keeps its caller-isolated `build-single-exe-${{ github.workflow }}-${{ github.ref }}` group, so an ordinary CI run cannot cancel a release-owned build on the same ref. Different refs and different workflows never cancel each other, and event type is not part of the group. The [archived cancel-superseded-ci decision](../../archived/process/2026-09-09-cancel-superseded-ci.md) records the rationale and the cancellation exemptions it reversed.
