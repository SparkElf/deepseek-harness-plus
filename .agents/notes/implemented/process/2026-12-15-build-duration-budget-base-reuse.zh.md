# Agent Note：构建时长预算与 base 未变时的强制复用

Status: implemented

[English](2026-12-15-build-duration-budget-base-reuse.md) | 中文

## Problem

用户明令（2026-12-15）：base 现在都没变，构建应该不超过半小时，超过就是有问题，构建流程要治理。9 小时 registry-align 任务的 personal `build:official` 只用 107s——耗时长的是缺陷反复出现（3–4 小时在等下一次生产发布暴露下一层问题）、VM 三次崩溃重试、等待 heavy 资源名额、连续发布，这些都属于可治理项，不是编译本身慢。base 未变时复用已经存在（`dsh-plus-mirror build --reuse-from`），但此前是可选项，不选就会把 archive、重放补丁、tsc 和 build 重做一遍。

## Decision

- **时长预算。** personal-mirror 不超过 1800s（30 分钟），team-image 不超过 2700s（45 分钟，含 VM 编译）。超预算时，在 publish/switch 之前停下并报告 lead 立即派治理子代理，不等 30 分钟规则。`dsh-plus-mirror` 测量 `cmd_build` 的实际耗时、打印结论，并在记录目录存在时向 `build-durations.tsv` 追加一行（`DSH_GOVERNANCE_LEDGER_DIR`，默认 `/root/.dsh/evidence/governance-ledger`）；personal 预算可用环境变量 `DSH_MIRROR_BUILD_BUDGET_SECONDS` 覆盖。
- **base 未变时必须复用。** `scripts/deploy/mirror-base-fingerprint.mjs` 是底座指纹的唯一来源（tagCommit＋dsh-source 补丁集＋dsh-plus-build 签名＋Node ABI，sha256）。指纹与 `$DSH_HOME/releases/plus/*/.dsh-mirror-base.json` 中已有的底座记录一致时，`dsh-plus-mirror build` 拒绝全量重建，除非给出 `--reuse-from <prev>` 或 `--force`，并打印复用命令。复用会跳过 archive、重放补丁、tsc 和全量 build，仍重跑 profile/relink/carry/exemptions/repair。`--force` 仅用于确有理由的全量重建（例如怀疑底座损坏）。
- **补丁集只发生增量变化时。** 如果只有补丁集变了，就只重放新增补丁并重新编译受影响的包（先正确使 tsbuildinfo 失效，再由 tsrs 做增量编译；#980 已修好 stale-tsbuildinfo 导致跳过 emit 的问题）。base 未变时，无条件全量执行 `build:official` 被禁止。
- **构建耗时记录表。** `build-durations.tsv` 有 8 列（recorded_at_utc, batch, kind, segment, seconds, budget_seconds, verdict, attribution）；分段有 base-compile/install/profile/carry/publish-wave/heavy-wait/vm-crash-retry，加上自动记录的 mirror-build、defect-loop 和 other。`scripts/deploy/check-build-duration.mjs` 校验每种 kind 的规定预算（把预算改小来掩盖超时会被拒绝）、结论列与秒数是否一致，并要求每条 OVER 记录都写明原因（未写原因的 OVER 会被标为失败，等补上原因）。

## Alternatives considered

**每个 PR 都在 hosted CI 上做全量构建。** 拒：CI 刻意保持很快（2 个 job、15 分钟上限）；预算检查是 lead/worker 在本机检查点做的，不是在 hosted 上另加一个重 job。

**手动计时，但不留记录表。** 拒：9 小时任务没有分段记录，可省的等待直到只读审查重新梳理才被发现；记录表让每批超预算的分段标出来并能说明原因。

**复用设为可选。** 拒：base 未变时全量重建纯属浪费；应强制复用并保留 `--force` 出口，而不是靠操作员记得 `--reuse-from`。

## Consequences

这项检查只覆盖已写入底座指纹记录的 mirror：旧的构建（plus-200/201/203/204）没有 `.dsh-mirror-base.json`，所以在第一个带指纹记录的底座建成前检查不会触发。预算是用户明令规定的固定治理值，不是插件可调参数。OVER 记录会阻止本批收尾，直到 lead 写明原因，把构建流程和[介入执行办法](2026-12-15-long-task-intervention-execution-face.zh.md)连在一起。

## Deferred

team-image 预算由 lead 每批登记；`build-workspace-final.sh`（team 侧）和 `build-personal-release.sh`（personal 侧）里的计时和强制复用接线留到后续按合并顺序安排的批次。首个写入底座指纹记录的底座会随 personal 285 mirror 构建产生（lead 协调 personal-next-batch 在其构建流程里写入 `.dsh-mirror-base.json`）。

## Testing

`scripts/deploy/dsh-plus-mirror-reuse.spec.mjs` 覆盖：已有相同底座时拒绝、底座不同时不拒绝、给 `--reuse-from` 时跳过这项检查、尚无构建指纹记录时不拒绝。`scripts/deploy/check-build-duration.spec.mjs` 覆盖规定预算固定不变、结论与秒数一致、OVER 必须写原因、记录表为空或缺失时的拦截。首个耗时实例：personal `build:official` 107s 通过，加上把 9 小时分解为 defect-loop/vm-crash-retry/heavy-wait/publish-wave 各段。

## Related

[任务超 30 分钟介入办法](2026-12-15-long-task-intervention-execution-face.zh.md) 规定了超预算时的派人触发；[治理自动检查的三项措施](2026-12-15-governance-mechanical-remedies.zh.md) 共享同一张治理记录表。
