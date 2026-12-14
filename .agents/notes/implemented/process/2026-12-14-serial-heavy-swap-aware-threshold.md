# Agent Note: serial-heavy swap-aware heavy admission

Status: implemented

English | [中文](2026-12-14-serial-heavy-swap-aware-threshold.zh.md)

## Problem

The heavy tier gates full-repo build/typecheck/mirror/docker jobs behind a MemAvailable floor. This host's production steady state — the production web (~2G), IDE/language servers, vite/3101/services, and WSL2 kernel overhead — holds MemAvailable near 5G (measured 5.01G with SwapFree 1.70G of 4G). A floor above that steady state is unreachable while production runs: at the 6G floor with an 8G rescue total, five heavy waiters (pre-push typechecks and a build:artifacts) blocked permanently with no heavy job running and no orphan to clear — a gate deadlock, not real memory exhaustion. User approval: 「内存闸可以放开」.

## Decision

The default `HEAVY_MIN_AVAIL_KB` is 4.0G (4194304), below the production steady state; the `DSH_HEAVY_MIN_AVAIL_KB` override stays. A swap rescue OR clause admits heavy at MemAvailable ≥ 4G, or at SwapFree ≥ 512M with avail+SwapFree ≥ 6G; below the 512M guardian floor only the MemAvailable clause counts, because a nearly exhausted swap is not reclaimable headroom. `heavy_mem_ok` is the sourceable admission predicate; the rescue constants carry `DSH_HEAVY_SWAP_GUARD_MIN_FREE_KB` / `DSH_HEAVY_SWAP_RESCUE_TOTAL_KB` overrides symmetric with the other tier knobs. The heavy cgroup caps are MemoryHigh 6G / MemoryMax 8G (MemorySwapMax 1G and CPUQuota 400% retained): the serialized aggregate working set (~4G) fits the 6G high, and an over-budget payload throttles or dies inside its scope instead of freezing the host. Light and medium admission and caps are unchanged.

The repository carries the host hotfix of 2026-12-13 (the [workspace-image four-debts](2026-12-13-workspace-image-build-four-debts.md) starvation incident), adopted with lead approval so the repository is the authoritative superset: memory is admitted BEFORE the exclusive flock, so a starved waiter never holds `heavy.lock` against a caller that would fit; the wait sleep is interruptible with `WAIT_PID` trap cleanup; `DSH_WAIT_POLL` sets the poll seconds (default 5); and the waiting-on-memory log names both readings. The loop lives in `acquire_heavy_lock`, sourceable and symmetric with `acquire_slot_flock`. The emergency host recalibration to these values was registered as drift debt and is resolved by this landing: the host copy syncs through `install-deploy-tools.sh` with `--check` drift green for this file.

## Alternatives considered

**Keep the 6G floor and 8G rescue.** Rejected: both are unreachable at the production steady state, so every heavy caller waits forever — the observed five-waiter deadlock.

**Lower the cgroup caps without recalibrating admission.** Rejected: the waiters block on the admission floor, not on the caps; caps alone leave the deadlock.

**Free memory by stopping production load.** Rejected: the production web, IDE, and services are not killable to satisfy a gate; the gate must fit the steady state.

**Raise host RAM or shrink the WSL2 kernel overhead.** Not actionable on this host; the gate counts reclaimable swap headroom instead.

## Consequences

Heavy admits at the production steady state (avail ~5G clears the 4G clause) and at transient dips through the rescue (3G avail + 3G swap = 6G); the five deadlocked waiters were terminated after pid-ownership verification and their workers re-issued the pushes/build through the recalibrated gate. [serial-heavy.spec.ts](../../../../scripts/deploy/serial-heavy.spec.ts) pins the four control cases (6.3G+1.9G pass / 3G+0 block / 3G+3G rescue pass / 3.5G+sub-512M block), the 4G±1K and 6G±1K boundaries, the guardian boundary under an avail override, the override semantics, light/medium invariance, the 6G/8G caps, and the starvation negative control: no `heavy.lock` held while waiting on memory, and TERM tears down without waiting out the poll interval. The global `~/.dsh/AGENTS.md` tier description is a lead follow-up outside this repository.
