# Agent Note: 个人版不含插件市场

Status: implemented

[English](2026-12-06-personal-edition-no-plugin-market.md) | 中文

## 问题

个人版默认挂载 `dshmarket`，其浏览器半注册侧边栏市场行。个人产品不要插件市场。市场 host 还在启动时自动挂载 client-only 依赖（`mountClientOnlyDeps`：profile 的 `dependencies` 减去 `bundles`，在没有 bundle 层已命名它们时热挂），所以去掉该 bundle 不能丢掉版本仍需要的挂载。

## 决策

`dshmarket` 移出个人版的 `bundles` 与 `packages`；团队版与内网团队版保留。各版本仍只在 manifest 上不同，共享 patch set 不变（[plus patch 层归属](../architecture/2026-10-30-plus-patchset-and-component-ownership.zh.md)）。

裸装个人版投影里，市场唯一的 client-only 自动 shim 是 `@deepseek-ai/dsh-client-ui-office-frame-forwarding`；其余 client-only 依赖都已由 bundle 层挂载。Plus patch 层显式 insert 这一个包（行 `plus-office-preview`），个人版挂载集因此在没有市场时仍完整。该包声明 `dsh.client` 而无 `dsh.bundle`，没有 bundle 行承载它，且其 Client 仅在 Host 报告本地 Desktop 渲染时注册原生预览——Web 与 headless profile 保持既有 fallback 预览。官方 `office-frame-forwarding-bundle` 仅 Desktop，在 Desktop 组合里拥有该行。base `plugin_manager` 工具安装 bundle 不依赖 `dshmarket`。

## 曾考虑的替代

**保留市场 host、隐藏侧边栏行。** 否决：市场在个人版唯一的挂载职责是一个可被声明式 Plus insert 替代的 client-only 包，移除 bundle 比携带一个隐藏 host 加客户端抑制更干净。

**把 `office-frame-forwarding` 从个人版挂载集去掉。** 否决：那会缩小版本今天交付的挂载集。显式 insert 保留该挂载；该包仍通过 patch set 的 redirect 作为个人版依赖。

## 后果

`plus-office-preview` insert 让个人版 client-only 挂载集在不依赖市场自动 shim 的情况下保持完整：Plus 层命名该包后，市场的 bundle 层检查跳过其 shim，显式 insert 与已挂载的市场不会双挂。各版本仍只在 manifest 上不同，共享 patch set 不变。排除本身由[侧栏行决定](../bug-fix/2026-12-07-personal-market-sidebar-row-only.zh.md)反转；insert 及其理由保留。

## 验证

`market-edition.spec.ts` 读取交付的 manifest 与 patch 层：个人版不含 `dshmarket`、团队版保留、Plus 层 insert `office-frame-forwarding`。双版本裸装投影确认个人版 client-only shim 差集为空、团队版挂载集不变（Plus 层命名该包后市场的 bundle 层检查跳过其 shim）。working-tree `plus-130` mirror 启动个人版 profile，其侧边栏无市场行。

## 相关

- [个人版保留插件市场，仅去掉侧栏市场行](../bug-fix/2026-12-07-personal-market-sidebar-row-only.zh.md) — 部分取代：用户决定反转个人版排除，保留市场的安装与自动挂载功能；`plus-office-preview` insert 及其理由保留，恢复后的市场尊重该 bundle 层行。
