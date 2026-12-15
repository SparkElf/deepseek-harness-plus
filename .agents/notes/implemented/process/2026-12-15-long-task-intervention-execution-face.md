# Agent Note: Long-task intervention execution face

Status: implemented

English | [中文](2026-12-15-long-task-intervention-execution-face.zh.md)

## Problem

The standing order (user 2026-12-15) requires the lead to dispatch a governance subagent when any task stays active over one hour, review the process root cause, and bring proposals to the user. The order text lives in `~/.dsh/AGENTS.md` but had no execution face: no measurement convention, no output template, no decision criteria, no archival ledger. The personal-next-batch registry-align task burned about 9h (2026-12-14 17:06 → 12-15 02:09 CST) exposing six install-chain defects across five production releases (281→285) because the publish→consume loop was never rehearsed end to end; about 3–4h of that was avoidable waiting. The read-only process-governance-audit produced the first intervention instance and proposals A–F; the user approved E+F and later added G.

## Decision

The execution face lands as this Note plus the governance ledger, not as a lead runtime change.

- **Trigger measurement.** At every checkpoint the lead computes each task's active duration (timeline active start → now). A task over 1h that has not yet had a governance subagent dispatched gets one. A build over its duration budget ([build duration budget](2026-12-15-build-duration-budget-base-reuse.md)) triggers the same dispatch immediately, without waiting for the 1h threshold.
- **Output template.** The governance subagent's final report carries the five sections in the skeleton below; the lead forwards it to the user for approval.
- **Criteria.** Serial defect exposure ≥2 layers → must propose an end-to-end rehearsal gate. Single-chain serial trial-and-error burning time → split the task or change path. Do not add parallelism when it is not the bottleneck (evidenced: the bottleneck was the publish→consume loop, not CPU).
- **Ledger.** Intervention instances archive under `/root/.dsh/evidence/governance-ledger/instances/<date>-<task>/` with an `instances.tsv` index row; the timeline task carries the governance subagent task ID, intervention time, and conclusion. The 9h time account (`process-governance-audit/audit-report.md` §3) is the first archived instance.
- **Boundary.** The governance subagent is read-only: no code, production, or in-flight worker changes. Proposals go lead → user approval; implementation rides a regular batch (source→PR→master→build→publish→pin+libs→guard PASS→switch).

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

**New tooling or an auto-dispatch timer in the lead runtime.** Rejected: the order is a lead checkpoint discipline; a timer adds runtime surface the user did not ask for, and the checkpoint computation needs no new tool.

**Per-task evidence dir only (`<task>-governance/`).** Rejected in favor of the centralized `governance-ledger/` so cross-task ROI (avoidable hours per intervention) is accountable in one place; the per-task audit dir remains the source evidence.

**Treat every >1h task as defective.** Rejected: the criteria separate serial-defect exposure from legitimately long work; the intervention reviews root cause, it does not presume fault.

## Consequences

The lead carries a per-checkpoint measurement duty; over-budget builds stop and report immediately rather than burning to the 1h mark. The first instance quantifies the rule's ROI: about 3–4h of the 9h was rehearsal-avoidable waiting. No lead runtime changes; the mechanical faces that back the criteria live in the [governance mechanical remedies](2026-12-15-governance-mechanical-remedies.md) and [build duration budget](2026-12-15-build-duration-budget-base-reuse.md) Notes.

## Testing

The first instance is archived at `/root/.dsh/evidence/governance-ledger/instances/2026-12-15-personal-next-batch-registry-align/` (audit-report copy, instance metadata, `instances.tsv` row). The executed specs backing the mechanical faces are `scripts/deploy/check-staged-attribution.spec.mjs`, `scripts/deploy/check-build-duration.spec.mjs`, `scripts/deploy/dsh-plus-mirror-reuse.spec.mjs`, and the wrapper errexit block in `scripts/deploy/build-workspace-image.spec.mjs`.

## Related

Source evidence: `/root/.dsh/evidence/process-governance-audit/` (audit-report.md + governance-proposals.md). The [shared-manifest ownership note](2026-12-15-shared-manifest-commit-ownership-check.md) owns the commit-ownership discipline the staged-attribution checker mechanizes.
