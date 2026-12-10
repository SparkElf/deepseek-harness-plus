# Agent Note: Resident avatar bind compares the deployment default preset, not the plugin context

Status: implemented

[English](2026-12-10-resident-avatar-default-preset.md) | 中文

## 问题

[头像功能](../feature/2026-12-10-proactive-resident-super-avatar.zh.md) shipped 的 resident 超级头像绑定在生产 personal 组合里静默永不触发。`dressSession` 以 `current === composedPreset(ctx)` 门控绑定，其中 `ctx` 是 proactive 插件自身 context。`composedPreset` 读 `generationFor(ctx)?.mount.presetId`；插件 context 不挂在 preset generation 下，故即使 resident 会话跑部署默认（`'standard'`）也返回 `undefined`。记录 preset `'standard'` 永不等于 `undefined`，绑定被跳过、行无头像。隔离验收只因 fake 留记录 preset 为 null、走 `current === null` 分支而通过。

## 决策

绑定改以 preset registry 的 `defaultId`（`selectedDefault ?? default`）——即 `composeFallback` 给未命名 preset 会话绑定时的同一来源——比对记录 preset。`dressSession` 在记录 preset 为 null 或等于 `defaultId` 时绑 `RESIDENT_PRESET`；记录 preset 不同（用户选择）受尊重，跳过记 warn 日志而非静默。`AgentPresetsFace` 增 `defaultId` 成员。已开轮且 preset 仍为默认的会话无法重选（`select` 以 `agent-preset/locked` 拒绝已开轮）；该失败记日志，正规迁移是归档重建清理杆——新建空白 resident 可供绑定 select。

## 曾考虑的替代方案

- **比对 `composedPreset(agent.ctx)`（会话 agent context）。** 可行（agent ctx 挂在 preset generation 下），但它读 agent 当前跑的 preset 而非「用户未选择的部署默认」；`defaultId` 直接表达「用户未选 preset」且与 `composeFallback` 自身默认来源一致。
- **保留 `composedPreset(pluginCtx)` 并特判 undefined。** 否决：把「插件不组合 preset」与「会话不跑默认」混为一谈，正是生产错配。

## 后果

绑定在生产 personal 组合触发（记录 `'standard'` 等于 `defaultId`），新建 resident 戴超级头像；用户选过 preset 的跳过可在日志观测。修复限于 proactive 插件绑定条件与 face；bot-agent 与头像渲染链不变。

## 测试

Focused plugin.spec 增生产组合回归（插件 ctx 不组合 preset、`defaultId='standard'`、记录 `'standard'`→绑定）、null-preset 绑定、无默认配置时 null 绑定、用户选过跳过并断言 warn。fake `agentPresets.composedPreset` 返回 undefined 以镜像生产插件 context。46 插件测试绿。

## 相关

- [Proactive resident 超级头像](../feature/2026-12-10-proactive-resident-super-avatar.zh.md)——本修复纠正其绑定条件。
