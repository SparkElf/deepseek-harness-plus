# Agent Note：长任务介入执行面

Status: implemented

[English](2026-12-15-long-task-intervention-execution-face.md) | 中文

## Problem

用户明令（2026-12-15）要求任一任务 active 超 1h 时 lead 派治理子代理介入审查流程根因并出提案报用户批。令文已在 `~/.dsh/AGENTS.md`，但无执行面：无触发测量约定、无输出模板、无判据、无归档台账。personal-next-batch registry-align 任务烧约 9h（2026-12-14 17:06 → 12-15 02:09 CST），六缺陷经五次生产发布（281→285）逐层撞出，根因是发布→消费循环从未端到端预演；其中约 3–4h 为可避免等待。只读 process-governance-audit 产出首个介入实例与提案 A–F；用户批 E+F，后补 G。

## Decision

执行面以本 Note＋治理台账落地，不改 lead 运行时。

- **触发测量。** lead 每检查点算各任务 active 时长（timeline active 起始→现在）。超 1h 且本任务未派过治理子代理→必派。构建超时长预算（[构建时长预算](2026-12-15-build-duration-budget-base-reuse.zh.md)）即触发同一派遣，不等 1h 阈值。
- **输出模板。** 治理子代理终报带下方骨架五段；lead 转用户批。
- **判据。** 串行缺陷暴露≥2 层→必提端到端预演门。单链串行试错烧时间→拆任务或换路径。并行度不足非瓶颈时不加并行（实证：瓶颈是发布→消费循环，非 CPU）。
- **台账。** 介入实例归档 `/root/.dsh/evidence/governance-ledger/instances/<date>-<task>/`，附 `instances.tsv` 索引行；timeline 任务挂治理子代理 task ID＋介入时刻＋结论。9h 时间账（`process-governance-audit/audit-report.md` §3）为首个归档实例。
- **边界。** 治理子代理只读：不改代码/生产/在途 worker 面。提案走 lead→用户批；实现走正规批（source→PR→master→build→publish→pin+libs→守卫 PASS→switch）。

### Output template skeleton

```markdown
# 治理介入终报：<task>
## ① 流程根因实证
<文件/行/提交锚点；每条根因附可复核命令>
## ② 治理提案
<预演门/设计 Note/inventory；每项唯一推荐＋理由>
## ③ 时间账分解
<active 起止；分段时长；标出可并行/可预演避免段>
## ④ 拆任务/换路径建议
<单链串行试错→拆/换；并行度不足非瓶颈时不加并行>
## ⑤ 编排失误盘点＋制度覆盖缺口
<失误 | 证据 | 已覆盖制度 | 缺口>
```

## Alternatives considered

**lead 运行时加新工具或自动派遣定时器。** 拒：令是 lead 检查点纪律；定时器徒增用户未要求的运行时面，检查点计算无需新工具。

**仅按任务证据目录（`<task>-governance/`）归档。** 拒，改用集中 `governance-ledger/`，使跨任务 ROI（每次介入的可避免小时数）在一处可核；按任务审查目录仍为源证据。

**把每个 >1h 任务都当缺陷。** 拒：判据区分串行缺陷暴露与正当长任务；介入审根因，不预设有错。

## Consequences

lead 承担每检查点测量职责；超预算构建即停即报，不烧到 1h 标记。首实例量化规则 ROI：9h 中约 3–4h 为可预演避免等待。不改 lead 运行时；支撑判据的机械面见[治理机械补救三面](2026-12-15-governance-mechanical-remedies.zh.md)与[构建时长预算](2026-12-15-build-duration-budget-base-reuse.zh.md) Note。

## Testing

首实例归档 `/root/.dsh/evidence/governance-ledger/instances/2026-12-15-personal-next-batch-registry-align/`（audit-report 副本、实例元数据、`instances.tsv` 行）。支撑机械面的已执行 spec：`scripts/deploy/check-staged-attribution.spec.mjs`、`scripts/deploy/check-build-duration.spec.mjs`、`scripts/deploy/dsh-plus-mirror-reuse.spec.mjs`、`scripts/deploy/build-workspace-image.spec.mjs` 的 wrapper errexit 块。

## Related

源证据：`/root/.dsh/evidence/process-governance-audit/`（audit-report.md＋governance-proposals.md）。[共享 manifest 归属 Note](2026-12-15-shared-manifest-commit-ownership-check.zh.md)拥有 staged 归属核对所机械化的提交归属纪律。
