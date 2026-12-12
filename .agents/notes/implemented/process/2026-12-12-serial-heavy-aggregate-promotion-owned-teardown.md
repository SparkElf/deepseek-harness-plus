# Agent Note: serial-heavy aggregate tier promotion and owned-child teardown

Status: implemented

English | [中文](2026-12-12-serial-heavy-aggregate-promotion-owned-teardown.zh.md)

## Problem

Six incidents on 2026-12-10/11 ran the doc-sync and hygiene aggregates under `--light` or `--medium`: their combined working set (~4G with the run-gates worker fan-out) exceeds the light 2G and medium 3.5G `memory.high` ceilings, so the cgroup reclaim loop consumed 60–93% of the CPU while the gates made near-zero progress (42, 12, 31, 34, 25, and 3.6 minutes before each kill/rerun; over two hours of host time lost, memory PSI full up to 75). The tier lesson lived in session context and in the CI-CONTRACTS document; neither intercepts the tier choice at command start, so every restarted worker picked the wrong tier again. A killed wrapper also left its `systemd-run --scope` payload running: one orphan held a medium flock slot for 31 minutes with a frozen epoll loop after its worker session died. On 2026-12-12 the ci-contracts aggregate at its default 3-worker fan-out thrashed even the heavy tier: three TS-program scan gates at 2–3G each summed to 8.7G against the 8G `memory.high`, with 99.7% of the CPU in kernel reclaim and only 2/17 gates passed in ten minutes.

## Decision

[serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) recognizes aggregate commands and promotes them to heavy, and owns its child's teardown:

- `is_aggregate_command` matches the named aggregate package scripts (`doc-sync`, `hygiene`, `check:ci:contracts`, `build:artifacts`, `website:build`, `docs:build`, `docs:build:mpa`, with pnpm/npm flags before `run` and pnpm's run-less form), the exact root `pnpm/npm run build|typecheck` aggregates, the aggregate entry script paths (`run-gates.ts`, `scripts/build.ts`, `website/build.ts`), and `pnpm --filter @deepseek-ai/website run build`. Single-package `--filter … run build|typecheck` keeps its requested tier.
- `resolve_aggregate_tier` promotes an explicit `--light`/`--medium` aggregate request to heavy with a stderr notice; `--auto` already fail-closes these commands to heavy through `classify_command`. The heavy tier's single `heavy.lock` slot serializes aggregates host-wide, so no separate aggregate lock exists and medium no longer carries aggregates.
- ci-contracts aggregates additionally default `DSH_GATE_CONCURRENCY` to 1 when the caller sets nothing (`is_ci_contracts_command` + `effective_gate_concurrency`; an explicit caller value always wins): one 2–3G gate worker fits the heavy tier, while the default 3-worker fan-out does not.
- The wrapper starts its child (the `systemd-run --scope` payload or the direct command) in the background and waits, preserving stdin through fd 8 and the exit code through `wait`. TERM/INT/HUP/EXIT traps kill only the wrapper's own descendant tree (TERM, up to 5s grace, then KILL), which empties the scope and releases the flock slot; other sessions' scopes are never signalled.
- Tier resource values, the lint/compiler guards, and the flock rank/nesting semantics are unchanged.

## Alternatives considered

**Refuse light aggregates with a hint.** Rejected: the job fails and the worker retries; the adopted proposal recommends promotion to heavy, which keeps the work moving and teaches the tier in the notice.

**Keep medium with DSH_GATE_CONCURRENCY=1 plus an aggregate lock.** Rejected: concurrency 1 removes leaf overlap but not the ceiling — the measured aggregate working set (~4G) still exceeds medium's 3.5G `memory.high`, and the heavy tier completed the same 43-gate doc-sync in ~9 minutes. A separate aggregate lock is redundant once every aggregate holds the single heavy slot.

**Raise the heavy `memory.high` for the contracts fan-out.** Rejected for this batch: the tier resource values stay unchanged; a single gate worker fits the existing heavy ceiling, and raising it is a separate review.

**Discover the scope unit name for `systemctl kill`.** Rejected: systemd 255's `systemd-run --scope` execs the payload inside the started child pid, so the payload is the wrapper's direct child; a descendant-tree kill covers the whole scope without parsing unit names, and stays ownership-scoped by construction.

## Consequences

Explicit `--light`/`--medium` aggregate runs occupy the exclusive heavy slot and queue behind other heavy jobs — the fail-closed direction. An explicit `DSH_GATE_CONCURRENCY` always wins, so a caller can still choose a wider fan-out. A wrapper killed with SIGKILL still orphans its scope (the signal cannot be trapped); no external reaper is added. The host copy `/root/.dsh/serial-heavy.sh` received this change first and the repository copy follows through [install-deploy-tools.sh](../../../../scripts/deploy/install-deploy-tools.sh); until the merge installs, `--check` reports the serial-heavy.sh drift (the same host-first window as [dsh-plus-build self-gating](2026-12-11-dsh-plus-build-self-gates-heavy.md)). The classifier and guards keep their decisions from [lint and compiler resource-gate coverage](2026-12-07-lint-tsc-resource-gate-coverage.md) and [multi-agent build/test governance](2026-12-07-multi-agent-build-test-governance.md).

## Verification

`bash -n` passes. Host evidence under `/root/.dsh/evidence/tier-hardening/` (host-local, not published): the tier matrix promotes 19 aggregate commands from every requested tier to heavy and keeps 11 non-aggregate commands unchanged, with old/new `classify_command`, guard exit codes, and tier resource values compared identical; the concurrency matrix resolves ci-contracts to one worker with the environment unset, leaves other commands to the run-gates default, and respects explicit values; the orphan proof starts two real cgroup scopes, TERMs one wrapper alone (exit 143, payload dead, scope cgroup gone, own flock slot released) while the second wrapper stays untouched, then cleans the second the same way; a pre-change worker scope kept running under its original tier throughout. [serial-heavy.spec.ts](../../../../scripts/deploy/serial-heavy.spec.ts) covers the promotion matrix, the ci-contracts concurrency resolution, the promotion notice and auto-concurrency execution (fake tsx), the TERM teardown with slot release, and exit-code propagation; the focused spec runs green under `--light`, and a real `check:ci:contracts` aggregate requested as `--light` runs green under the promoted heavy tier with the auto-set single gate worker.
