# Agent Note: Plus 挂载 LiveShare 与会话自动续跑，并退役 Supervisor 恢复

Status: implemented

[English](2026-12-06-plus-liveshare-auto-resume-supervisor-recovery.md) | 中文

## 问题

Plus 各版本此前只挂载 `@sparkelf/dsh-plugin-supervisor` 做重启恢复，而三个官方包未被挂载：`@deepseek-ai/dsh-experimental-liveshare`（经 Relay 分享会话）、其线路库 `@deepseek-ai/dsh-experimental-liveshare-protocol`，以及 `@deepseek-ai/dsh-session-auto-resume`（续跑被 Host 重启中断的会话）。LiveShare owner 构建已通过 patch set redirect 重发布，所以每个版本都安装了它，却没有 bundle 行挂载它。

Supervisor 恢复提示词与会话自动续跑重叠：两者都会给被重启中断的会话发一条续跑消息。Supervisor daemon 在置 Web ready 前硬等其恢复端点，所以端点与 daemon 的 capture/recover 步骤是一个耦合能力，而非两个独立能力。

## 决定

每个 Plus 版本（personal、team、intranet-team）与受审的 profile bundle 列表都挂载 `@deepseek-ai/dsh-experimental-liveshare` 与 `@deepseek-ai/dsh-session-auto-resume`，并把三个包——LiveShare、其协议库、会话自动续跑——都 pin 在运行时世代 `0.2.3-alpha.4`。LiveShare 经既有的 `@sparkelf` 重发布 redirect 安装；协议库与会话自动续跑从官方已发布构建安装。两个新 bundle 行在每个版本里都排在 `@sparkelf/dsh-plus` 之前，使 Plus patch 层能触及这些 bundle 插入的行。

会话自动续跑是续跑被中断会话的唯一 owner。Plus patch 层把它的行设为 `policy: resume` 与 `unsettledPolicy: resume`，使稳定重启与崩溃循环都自动续跑。恢复编排语义——把已暂停目标重新置执行、续派被中断的子代理——由部署的全局唤醒规则承载，而非一条续跑提示词。

Supervisor 恢复端点按 phase3 simplify 从每个 Plus 版本退役。`@sparkelf/dsh-plugin-supervisor` 0.1.21 删除了 `plus-supervisor-recovery` Host 插件、其 bundle patch，以及 daemon 的 `waitForRecoveryEntry`、capture、recover、recovery-pending 步骤；进程编排、respawn、进度页与 profile guard 保留。该包退出每个版本的 bundle 列表，仍以 daemon-only 发布 pin 留在 package 列表，使 daemon 可执行文件照常安装。这退役了 [Plus Supervisor 包提案](../../proposed/architecture/2026-09-02-plus-supervisor-packages.zh.md) 的恢复部分，其 daemon 编排与包归属仍然存续。合并后的 0.1.23 包同时为仍挂载包装的 dataops-web 组合提供 endpoint 模式；Plus 各版本保持 daemon-only 模式，该双语义契约由[四包源线合并](2026-12-10-four-package-source-line-merge.zh.md)承载。

## 备选方案

**保留 Supervisor 恢复提示词，并以 `policy: ask` 挂载自动续跑。** 自动续跑在别的 Turn 开启时会移出待决卡片项，所以 Supervisor 提示词会续跑会话一次、卡片随之清空。这保留了 plus 专属中文提示词，但留下两个续跑 owner，以及用户决策先于 Supervisor 提示词的竞态窗口。在用户选择退役端点并改由全局承载恢复语义后，此方案落选。

**只删 Host 端点、daemon 原样保留。** daemon 的 `startWeb` 轮询恢复端点直到应答，所以没有该端点的 Web profile 永远不会 ready，每次重启都挂死。该耦合迫使在同一次改动里简化 daemon。

**以 Plus 续跑提示词把会话自动续跑重发布到 `@sparkelf`。** 新的补丁载体会保留中文提示词文本，但增加一个重发布构建与一条基座能力并不需要的 patch 条目。改由全局唤醒规则承载语义。

## 后果

被重启中断的会话只被续跑一次，由自动续跑负责，无论重启是受控还是崩溃。Supervisor 不再直接唤醒近期活跃的空闲会话或子代理会话；全局唤醒规则从父会话续派子代理。daemon 在端口监听即置 Web ready，而非等恢复端点可用。

部署顺序是真实约束：0.1.21 daemon 必须先于或随同丢弃 Supervisor host bundle 的 Web profile 更新，因为 0.1.20 daemon 会等待新 profile 不再挂载的端点。0.1.21 daemon 对仍挂载该未用端点的旧 profile 也能工作，所以先更新 daemon 是安全的。

## 测试

Plus 治理门禁与 plus bundle 套件在该 manifest 改动上通过。版本投影 pin 了三个包并把自动续跑排在 Plus 之前，组合后的 patch 行读到 `policy: resume` 与 `unsettledPolicy: resume`。Supervisor 0.1.21 构建成功、node 测试通过、pack 校验通过，且对一个没有恢复端点的 Web 服务器做的 daemon 冒烟能 ready 并 restart，不写 recovery-pending。
