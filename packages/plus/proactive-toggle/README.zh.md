---
description: "主动型智能体通用设置总开关：proactive.enabled 实时字段、设置行与 schedule 联动兜底。"
kind: "package-reference"
---

# @sparkelf/dsh-proactive-toggle

[English](README.md) | 中文

<a id="summary"></a>
## 概述

主动型智能体总开关：通用设置里的一行 switch，读写实时 settings 字段 `proactive.enabled`（namespace `proactive`，默认 `true`）。关闭即暂停主动型自动化，开启即恢复。普通记忆、记忆守护与日常召回完全不受影响。

<a id="what-it-does"></a>
## 功能

- **settings 字段**：host 半区在 profile entry `proactive` 上声明 volatile Config 字段 `enabled: boolean`，设置 → 通用即可实时编辑，不重挂插件。
- **通用设置行**：client 半区注册 switch 行（`settings.general.item`，order 20），含标题、scope 说明与信息提示（tooltip 列明关闭/开启各改变什么）。仅当宿主提供 `proactive` namespace 时该行存在。
- **联动**：每次被接受的变更，host 半区在 proactive 包的 `proactiveAgent.applyEnabled(enabled)` 服务挂载时调用它——schedule 暂停/恢复、bundled 技能 invocation、感知门控与 toggle summary 的唯一执行者。
- **兜底**：proactive 包缺席时，host 半区按约定前缀 `proactive:` 枚举 schedule（守护与普通任务绝不命中）暂停/恢复，并在 `<DSH_HOME>/.memory/users/local/proactive-agent/summary/` 记一份 summary。技能与感知门控始终由各自包自读 settings key。

<a id="table-of-contents"></a>
## 目录

- [功能](#what-it-does)
- [设计](#design)
- [安装](#install)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

------

<a id="design"></a>
## 设计

host 半区是函数插件，volatile `enabled` 字段即 settings key 本身；`loader/volatile-update` 监听器比较实时值与上次已应用值，每次被接受的变更只跑一次联动。执行者按结构化方式消费（`ctx.get('proactiveAgent')` 加函数检查），因为 proactive 包独立发布，两个 release 之间不加 import 边。兜底枚举 `schedule.catalog()` 只编辑前缀命中的任务：off 时 `active → paused`，on 时 `paused → active`；`ended` 任务保持 ended。被拒绝的编辑记日志并跳过。兜底 summary 仅在本轮至少改变一个任务时写入，且执行者挂载时绝不写，保持 proactive 包为 summary 单写者。

client 半区沿用 `ui-action-cards` 设置行模式：`configForms.get('proactive')` 提供被接受值，`form.set('enabled', …)` 写入；写入被拒或失败时保留被接受值并显示错误。entry 注册 `settings.configure({ auto: false })`，不生成重复的插件页。

<a id="install"></a>
## 安装

Plus bundle 以 entry id `proactive`（即 settings namespace）挂载 host 半区；client 半区由 `dsh.client` 声明、Web shell 加载。设置行位于 设置 → 通用设置 → 常规。

<a id="model-experience"></a>
## 模型体验

#### 模型看到什么

无直接内容：本插件不加 prompt 段、工具或技能。其效果仅经读 `proactive.enabled` 的包到达模型——proactive 包的技能目录与 schedule 投递、知识库感知 gate。

#### Token 影响

无。本包自身不增删任何模型可见输入。

#### KV Cache 影响

无。开关不改任何 prompt 前缀；下游包自行决定其门控对各自段的影响。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- 兜底按个人版 `local` 记忆用户落盘；其他用户 id 且未挂 proactive 包的部署，其兜底 summary 记在 `local` 下。执行者路径无此假设。
- 兜底不改 proactive-agent 技能文件：bundled 技能 invocation 由其所属包读 settings key 门控，文件系统技能副本由技能中心自己的开关管理。
