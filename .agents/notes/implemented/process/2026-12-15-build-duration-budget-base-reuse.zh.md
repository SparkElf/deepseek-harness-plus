# Agent Note：构建时长预算与 base 不变强制复用

Status: implemented

[English](2026-12-15-build-duration-budget-base-reuse.md) | 中文

## Problem

用户明令（2026-12-15）：base 现在都没变，构建应该不超过半小时，超过就是有问题，构建流程要治理。9h registry-align 任务的 personal `build:official` 仅 107s——慢在缺陷循环（3–4h 等下一次生产发布暴露下一层）、VM 三崩重试、heavy 闸等待、publish 波，全为可治理项而非编译本身。base 不变复用已存在（`dsh-plus-mirror build --reuse-from`）但为可选，全量重建可能把 archive/补丁重放/tsc/build 白重一遍。

## Decision

- **时长预算。** personal-mirror ≤1800s（30min），team-image ≤2700s（45min 含 VM 编译）。超预算→publish/switch 前即停报 lead 派治理子代理，不等 1h 规则。`dsh-plus-mirror` 测 `cmd_build` 墙钟、打印 verdict、台账 dir 存在时追加 `build-durations.tsv` 行（`DSH_GOVERNANCE_LEDGER_DIR`，默认 `/root/.dsh/evidence/governance-ledger`）；personal 预算可经 `DSH_MIRROR_BUILD_BUDGET_SECONDS` 覆盖。
- **base 不变强制复用。** `scripts/deploy/mirror-base-fingerprint.mjs` 为底座指纹单一权威（tagCommit＋dsh-source 补丁集＋dsh-plus-build 签名＋Node ABI，sha256）。当其命中 `$DSH_HOME/releases/plus/*/.dsh-mirror-base.json` 既有 stamped 底座时，`dsh-plus-mirror build` 拒全量重建，除非给 `--reuse-from <prev>` 或 `--force`，并打印 reuse 命令。复用跳过 archive/补丁重放/tsc/全量 build，仍重跑 profile/relink/carry/exemptions/repair。`--force` 为有理据全量重建出口（如疑底座损坏）。
- **patchSet 增量变。** 仅补丁集变时，重放增量补丁＋重编受影响包（tsbuildinfo 正确失效后 tsrs 增量；#980 已治 stale-tsbuildinfo 跳 emit）。base 不变时无条件全量 `build:official` 被禁。
- **时长台账。** `build-durations.tsv` 8 列（recorded_at_utc, batch, kind, segment, seconds, budget_seconds, verdict, attribution）；分段 base-compile/install/profile/carry/publish-wave/heavy-wait/vm-crash-retry 加自动 mirror-build、defect-loop、other。`scripts/deploy/check-build-duration.mjs` 校验各 kind canonical 预算（改小掩盖超时即拒）、verdict 与秒数一致、每个 OVER 行必带归因（未归因 OVER＝红牌待归因）。

## Alternatives considered

**每 PR hosted 全量构建。** 拒：CI 刻意快（2 job、15min 帽）；预算门是 lead/worker 本机检查点，非 hosted 重 job。

**手动计时但无台账。** 拒：9h 任务无分段账，可避免等待直到只读审查重建才可见；台账使每批超预算段标红可归因。

**可选复用。** 拒：base 不变全量重建是纯浪费；强制复用＋`--force` 出口，而非靠操作员记得 `--reuse-from`。

## Consequences

守卫 corpus 仅 stamped 底座：旧建（plus-200/201/203/204）无 `.dsh-mirror-base.json`，守卫在首个 stamped 底座建成前不命中。预算是用户明令的治理常量，非插件 tunable。OVER 行阻断收口直到 lead 归因，把构建流程绑到[介入执行面](2026-12-15-long-task-intervention-execution-face.zh.md)。

## Deferred

team-image 预算由 lead 按批登记；`build-workspace-final.sh`（team 面）与 `build-personal-release.sh`（personal 面）内的计时/强制复用接线留后续合序批。首个 stamped 底座随 personal 285 mirror 建落地（lead 协调 personal-next-batch 在其 build 链写 `.dsh-mirror-base.json`）。

## Testing

`scripts/deploy/dsh-plus-mirror-reuse.spec.mjs` 覆盖同一既有底座拒绝、底座不同不拒、给 `--reuse-from` 跳过守卫、尚无 stamp 不拒。`scripts/deploy/check-build-duration.spec.mjs` 覆盖 canonical 预算钉、verdict 一致、OVER 归因红牌、空/缺台账守卫。首个时长实例：personal `build:official` 107s PASS 加 9h 分解为 defect-loop/vm-crash-retry/heavy-wait/publish-wave 段。

## Related

[长任务介入执行面](2026-12-15-long-task-intervention-execution-face.zh.md)拥有超预算派遣触发；[治理机械补救三面](2026-12-15-governance-mechanical-remedies.zh.md)共享治理台账。
