# Agent Note: Plus 自有 MCP server 包迁入 SparkElf scope

Status: implemented

[English](2026-12-12-mcp-server-sparkelf-scope.md) | 中文

## Problem

Plus 自有的 MCP server 包（现位于 `packages/plus/mcp-server`）曾顶着 `@deepseek-ai/dsh-mcp-server` 的名字、坐在官方 `mcp` 组里：官方新旧 base tag 都不含它，npm 两个 scope 也从未发布过它（双 404）。team、intranet-team、police 三个 edition 把它作为 bundle 行挂载，但任何依赖表都没有 pin 它，因此这些 edition 的 registry 安装无法解析该 bundle——只有 source mirror 构建能从 workspace 链接它。0.3.0-alpha.1 基线升级要求双 edition 从 registry 装绿，暴露了这个缺口。本仓库没有 `@deepseek-ai` 的发布权，而给 Plus 自有包套官方名的 alias 属于对官方命名空间的未声明分叉。

## Decision

把包迁到 `packages/plus/mcp-server` 并改名 `@sparkelf/dsh-mcp-server`，即本仓库发布的 scope。edition bundles 行、edition packages 清单、`dshPlus.profile.dependencies`、plugin-entry 导出白名单、tsconfig 引用、测试 fixture、设计与技能散文在同一 commit 同步改名。包加入 Plus 版本线（`bump-plus`），经 `publish-package` tarball 门发布，其 `@deepseek-ai/dsh-*` peers 扩为 `>=0.3.0-alpha.1`（本发行验证的基线）。repository 字段指向 `SparkElf/deepseek-harness-plus`。

## Alternatives considered

- 以 `@deepseek-ai` 发布：弃——scope 属官方发布者；缺发布权是 release blocker，不是改 scope 或蹭官方名发布的理由。
- 保留官方名并 alias 到 `@sparkelf` 构建：弃——alias 机制服务于重发布的打补丁官方包；Plus 自有包穿官方名是该命名空间的未声明分叉。
- team 继续 source-built、用本地 distribution 源验证：弃——验收口径是双 edition 从 registry 安装，source-only 路径会把解析缺口对消费者隐藏。

## Consequences

team、intranet-team、police 的 registry 安装从已发布的 `@sparkelf/dsh-mcp-server` pin 解析 MCP server bundle。该包从未以任何名字发布过，无外部消费者断裂。workspace 镜像消费 intranet-team edition 声明，无需单独改 pin；镜像、dataops、profile 模板文件均未引用旧名。

## Verification

全仓 grep 除本 Note 的历史叙述外无 `@deepseek-ai/dsh-mcp-server` 残留；`verify-plus-governance` 通过 reviewed 依赖表；Phase 5 双 edition registry 安装并挂载 MCP server bundle。

## Related

- [Plugin ownership and distribution](../architecture/2026-08-20-plugin-ownership-and-distribution.zh.md) — registry scope 是 ownership 的一部分。