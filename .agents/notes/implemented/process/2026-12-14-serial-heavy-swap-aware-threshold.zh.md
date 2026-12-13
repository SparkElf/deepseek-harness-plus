# Agent Note: serial-heavy swap-aware heavy 准入

Status: implemented

[English](2026-12-14-serial-heavy-swap-aware-threshold.md) | 中文

## 问题

heavy 档此前仅在 MemAvailable ≥ 7.0G 时放行全仓 build/typecheck/mirror/docker 作业。本 WSL2 宿主的内核开销使 MemAvailable 结构性低于该地板，即便工作集放得进该档 cgroup 上限：改动时实测 MemTotal 15.6G、MemAvailable 6.87G、SwapFree 1.89G/4G——闸挡住了本有空间运行的 heavy 作业，属误阻而非内存真不足，worker 靠逐次 `DSH_HEAVY_MIN_AVAIL_KB=6G` override 债通过。[workspace-image 四债 note](2026-12-13-workspace-image-build-four-debts.zh.md)记录了旧先持锁后等内存顺序的饿死形态。用户批准：「内存闸可以放开」。

## 决策

默认 `HEAVY_MIN_AVAIL_KB` 为 6.0G（6291456）；`DSH_HEAVY_MIN_AVAIL_KB` override 保留。swap rescue OR 子句：MemAvailable ≥ 6G，或 SwapFree ≥ 512M 且 avail+SwapFree ≥ 8G 即准入；低于 512M 监护地板时只认 MemAvailable 子句，因为近乎耗尽的 swap 不是可回收余量。`heavy_mem_ok` 为可 source 的准入谓词；rescue 常量带 `DSH_HEAVY_SWAP_GUARD_MIN_FREE_KB` / `DSH_HEAVY_SWAP_RESCUE_TOTAL_KB` override，与其他档旋钮对称。light/medium 准入保持纯 MemAvailable，所有 cgroup 上限不变（heavy MemoryHigh 8G / MemoryMax 10G / MemorySwapMax 1G / CPUQuota 400%）：准入放宽，载荷围栏不变。

repo 携带 2026-12-13 宿主热修（上述 heavy 闸饿死事故），经 lead 批准收编使 repo 为权威超集：内存先于独占 flock 准入，饿死等待者绝不持 `heavy.lock` 挡住放得进的调用者；等待 sleep 可中断，`WAIT_PID` 由 trap 清理；`DSH_WAIT_POLL` 设轮询秒数（默认 5）；waiting-on-memory 日志同时报两个读数。循环住在 `acquire_heavy_lock`，可 source、与 `acquire_slot_flock` 对称。合入后宿主副本经 `install-deploy-tools.sh --mode copy` 同步、`--check` 漂移绿；在途 rebuild 在此前保留其逐次 env，无害，因为该 override 等于新默认。

## 曾考虑的替代

**保留 7G 加逐次 override。** 否决：债持续存在，每个调用者都得记住 override。

**无 swap 监护直接降地板。** 否决：swap 近乎耗尽时 heavy 仍准入，即 medium 超卖事故族记录的 thrash 形态。

**仅按 repo 阈值改动同步宿主。** 否决：会覆盖在途宿主热修、恢复持锁等内存；改为把热修收编进 repo（lead 已批）。

**加宿主内存或压缩 WSL2 内核开销。** 本宿主不可行；闸必须把可回收 swap 余量计入。

## 后果

heavy 在 avail 6G、或 swap ≥512M且合计 8G 时准入；实测空闲快照（avail 6.87G）两子句皆过，逐次 6G override 债在宿主同步时退役。[serial-heavy.spec.ts](../../../../scripts/deploy/serial-heavy.spec.ts) 钉住四对照例（6.3G+1.9G 过 / 3G+0 阻 / 5G+4G 过 / 5G+低于512M 阻）、子句边界、override 语义、light/medium 不变，以及饿死负对照：等内存时不持 `heavy.lock`，TERM 拆解不等完轮询间隔。7G 陈旧事实已在[self-gates heavy note](2026-12-11-dsh-plus-build-self-gates-heavy.zh.md)与[四债 note](2026-12-13-workspace-image-build-four-debts.zh.md)原地改写；全局 `~/.dsh/AGENTS.md` 的档位描述为 lead follow-up，不在本仓范围。
