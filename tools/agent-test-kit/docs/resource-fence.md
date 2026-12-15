# Why a resource fence?

Agent Test Kit ships with opinionated local-run defaults: our reference setup wraps heavy commands in a cgroup v2 resource budget through `serial-heavy.sh` and limits JavaScript heap size with `NODE_OPTIONS`.

## What tool-level limits cover

| Control | Scope | Limits |
|---|---|---|
| Vitest `maxWorkers` | Vitest worker processes | Number of test workers |
| `NODE_OPTIONS=--max-old-space-size=N` | V8 old-space heap | JavaScript heap, not total RSS |
| `tsc` / `tsrs` flags | Compiler process JS heap | TypeScript process heap |

These are cooperative, per-tool settings. They do not bound native memory in bundlers/addons, all child processes, CPU consumption, or the combined footprint of multiple concurrent agent sessions.

## What the cgroup fence adds

On Linux with cgroup v2 and `systemd-run`, each heavy job runs in a transient scope with:

- `MemoryHigh` / `MemoryMax` — reclaim and hard cap for the whole process tree.
- `MemorySwapMax` — cap on swap growth.
- `CPUQuota` — CPU ceiling so the host and the running web service remain responsive.
- `OOMPolicy=kill` — kill the scope instead of letting the kernel choose an unrelated process.
- Process-tree cleanup when the wrapper or scope ends.

The local wrapper layers this with `flock` slots and a `MemAvailable` admission check so several tasks cannot each stay individually under their cap while collectively exhausting the host.

## Reference tiers

| Tier | Use | Memory high / max | Swap | CPU | Node heap | Slots |
|---|---|---|---|---|---|---|
| `--light` | focused tests, single-package typecheck, doc checks | 2G / 3G | 256M | 200% | 1536M | up to 3 |
| `--medium` | single-package bundle/build-web, multi-file specs | 3.5G / 4.5G | 512M | 300% | 3072M | up to 2 |
| `--heavy` | full build/typecheck, mirror, heavy journeys | 6G / 8G | 1G | 400% | 4096M | 1 exclusive |

On hosts without cgroup v2 or `systemd-run`, set `DSH_DISABLE_CGROUP=1` to run directly with the Node heap cap. The Windows-side ego-lite browser runs outside the WSL cgroup; its lifecycle is managed by the carrier runner.