# Agent Note: serial-heavy swap-aware heavy 准入

Status: implemented

[English](2026-12-14-serial-heavy-swap-aware-threshold.md) | 中文

## 问题

heavy 档把全仓 build/typecheck/mirror/docker 作业挡在 MemAvailable 地板之后。本宿主的生产稳态——生产 web（约 2G）、IDE/language servers、vite/3101/服务与 WSL2 内核开销——把 MemAvailable 压在 5G 附近（实测 5.01G，SwapFree 1.70G/4G）。高于该稳态的地板在生产运行时不可达：6G 地板加 8G rescue 总量下，五个 heavy 等待者（pre-push typecheck 与一个 build:artifacts）永久阻塞，无 heavy 在跑、无孤儿可清——闸死锁，非内存真不足。用户批准：「内存闸可以放开」。

## 决策

默认 `HEAVY_MIN_AVAIL_KB` 为 4.0G（4194304），低于生产稳态；`DSH_HEAVY_MIN_AVAIL_KB` override 保留。swap rescue OR 子句：MemAvailable ≥ 4G，或 SwapFree ≥ 512M 且 avail+SwapFree ≥ 6G 即准入；低于 512M 监护地板时只认 MemAvailable 子句，因为近乎耗尽的 swap 不是可回收余量。`heavy_mem_ok` 为可 source 的准入谓词；rescue 常量带 `DSH_HEAVY_SWAP_GUARD_MIN_FREE_KB` / `DSH_HEAVY_SWAP_RESCUE_TOTAL_KB` override，与其他档旋钮对称。heavy cgroup 上限为 MemoryHigh 6G / MemoryMax 8G（MemorySwapMax 1G 与 CPUQuota 400% 保留）：串行化聚合工作集（约 4G）放得进 6G high，超预算载荷在自身 scope 内被节流或终止，而非冻死宿主。light/medium 的准入与上限不变。

repo 携带 2026-12-13 宿主热修（[workspace-image 四债](2026-12-13-workspace-image-build-four-debts.zh.md)饿死事故），经 lead 批准收编使 repo 为权威超集：内存先于独占 flock 准入，饿死等待者绝不持 `heavy.lock` 挡住放得进的调用者；等待 sleep 可中断，`WAIT_PID` 由 trap 清理；`DSH_WAIT_POLL` 设轮询秒数（默认 5）；waiting-on-memory 日志同时报两个读数。循环住在 `acquire_heavy_lock`，可 source、与 `acquire_slot_flock` 对称。到这些值的紧急宿主校准已登记漂移债，由本次落地消解：宿主副本经 `install-deploy-tools.sh` 同步，本件 `--check` 漂移绿。

## 曾考虑的替代

**保留 6G 地板与 8G rescue。** 否决：两者在生产稳态均不可达，每个 heavy 调用者永久等待——即实测的五等待者死锁。

**只降 cgroup 上限不校准准入。** 否决：等待者卡在准入地板而非上限；只动上限死锁依旧。

**停生产负载腾内存。** 否决：生产 web、IDE 与服务不可为迎合闸而杀；闸必须适配稳态。

**加宿主内存或压缩 WSL2 内核开销。** 本宿主不可行；闸改为计入可回收 swap 余量。

## 后果

heavy 在生产稳态即准入（avail 约 5G 过 4G 子句），瞬时低谷经 rescue 准入（3G avail + 3G swap = 6G）；五个死锁等待者经 pid 归属核验后终止，各 worker 经校准后的闸重发 push/build。[serial-heavy.spec.ts](../../../../scripts/deploy/serial-heavy.spec.ts) 钉住四对照例（6.3G+1.9G 过 / 3G+0 阻 / 3G+3G rescue 过 / 3.5G+低于512M 阻）、4G±1K 与 6G±1K 边界、avail override 下的监护边界、override 语义、light/medium 不变、6G/8G 上限，以及饿死负对照：等内存时不持 `heavy.lock`，TERM 拆解不等完轮询间隔。全局 `~/.dsh/AGENTS.md` 的档位描述为 lead follow-up，不在本仓范围。
