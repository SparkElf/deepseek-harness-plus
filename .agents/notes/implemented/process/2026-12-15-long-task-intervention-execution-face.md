# Agent Note: Intervention procedure for a task that runs over 30 minutes

Status: implemented

English | [中文](2026-12-15-long-task-intervention-execution-face.zh.md)

## Problem

The standing user instruction (2026-12-15) is that an ordinary task should finish within 30 minutes; when any task stays active for more than 30 minutes, the lead sends a governance subagent to review the process root cause and brings improvement proposals to the user. The instruction is already in `~/.dsh/AGENTS.md`, but had no concrete way to carry it out: no agreed measurement for triggering, no output template, no decision criteria, and no archive record table. The personal-next-batch registry-align task took about 9 hours (2026-12-14 17:06 → 12-15 02:09 CST); six kinds of defects surfaced one after another across five production releases (281→285), because the loop from publishing a release to installing it in the next release was never tried end to end; about 3–4 hours of that was avoidable waiting. The read-only process-governance-audit produced the first intervention record and proposals A–F; the user approved E+F and later added G.

## Decision

This Note and the governance record table put the procedure in place; no lead runtime change.

- **When to trigger.** At every checkpoint the lead measures how long each task has been active (from the time timeline marks it active to now). A task over 30 minutes that has not yet had a governance subagent dispatched gets one. A build that goes over its duration budget ([build duration budget](2026-12-15-build-duration-budget-base-reuse.md)) triggers the same dispatch immediately, without waiting for the 30-minute threshold.
- **Output template.** The governance subagent's final report contains the five sections in the skeleton below; the lead forwards it to the user for approval.
- **Decision criteria.** If defects surface one layer at a time in sequence (two or more layers) → the subagent must propose a check that fully trial-installs the release before publishing. If one path is burning time through repeated trial and error → split the task or change approach. Do not add parallelism when it is not the bottleneck (measured: the bottleneck was the publish-then-consume loop, not CPU).
- **Record table.** Intervention records are archived under `/root/.dsh/evidence/governance-ledger/instances/<date>-<task>/` with an index row in `instances.tsv`; the timeline task records the governance subagent task ID, the intervention time, and the conclusion. The 9-hour time breakdown (`process-governance-audit/audit-report.md` §3) is the first archived record.
- **Boundary.** The governance subagent is read-only: it does not change code, production, or another worker's in-progress work. Proposals go from the lead to the user for approval; implementation follows the normal flow (source→PR→master→build→publish→pin+libs→guard PASS→switch).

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

**A new tool or an automatic dispatch timer in the lead runtime.** Rejected: this instruction is a discipline the lead follows at checkpoints; a timer adds runtime functionality the user did not ask for, and measuring at checkpoints needs no new tool.

**Store evidence only in each task's directory (`<task>-governance/`).** Rejected in favor of the shared `governance-ledger/` directory, so how many hours each intervention can save can be checked in one place; the per-task review directory still holds the source evidence.

**Treat every task over 30 minutes as a problem.** Rejected: the criteria separate defects that surface one after another from work that legitimately takes long; an intervention reviews the root cause and does not assume someone made a mistake.

## Consequences

The lead measures active time at every checkpoint; a build over its budget stops and reports immediately instead of waiting until the task crosses the 30-minute mark. The first record puts a number on the rule's value: about 3–4 hours of the 9 hours was waiting that a full trial install before publishing could have avoided. No lead runtime changes; the automated checks that support the criteria are described in the [three automated governance checks](2026-12-15-governance-mechanical-remedies.md) and [build duration budget](2026-12-15-build-duration-budget-base-reuse.md) Notes.

## Testing

The first record is archived at `/root/.dsh/evidence/governance-ledger/instances/2026-12-15-personal-next-batch-registry-align/` (audit-report copy, record metadata, `instances.tsv` row). The specs that back the automated checks and have been run are `scripts/deploy/check-staged-attribution.spec.mjs`, `scripts/deploy/check-build-duration.spec.mjs`, `scripts/deploy/dsh-plus-mirror-reuse.spec.mjs`, and the wrapper errexit part of `scripts/deploy/build-workspace-image.spec.mjs`.

## Related

Source evidence: `/root/.dsh/evidence/process-governance-audit/` (audit-report.md + governance-proposals.md). The [shared-manifest ownership note](2026-12-15-shared-manifest-commit-ownership-check.md) defines the rule for confirming who owns each line of a change before commit; the staged-attribution script checks it automatically.
