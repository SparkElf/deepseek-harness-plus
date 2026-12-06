# Agent Note: 个人版保留插件市场，仅去掉侧栏市场行

Status: implemented

[English](2026-12-07-personal-market-sidebar-row-only.md) | 中文

## 问题

[个人版排除插件市场](../simplification/2026-12-06-personal-edition-no-plugin-market.zh.md)为了把侧栏市场行从个人版侧栏拿掉，将 `dshmarket` 整体移出了个人版。这一移除同时带走了市场在个人版的其他职责：插件页的市场 tab、一键安装/更新/卸载，以及 client-only 依赖的自动挂载 shim。用户的决定更窄——个人版侧栏不出现市场行，市场的其他功能保留。1.85.1 起，除非有已保存的答案将其关闭，市场默认注册自己的 `sidebar.panellist` 行（默认值从 off 翻成了 on），而 ui-sidebar 的行注册表与市场的 loader Config 都不提供可见性开关。

## 决策

`dshmarket` 以评审过的 pin `1.85.1` 回到个人版的 `bundles` 与 `packages`；team 投影不变，intranet-team 仍不安装它。个人版声明 `marketSidebarEntry: false`，`ensureProfile` 在物化 profile 时把该答案播种进市场自己的持久状态（`<profile>/.dsh-market/state.json` 的 `sidebarEntry: false`）——这正是市场设置卡经 `/dsh-market/sidebar-entry` 写入、浏览器 gate（`createSidebarEntry`）读取以注册或撤销行的那份存储。播种是默认值而非用户选择：仅当没有已保存的布尔答案时写入，绝不覆盖任一已存值，合并进既有状态，不可读的文件留给市场自身的恢复逻辑；写入为原子写。排除 note 中的 `plus-office-preview` 显式 insert 保留：市场的 client-only shim 会跳过 bundle 层已挂载的包（#1137），显式行与恢复后的市场不会重复挂载。

## 曾考虑的替代

**维持排除。** 被用户决定否决：它移除了个人版要保留的安装与自动挂载功能。

**经 Plus patch set 给官方 ui-sidebar 加 row-filter。** 否决：行注册表全量渲染 `sidebar.panellist` 条目、没有可见性开关，这需要新增官方包补丁并 republish；共享的 Plus bundle 层无法承载按 edition 分叉的配置（personal 与 team 挂同一层），且设置卡会显示行开启而侧栏却隐藏它。

**给 dshmarket 加 Config 字段。** 否决：1.85.1 的 Config 没有 sidebar 字段，且已保存的状态答案优先于 loader config；新增字段意味着对 pin 打第三方补丁。

**客户端 DOM/CSS 压制。** 否决：没有受支持的缝隙；市场仍会把该行计为一个敞开的入口。

## 后果

个人版 profile 重新携带市场完整的 host 与 client：插件页 tab、安装/更新/卸载、client-only 自动挂载回归，而侧栏行保持缺席，直到用户在市场设置卡里打开它——已保存的答案（无论开或关）优先于播种。profile 物化多写一个文件（市场的 `state.json`），安装器因此耦合市场持久状态里的 `sidebarEntry` 布尔值；未来市场存储变更必须保留该键，或随之迁移播种。team 与 intranet-team 投影不受影响。

## 验证

`market-edition.spec.ts` 读取发行 manifest：personal 与 team 都携带 `dshmarket`@`1.85.1`，仅 personal 声明 `marketSidebarEntry: false`，team 把答案留给市场默认值。播种单测覆盖全新、合并、已选（开与关）、不可读与非对象状态，以及无事实、无包两个守卫；对发行 edition 的 dry-run `ensureProfile` 物化证明接线。worktree mirror 在 :3091 启动个人版 profile：侧栏无市场行，插件页保留市场 tab 与安装流程。

## 相关

- [个人版排除插件市场](../simplification/2026-12-06-personal-edition-no-plugin-market.zh.md) — 部分取代：排除被用户决定反转；`plus-office-preview` insert 及其理由保留。
