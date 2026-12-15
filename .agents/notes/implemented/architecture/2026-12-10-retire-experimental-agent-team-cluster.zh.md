# Agent Note: 退役实验性 Agent Teams 簇

Status: implemented

[English](2026-12-10-retire-experimental-agent-team-cluster.md) | 中文

## 问题

实验性 Agent Teams 簇（`packages/experimental/agent-team`、`tool-agent-team`、`client-ui-agent-team`、`agent-team-profile`、`agent-team-web-profile`）声明了与官方 `packages/team/agent-team` 相同的四个持久 Session event：`team/member`、`team/task`、`team/message/queued`、`team/message/delivered`。持久 envelope 类型只能有一个 owner，因此 `gen-persistence-catalog --check` 拒绝重复声明。

官方包拥有该能力：已提交的 persistence catalog 记录其 event，官方 base tag 携带它，base `cordis.patch.yml` 将它与 `packages/team/tool-agent-team`、`packages/client/ui-agent-team` 一起挂载。实验簇仅由 CI-only Playwright overlay `apps/web/tests/agent-team-panel.overlay.yml` 挂载；没有任何 shipped bundle 使用它。[0.2.3 适配器重架](2026-12-01-agent-teams-023-subagent-rebase.zh.md)保留了 fork 的可安装性，但 [teammate 即 subagent](../../archived/architecture/2026-10-15-agent-teams-as-subagents.md)是已交付的 Team 架构，fork 的 roster 与 peer mailbox 只作为官方包读取的历史记录存在。

## 决定

按用户批准退役整簇。移除五个包、CI overlay，以及专为隔离两份冲突 `Context.agentTeams` 声明而设的 `tsconfig.experimental-team.json` / `tsconfig.experimental-team.client.json` 编译面。官方 team 包是唯一 owner，[子系统页](../../../../docs/subsystems/agent-team.zh.md)记录其持久形式。

`RETIRED_BUNDLES` 收录两个 profile bundle。`agent-team-profile` 已在列；`agent-team-web-profile` 加入，因为 0.1.6/0.1.7-rc.1 发行版曾交付它，随后官方把两者合并为一个 bundle。app-boot 从旧 profile manifest 中移除两者，app-boot spec 覆盖两个名字。四个历史 event 类型保留在生成的已知词汇集合中，fork 写入的日志仍可读。

## 考虑过的替代方案

适配器重架后保留 fork 可以保住其 roster、mailbox 与按成员模型路由，但让一个持久 envelope 存在两个 owner，并保留一套没有任何 shipped profile 挂载的第二组合。重命名 fork 的 event 会为一个未挂载的簇分裂持久词汇。退役消除重复，且不触碰官方持久格式。

## 后果

- 簇的工作区路径别名、host/client 聚合引用与排除项、release family 期望、`minimumReleaseAgeExclude` 条目全部移除；lockfile 与生成 catalog 由各自脚本再生成。
- 运行时 invariant 注册表在仓内没有 consumer；capability-seams 页不再列出。
- `verify-client.mjs` 不再探测实验 client bundle 的 codec/inject 降级特征。
- `web-frontend-plus` 补丁不再在源码 mirror 中重建该 overlay。
- `invariants` seam 为未来 consumer 保留其注册表契约。

## 验证

`pnpm run verify-persistence-catalog` 绿。app-boot retired-bundle spec、release families spec、`package-patched-official` 通过；退役树上 frozen install 与 Plus 治理门禁通过。

## 相关

- [把实验性 Agent Teams 重新架到 0.2.3 subagent API](2026-12-01-agent-teams-023-subagent-rebase.zh.md)——被取代：其保留的 fork 已退役。
- [以实验性包名发布 Agent Teams](2026-08-18-experimental-agent-teams-packages.zh.md)——被取代：已发布的实验包被移除。
- [Agent Teams teammate 即 subagent](../../archived/architecture/2026-10-15-agent-teams-as-subagents.md)——官方 owner 实现的已交付架构。
- [Agent Teams](../feature/2026-08-05-agent-teams.zh.md)——部分被取代：其持久身份、mailbox 与 task 形式作为官方 owner 下可读的历史记录保留。
- [持久 teammate 模型路由与归档](../feature/2026-10-22-team-member-model-routes-and-archival.zh.md)——部分被取代：其 fork 专属 roster 字段仅存于历史日志。
