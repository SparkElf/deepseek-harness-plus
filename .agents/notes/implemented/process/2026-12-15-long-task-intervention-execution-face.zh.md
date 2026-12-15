# Agent Note：任务超过 30 分钟未结束时的介入办法

Status: implemented

[English](2026-12-15-long-task-intervention-execution-face.md) | 中文

## Problem

用户明令（2026-12-15）要求：一般任务应在 30 分钟内完成；任一任务处于进行中（active）超过 30 分钟时，由 lead 派治理子代理检查流程上的根本原因，并把改进提议报用户批准。该规定已写在 `~/.dsh/AGENTS.md`，但没有具体执行办法：没有测量触发时长的约定、没有输出模板、没有判定标准，也没有归档记录表。personal-next-batch registry-align 任务花了约 9 小时（2026-12-14 17:06 → 12-15 02:09 CST），六类缺陷在五次生产发布（281→285）中逐个暴露，根本原因是发布后由下一次发布安装使用的流程从未从头到尾完整试装一遍；其中约 3–4 小时本来是可以省掉的等待。只读的 process-governance-audit 给出了首个介入记录和提案 A–F；用户批准了 E+F，之后又补充了 G。

## Decision

执行办法由本 Note 和治理记录表落地，不改 lead 运行时。

- **触发测量。** lead 在每个检查点计算各任务处于进行中的时长（从 timeline 标记 active 起到现在）。超过 30 分钟且本任务还没派过治理子代理，就必须派。构建耗时超过时长预算（[构建时长预算](2026-12-15-build-duration-budget-base-reuse.zh.md)）时立即按同一规则派人，不等 30 分钟门槛。
- **输出模板。** 治理子代理的最终报告包含下方骨架的五段；lead 转交用户批准。
- **判定标准。** 如果缺陷要一层一层串行暴露（至少两层）→ 必须提议在发布前完整试装一遍的检查。如果一条路靠反复试错耗时间 → 拆开任务或换做法。并行度不够不是瓶颈时，不要加并行（实测：瓶颈是发布后到下一次发布的反复循环，不是 CPU）。
- **记录表。** 介入记录归档在 `/root/.dsh/evidence/governance-ledger/instances/<date>-<task>/`，并在 `instances.tsv` 里加一行索引；timeline 任务上记录治理子代理的 task ID、介入时间和结论。9 小时任务的时间分解（`process-governance-audit/audit-report.md` §3）是首个归档记录。
- **边界。** 治理子代理只读：不改代码、生产环境，也不动在途 worker 的改动。提案经 lead 转用户批准；实现走正常流程（source→PR→master→build→publish→pin+libs→守卫 PASS→switch）。

### Output template skeleton

```markdown
# 治理介入最终报告：<task>
## ① 流程根本原因与证据
<文件/行/提交位置；每条原因附可复核命令>
## ② 改进提议
<发布前完整试装检查/设计 Note/汇总清单；每项唯一推荐＋理由>
## ③ 耗时分解
<active 起止；各段时长；标出可并行或可提前试装省掉的时段>
## ④ 拆任务/换做法建议
<一条路反复试错→拆开/换路；并行度不够不是瓶颈时不加并行>
## ⑤ 任务安排失误与规则缺口
<失误 | 证据 | 已有规则 | 缺口>
```

## Alternatives considered

**在 lead 运行时里加新工具或自动派遣定时器。** 拒：这条要求是 lead 在检查点要执行的纪律；定时器会增加用户没有要求的运行时功能，而在检查点计算时长不需要新工具。

**只把证据存在各任务的目录（`<task>-governance/`）。** 拒，改用集中的 `governance-ledger/`，这样每次介入能省下多少小时可以在一处查看；按任务的审查目录仍是原始证据。

**把每个超过 30 分钟的任务都当作有问题。** 拒：判定标准区分「缺陷一个接一个暴露」和本来就该花长时间的任务；介入只检查根本原因，不预设谁做错了。

## Consequences

lead 承担在每个检查点测量时长的职责；构建超出预算就立即停下并上报，不等任务耗到 30 分钟再标记。首个记录量化了这条规则的价值：9 小时里约 3–4 小时是发布前完整试装一遍就能省掉的等待。不改 lead 运行时；支撑判定标准的自动检查见[治理自动检查的三项措施](2026-12-15-governance-mechanical-remedies.zh.md)与[构建时长预算](2026-12-15-build-duration-budget-base-reuse.zh.md) Note。

## Testing

首个记录归档在 `/root/.dsh/evidence/governance-ledger/instances/2026-12-15-personal-next-batch-registry-align/`（audit-report 副本、记录元数据、`instances.tsv` 行）。支撑自动检查、已经实际运行过的测试：`scripts/deploy/check-staged-attribution.spec.mjs`、`scripts/deploy/check-build-duration.spec.mjs`、`scripts/deploy/dsh-plus-mirror-reuse.spec.mjs`、`scripts/deploy/build-workspace-image.spec.mjs` 的 wrapper errexit 部分。

## Related

源证据：`/root/.dsh/evidence/process-governance-audit/`（audit-report.md＋governance-proposals.md）。[共享 manifest 提交归属 Note](2026-12-15-shared-manifest-commit-ownership-check.zh.md) 规定了提交前确认每行改动归属的规则，`scripts/deploy/check-staged-attribution.mjs` 按该规则自动检查。
