# Agent Note: 为派生权限状态具名，但不将其列为可选项

Status: implemented

[English](2026-12-06-permission-display-only-presets.md) | 中文

## 问题

base bundle 把 Full access 组合为 `approval: allow`，而 subagent seam 把委派子代理钉成父级沙箱加 `approval: never`。该组合不匹配任何可切换预设，于是委派子会话派生出 `custom`，composer 显示英文 "Custom" 标签。一份部署-local profile patch 通过配置带英文标签的 `delegated-full-access` 预设给该状态具名；由于进程目录把每个配置预设都列为切换目标，该条目以英文、无图标的行泄漏进每个会话的权限菜单。

## 决策

- `PresetSpec.selectable?: boolean`（默认 `true`）。`false` 仅为派生状态具名显示：`names`、`/permission` 命令表、`set()`/`setPreset` 与 `catalog().defaultOptions` 排除它，而 `derive()` 仍匹配它，使当前值携带该名字。`catalog().options` 携带它并标记 `selectable: false`，供客户端标记当前值。
- 仅供显示的 `defaultPreset` 在插件加载与设置读取时显式失败。
- 客户端选择面（composer 菜单与 slash 选择器）过滤 `selectable === false`；入口与当前值查找保留完整目录。
- base bundle 配置 `delegated-full-access`（`danger-full-access` + `never`，`selectable: false`），使用中文产品标签「委托完全权限」与中文 description。配置预设的展示信息仍归 Host 所有；shipped locale 字典只拥有固定协议身份（`auto`、内置预设）。

## 考虑过的替代方案

**移除部署预设。** 委派子会话恢复英文 `custom` 入口，并丢掉具名所要提供的委派边界解释。

**保留可切换并翻译标签。** 让人类把自己的会话钉到委派「按设计拒绝」边界上，并把仅限子代理的状态呈现为用户选项；缺陷在于一个本不该成为选项的条目。

**为 delegated id 建客户端 locale key。** 把部署配置的预设 key 硬编码进 shipped 客户端 copy；locale-owned copy 规则约束客户端代码，而配置预设的展示信息按设计归 Host 所有。

**像 `custom` 一样的保留派生身份。** 需要在共享旋钮折叠中感知委派来源，并会在 full 预设本就使用 `never` 的部署里遮蔽 Full access；配置开关让该机制保持部署可选。

## 后果

目录 wire 增加可选 `selectable` 字段；缺省即视为可切换，旧客户端仍把每个条目当作选项。配置了英文条目的部署必须在同一发布窗口更新 profile patch；plus-129 profile patch 携带中文仅供显示条目。设置行绝不提供仅供显示的状态，因为 `defaultOptions` 在 Host 侧排除它们。

## 测试

`packages/interaction/permission-presets/tests/permission-presets.spec.ts`（"display-only presets"）固定目录/默认值/names 排除、钉死组合的当前值具名、`set()` 与 Remote 拒绝且不写入、加载时拒绝仅供显示的默认值。`permission-select.client.spec.tsx` 固定菜单过滤与仅供显示当前值的标签和 tooltip；`browser-plugin.client.spec.ts` 固定 slash 选择器过滤。

## 相关

- [权限预设子系统](../../../docs/subsystems/permission-presets.md)——该开关扩展的目录与当前选择约定。
- [历史沙箱切换设计](../../archived/feature/2026-07-06-sandbox.md)——原始旋钮组合依据。