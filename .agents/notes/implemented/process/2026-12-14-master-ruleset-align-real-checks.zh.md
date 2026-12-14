# Agent Note: master required checks 对齐真实 CI 检查面

Status: implemented

[English](2026-12-14-master-ruleset-align-real-checks.md) | 中文

## 问题

master ruleset（`plus-main-protection`，id 20839256）在严格 up-to-date 策略下要求状态 context `Required PR evidence` 与 `Diff and composition metadata`，但本 fork 没有任何 workflow、脚本或宿主工具发布这两个 context：全仓 grep 零发布者，字符串仅溯源到重建前历史。真实 PR 检查面是 ci.yml 的 `PR scope`（`pr-scope` job）与 `Checks`（`checks` job）。幻影 context 因此提供零保护，同时使一切正常合并在结构上不可能：所有合并都经唯一 bypass actor（SparkElf，`pull_request` 模式）走 `gh pr merge --admin`。[合并流 standing orders](2026-12-14-merge-flow-standing-orders.zh.md) 记录了该发现并把治理留给本 task。加权批准（2 分、作者不计分）同样无服务端强制：其发布者 workflow（`weighted-approval.yml`、`weighted-approval-review-event.yml`）已在 CI cleanup 移除，且部署唯一 gh 身份（SparkElf）作者 0 分、非作者 1 分，本地永达不到阈值。

## 决定

用户批准（2026-12-14，chat 明确回答经 lead 转达：「用户已批选项 B＝ruleset 对齐实际检查面」）把 ruleset 的 `required_status_checks` contexts 对齐到 ci.yml 实际发布的检查：`PR scope` 与 `Checks`。PUT 仅替换 contexts 数组；strict 策略、`pull_request` 规则、deletion/non-fast-forward 规则、enforcement、conditions 与 SparkElf bypass actor 逐字节保留（前后 JSON diff 核证）。bypass 保留并在 [.github/AGENTS.md](../../../../.github/AGENTS.md) 显式文档化为 agent 波的合并路径。加权批准服务端强制为可选后续（单个发布者 job 发布 `Weighted approval` context）；真两方审查须用户配置第二身份（如 reviewerPoints 表内 bot 账号），不在本变更范围。

## 备选与否决

**为幻影 context 新建发布者（选项 A）。** 当前拒绝：这两个 context 在本 fork 的预期断言未定义，新建等于重建 cleanup 刚退役的 CI 面，且 strict up-to-date 策略抬高 agent 波 rebase 频率。保留为仅针对加权批准的最小化可选后续。

**保留幻影 context。** 否决：零保护＋每次合并结构性依赖 admin bypass；该规则误表述了 CI 实际强制的内容。

**移除 SparkElf bypass actor。** 否决：单本地身份下任何 PR 都达不到批准阈值，移除 bypass 会死锁 agent 波合并；用户选择保留并文档化。

## 后果

绿 PR 发布 `PR scope` 与 `Checks` 即满足 status-checks 规则、无需 bypass；剩余合并门是 `pull_request` 评审规则。agent 波合并保留文档化的 `--admin` 路径（作者身份不能自批）。加权批准仍由评审纪律与 approval-policy 测试而非服务端强制；缺口记录于本 note 与 .github/AGENTS.md，直到可选后续落地。standing orders 的 merge queue 不可行结论不变：ci workflows 仍无 `merge_group` 触发。
