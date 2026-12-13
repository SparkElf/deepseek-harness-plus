# Agent Note: serial-heavy swap-aware heavy admission

Status: implemented

English | [中文](2026-12-14-serial-heavy-swap-aware-threshold.zh.md)

## Problem

The heavy tier admitted full-repo build/typecheck/mirror/docker jobs only at MemAvailable ≥ 7.0G. On this WSL2 host the kernel overhead keeps MemAvailable structurally below that floor even when the working set fits the tier's cgroup caps: at the change the readings were MemTotal 15.6G, MemAvailable 6.87G, SwapFree 1.89G of 4G — the gate blocked heavy work that had room to run, a false block rather than real memory exhaustion, and workers paid a per-invocation `DSH_HEAVY_MIN_AVAIL_KB=6G` override debt to pass. The [workspace-image four-debts note](2026-12-13-workspace-image-build-four-debts.md) records the starvation form of the old lock-then-wait order. User approval: 「内存闸可以放开」.

## Decision

The default `HEAVY_MIN_AVAIL_KB` is 6.0G (6291456); the `DSH_HEAVY_MIN_AVAIL_KB` override stays. A swap rescue OR clause admits heavy at MemAvailable ≥ 6G, or at SwapFree ≥ 512M with avail+SwapFree ≥ 8G; below the 512M guardian floor only the MemAvailable clause counts, because a nearly exhausted swap is not reclaimable headroom. `heavy_mem_ok` is the sourceable admission predicate; the rescue constants carry `DSH_HEAVY_SWAP_GUARD_MIN_FREE_KB` / `DSH_HEAVY_SWAP_RESCUE_TOTAL_KB` overrides symmetric with the other tier knobs. Light and medium admission stay on pure MemAvailable, and every cgroup cap is unchanged (heavy MemoryHigh 8G / MemoryMax 10G / MemorySwapMax 1G / CPUQuota 400%): admission loosened, payload fences identical.

The repository carries the host hotfix of 2026-12-13 (the heavy-gate starvation incident above), adopted with lead approval so the repository is the authoritative superset: memory is admitted BEFORE the exclusive flock, so a starved waiter never holds `heavy.lock` against a caller that would fit; the wait sleep is interruptible with `WAIT_PID` trap cleanup; `DSH_WAIT_POLL` sets the poll seconds (default 5); and the waiting-on-memory log names both readings. The loop lives in `acquire_heavy_lock`, sourceable and symmetric with `acquire_slot_flock`. After merge the host copy syncs through `install-deploy-tools.sh --mode copy` with `--check` drift green; in-flight rebuilds keep their per-invocation env until then, harmlessly, because the override equals the new default.

## Alternatives considered

**Keep 7G with per-invocation overrides.** Rejected: the debt persists and every caller must remember the override.

**Lower the floor without the swap guardian.** Rejected: heavy would admit while swap is nearly exhausted, the thrash form the medium oversubscribe incident family recorded.

**Sync the host from a repo-only threshold change.** Rejected: it would clobber the in-flight host hotfix and restore lock-held memory waiting; the hotfix is adopted into the repository instead (lead approved).

**Raise host RAM or shrink the WSL2 kernel overhead.** Not actionable on this host; the gate must count reclaimable swap headroom instead.

## Consequences

Heavy admits at 6G available, or at combined 8G with ≥512M swap free; the measured idle snapshot (6.87G avail) passes both clauses, and the per-invocation 6G override debt retires at host sync. [serial-heavy.spec.ts](../../../../scripts/deploy/serial-heavy.spec.ts) pins the four control cases (6.3G+1.9G pass / 3G+0 block / 5G+4G pass / 5G+sub-512M block), the clause boundaries, the override semantics, light/medium invariance, and the starvation negative control: no `heavy.lock` held while waiting on memory, and TERM tears down without waiting out the poll interval. Stale 7G facts are rewritten in place in the [self-gates heavy note](2026-12-11-dsh-plus-build-self-gates-heavy.md) and the [four-debts note](2026-12-13-workspace-image-build-four-debts.md); the global `~/.dsh/AGENTS.md` tier description is a lead follow-up outside this repository.
