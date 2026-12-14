# Agent Note: 退役委派权限预设及其仅供显示 gate

Status: implemented

[English](2026-12-06-permission-delegated-preset-removal.md) | 中文

## 问题

一份部署 profile patch 把委派子代理被钉死的组合（`danger-full-access` 沙箱加 `never` 审批）配置为具名预设 `delegated-full-access`，因为 base bundle 把 Full access 组合为 `approval: allow`，钉死组合因此不匹配任何可切换预设。进程目录把每个配置预设都列为切换目标，该条目遂以 Host 提供的英文 copy 泄漏进每个会话的权限菜单。第一版修复增加了 `selectable: false` 仅供显示 gate 与该条目的中文标签；随后的产品决策整体退役该自定义预设：委派子代理在官方预设体系下行动，而一个仅服务于该条目的部署专属预设没有 owner。

## 决策

- base bundle 不再配置 `delegated-full-access`；配置表只保留官方可切换预设。
- `selectable` 字段从 `PresetSpec`、插件 Config 与目录 `PresetOption` 移除；`names`、`catalog()`、`optionOf()`、写路径与客户端选择面回到只 advertise 官方表加固定 Auto contribution，不做额外过滤。该 gate 恰好只有一个消费方（被退役的条目），保留它会留下没有 owner 的抽象。
- 日志中记录了退役身份的已存会话保留其持久事实：`current()` 通过普通旋钮数学解析未知记录选择——第一个匹配的配置组合，否则派生 `custom`。在 base 表（Full access = `allow`）下委派子代理的钉死组合派生 `custom`；在官方式表（Full access = `never`）下匹配 `danger-full-access`。两条路径都不改写已存旋钮，也不在 resume 时抛错。
- 部署 profile 与 mirror 中退役条目的副本由正规发布批次的 profile 重物化消除，而非热改：`ensureProfile` 与 `dsh-plus start` 对 profile 的 `cordis.patch.yml` 应用 `retireDelegatedPermissionPreset`；mirror 构建在 `carry-profile-state` 整份替换 loader layer 之后重跑 `install --dry-run`，携带副本在 launcher 读取前即被清理。

## 考虑过的替代方案

**保留仅供显示 gate 与中文具名条目。** 能为子会话命名委派边界，但把部署专属的子代理状态呈现为产品面，并保留一个唯一消费方就是该条目的配置字段；产品决策把子代理置于官方预设体系下。

**保留 gate 但移除条目。** gate 将没有当前消费方或约定；包规则要求每个抽象绑定当前 owner 与需求。

**保留条目可切换并翻译 copy。** 让人类把会话钉到委派「按设计拒绝」边界上，且仍把仅限子代理的状态泄漏进普通菜单。

## 后果

携带退役身份的子会话显示官方派生状态（base 表下为 `custom`），而非 bespoke 标签；shipped 客户端对 `custom` 的 copy 不变。目录 wire 失去被取代的仅供显示变更所加的可选 `selectable` 字段；该字段从未进入发布版，缺省字段的客户端不受影响。被取代的仅供显示 Agent Note 合并进本记录，其三元组移除。

## 测试

`packages/interaction/permission-presets/tests/permission-presets.spec.ts`（"retired preset identities in stored sessions"）固定：带退役身份与钉死旋钮的 seed 在 Full-access-`allow` 表下 resume 不抛错、派生 `custom`，且已存选择与旋钮不被改写；同一 seed 在官方 Full-access-`never` 表下匹配 `danger-full-access`。被反向移除的仅供显示测试套件回到官方目录与选择面行为。`packages/bundle/plus/tests/retired-permission-preset.spec.ts` 固定 layer 迁移：退役键连同其仅供显示字段与附着注释被移除，其余行逐字保留；drop 幂等；坏 YAML 与缺失 layer 不动；`ensureProfile` 在两条重物化路径上都清理携带的漂移 layer。

## 相关

- [权限预设子系统](../../../../docs/subsystems/permission-presets.zh.md)——解析退役身份的旋钮数学。
- [历史沙箱切换设计](../../archived/feature/2026-07-06-sandbox.md)——原始旋钮组合依据。