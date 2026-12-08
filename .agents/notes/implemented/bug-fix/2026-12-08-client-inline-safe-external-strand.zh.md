# Agent Note: 内联安全的 client wire 层必须内联，不得遗留为外置 require

Status: implemented

[English](2026-12-08-client-inline-safe-external-strand.md) | 中文

## Problem

导入 INLINE_SAFE wire 层（如 `@deepseek-ai/dsh-util-text-search`）的 client 插件 bundle，可能把该导入遗留为裸外置 `require(...)`。当导入在 client 构建 pass 无法解析时（其 host bundle `lib/index.js` 尚未产出），rolldown 发出 `UNRESOLVED_IMPORT` 警告并把该 specifier 留为外置而非内联。运行时 loader 模块表不为该包提供此行，于是 `require` 在 boot 抛错，插件 client `apply` 永不完成，其 `sidebar.panellist` 贡献永不浮现。skill-center alpha.139 构建以此方式丢失「技能」导航项，而 alpha.138（内联了该 wire 层）保留它；后端 market 路由仍应答，故回归藏在可用 API 之后。

## Decision

浏览器 client 构建携带内联安全产物门禁（`packages/client/tsdown.client.ts` 的 `dsh-client-inline-safe-gate`）：`generateBundle` 扫描每个产出 chunk，当 INLINE_SAFE 模块以外置 `require` 存活时抛错，点名模块与产物。无法内联 wire 层的 bundle 使构建红，而非发行一个 boot 即搁浅的插件。静态装配 `resolveId` 与浏览器 `isRequested` 谓词亦尊重 INLINE_SAFE（返回 null / 非 requested），使这些层与 purity 门禁一致内联。解析失败本身的根治是构建顺序：INLINE_SAFE util 的 host bundle 必须先于依赖它的 client pass 产出（或 client pass 解析到 source）；门禁使任何违例响亮而非静默。

## Alternatives considered

- **包级绕过（私拷一份 wire 层）。** 落选：重复运行时身份并掩盖共享构建缺陷；lead 明确禁止包级补丁，要求机制根修。
- **仅依赖 purity 门禁。** 落选：purity 门禁 `resolveId` 对 INLINE_SAFE 返回 null（让 rolldown 解析），但未解析导入仍仅带警告落入外置 require。产物门禁堵住该静默路径。
- **在运行时模块表 preload 每个 INLINE_SAFE 行。** 落选：INLINE_SAFE 层本应按包内联；全部 preload 增大 shell 基线且违背内联安全契约。

## Consequences

遗留 INLINE_SAFE 导入的 client 构建现在响亮失败，点名模块与产物。mirror/build 顺序必须先产出 INLINE_SAFE util host bundle 再跑依赖 client pass；lead 协调该链。plus-163 client 产物盘点仅 skill-center 受影响。skill-center alpha.140 以内联 wire 层重建，「技能」导航项恢复（隔离 :3091 plus 靶机实证）。

## Testing

`scripts/client-bundle-purity.spec.ts` 新增内联安全产物门禁负例（INLINE_SAFE 外置 require 红）、内联正例、非 INLINE_SAFE 平台外置允许。完整 purity spec（66 测试）通过。skill-center 包套件（164 测试）通过；隔离 :3091 A/B 显示 alpha.138 导航有、alpha.139 无、内联 alpha.140 bundle 导航有。

## Related

- [技能广场公开市场聚合](../feature/2026-12-08-skill-plaza-public-market-aggregation.zh.md) 拥有本修复恢复导航的广场功能。