# Agent Note: 合并流 standing orders 与 merge queue 可行性

Status: implemented

[English](2026-12-14-merge-flow-standing-orders.md) | 中文

## 问题

本会话约 20 个 PR 加约 8 次 rebase 重跑，每轮付 9–12 分钟 hosted CI；每次 BEHIND 刷新还代价一次 worker→lead 裁量往返（10+ 轮可预测往返）加一次全量 CI 重跑。GitHub merge queue 是候选：它串行化合并、把每个条目自动 rebase 到 master、每个 merge group 跑一次 CI 而非每次 rebase 跑一次。

## 决策

**当前 house 保护下 merge queue 不可行。** 证据（`gh api`，2026-12-14）：

- master ruleset（id 20839256）要求状态检查 `PR scope` 与 `Checks`，并带严格 up-to-date 策略；前幻影 contexts `Required PR evidence` 与 `Diff and composition metadata`（下方证据所引）的退役归 [ruleset 对齐决策](2026-12-14-master-ruleset-align-real-checks.zh.md)。
- 本仓没有任何 workflow、脚本或宿主工具发布这两个 context：PR #947 的 head commit 与 master 合并 commit 只携带 github-actions check runs（declarations、pack、contracts、PR scope、Dependency layout、issue workflows）；两个 required context 均不出现。每次合并都经 `gh pr merge --admin` 绕过落地。
- GitHub merge queue 在 merge-group head SHA 上等齐 required checks。无发布者时，启用的队列永久停滞；继续 `--admin` 合并则完全绕过队列。要启用需为两个幻影 check 新建 `merge_group` 发布者、给 ci/release workflows 加 `merge_group` 触发、并改 house 合并流——成本超过收益，且单身份加权批准约束不变。
- 幻影 check 治理已落地于 [ruleset 对齐决策](2026-12-14-master-ruleset-align-real-checks.zh.md)：required contexts 为真实的 `PR scope` 与 `Checks`。merge queue 仍不可行——ci workflows 无 `merge_group` 触发，单身份加权批准约束不变。

**Standing orders 替代队列的串行化收益：**

1. Worker 自动 rebase：合并态为 BEHIND 的 PR rebase 到 `origin/master`，核对远端移动后以 `--force-with-lease` 推送——无裁量往返。[rebase 理据 note](2026-08-02-native-github-stacks-and-optional-rebases.zh.md) 仍是 lease 保护与重写后再审计的权威。
2. Lead 绿即合：lead watch checks，通过且满足批准即合，不等 worker ping。
3. Wave 单集成枝：同波相关改动合一个集成 PR（一次 CI、一个 rebase 面）；独立面保持分开 PR。

## 曾考虑的替代

**现在启用 merge queue。** 拒绝：幻影 required checks 使队列停滞（上述证据）。

**为幻影 check 建 merge_group 发布者。** 本批拒绝：这两个 check 在本 fork 的预期断言未定义（从未有发布者）；幻影治理 task 以 ruleset 对齐真实检查面收口，而非新建发布者。

**每次 rebase 前继续请示。** 拒绝：每会话 10+ 轮可预测往返，每轮代价一次 CI 重跑墙。

## 后果

BEHIND 刷新代价一次 rebase＋一次 CI 跑、无人工往返；lead 合并延迟从 worker-ping-bound 降为 check-bound。Wave 批处理把 N 个相关 PR 的 N 次 CI 与 N 个 rebase 面降为一。量化预期：约 8 rebase 轮 ×（9–12 分钟 CI＋10–15 分钟往返）≈ 每此形状会话省 2.5–3.5 小时；wave 批处理每波省 (N−1)×CI 墙。Standing orders 记录于根 AGENTS.md（PR history 约定）与下方 runbook。

## Runbook

Worker，开 PR 或刷新时：

1. 读合并态（`gh pr view <n> --json mergeStateStatus`，GraphQL 不可用时用 REST `repos/.../pulls/<n>`）。
2. BEHIND → `git fetch origin master && git rebase origin/master`，核对远端移动，再 `git push --force-with-lease`；远端意外移动则中止。
3. 重跑外向 diff 所需的 focused checks（dsh-pre-push-checks）；推送触发 CI。
4. 不为合并就绪 ping lead；lead 在 watch。

Lead，watch 时：

1. 经后台 job 或周期状态读 watch PR checks（不 busy-poll）。
2. 绿＋批准满足 → 立即合（按 house 流 `--admin`）；不等 worker ping。
3. 合并后通知因此 BEHIND 的 worker；其按 order 1 自动 rebase。

Wave 规划：

1. 把相关改动（同机制或同面）归入一个集成 PR。
2. 独立面保持分开；核对无文件交集，使合并序无需互相 rebase。
