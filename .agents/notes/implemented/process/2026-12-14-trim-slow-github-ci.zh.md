# Agent Note：精简缓慢的 GitHub PR CI 工作流

Status: implemented

[English](2026-12-14-trim-slow-github-ci.md) | 中文

## Problem

在引入[仅版本提升跳过过滤](2026-12-12-ci-bump-only-skip-filters.zh.md)之后，普通 PR 仍会自动触发一系列耗时极长且面向官方上游发版的工作流（单次 PR 端到端约 6 分钟、累计占用 ~15+ runner-分钟，且合入 `master` 后还会重复触发一次）。以 PR #947 实测耗时为例：

- `Release (dsh) / Dependency layout` 耗时 **6 分 04 秒（`364.0s`）**，其中 `verify-npm-install-layout` 独占 `4 分 29 秒（269.13s）`，模拟 380 个 `@deepseek-ai/*` 官方包的 npm 发布解析布局，但 Plus 下游分支已改用源码 apply 链接 `@deepseek-ai/*`，不再重发这些官方包。
- `Release (dsh) / Pack npm tarballs` 在每次非 bump PR 及每次推送 `master` 时全量构建并打包 380 个官方包及 vendor、Landlock tarball，耗时 **3 分 19 秒（`199.0s`）**；`Release (vendor) / Pack npm tarballs` 又额外耗时 **1 分 51 秒（`111.0s`）**。
- `CI / contract gates` 耗时 **3 分 33 秒（`213.0s`）**：由于全仓工作流仅使用 `actions/cache/restore@v4` 而没有任何写入缓存的作业，每次都要 ~40s 冷安装依赖，再花 `143.96s` 串并发起多个全量 TypeScript 程序检查 17 项仓内审计规则。
- `CI / declarations` 链（`declarations base` `20.0s`、`declarations (before)` `87.0s`、`declarations (after)` `89.0s`、`declarations verdict` `70.0s`）占用 4 台无 pnpm 缓存的 runner 重复编全仓 `.d.ts`。
- 5 个仅适用于官方上游仓库的工作流（`build-preview-cloudflare.yml`、`issue-lifecycle.yml`、`issue-policy.yml`、`weighted-approval.yml`、`weighted-approval-review-event.yml`）在每次 PR 或评审事件上触发跳过、空转或直接 `startup_failure` 报错。

## Decision

1. **删除 5 个上游专属/无效 PR 工作流及其死测**：删除 `build-preview-cloudflare.yml`（及仅为其存在的 `.github/preview-sizing/` 与 `scripts/preview-workflow.spec.ts`）、`issue-lifecycle.yml`、`issue-policy.yml`、`weighted-approval.yml` 和 `weighted-approval-review-event.yml`。
2. **将 `release.yml`（`Release (dsh)`）与 `release-vendor.yml`（`Release (vendor)`）改为仅手动 `workflow_dispatch:` 触发**：移除 `pull_request` 和 `push: branches: [master]` 触发器及 PR 范围包装作业，保留手动按需试打包能力；正式发版工作流（`release-publish.yml`、`release-publish-plus.yml`、`release-vendor-publish.yml`）在手动触发时本就会重新打包。
3. **将 `ci.yml` 精简为单个轻量快速检查作业（`pr-scope` + `checks`）**：移除 4-runner 的 `declarations*` 矩阵链，并将 PR 阶段耗时的 `check:ci:contracts` 移出自动 PR CI（仍保留在 [run-gates.ts](../../../../scripts/run-gates.ts) 中供本地 `pnpm run check:ci:contracts` 调用）。在 `.github/workflows/ci.yml` 中将只读 `actions/cache/restore@v4` 改为读写 `actions/cache@v4`，并将 PR 自动检查聚焦于 Plus 治理校验（`pnpm run verify:plus-governance`）、工作区依赖边界校验（`pnpm run verify-package-dependencies`）以及基于变动范围的 `tsrs` 增量类型检查（[typecheck-changed.ts](../../../../scripts/typecheck-changed.ts)）。
4. 同步更新 [scripts/ci-pr-scope.spec.ts](../../../../scripts/ci-pr-scope.spec.ts)、[scripts/ci-pr-scope.mjs](../../../../scripts/ci-pr-scope.mjs) 与 [.github/AGENTS.md](../../../../.github/AGENTS.md)。

## Alternatives considered

**只修缓存并保留 `check:ci:contracts`。** 被拒绝：即使 pnpm store 命中缓存，`check:ci:contracts` 自身仍需 `143.96s` 扫全仓 TypeScript AST，对日常 Plus PR 依然过于缓慢；贡献者仍可在本地手动执行 `pnpm run check:ci:contracts`。

**彻底删除 `release.yml` 与 `release-vendor.yml`。** 被拒绝：保留 `workflow_dispatch` 手动入口既可按需跑全量发布包验证，也能避免波及仍引用这两个工作流文件名的既有脚本测试与文档。

## Consequences

日常 PR 现在仅运行 `PR scope` 与（非纯 bump PR 时的）单个 `Checks` 作业并具备可写的 pnpm 缓存，彻底消除了 6 分 04 秒的 `Dependency layout`、5 分 10 秒的双重 `Pack npm tarballs`、`declarations` 四作业链、合入 `master` 后的重复触发以及 5 个上游噪音/失败检查。明确权衡：全量 `.d.ts` 导出回归对比（`compare-declarations.ts`）与 17 项仓内合同审计（`check:ci:contracts`）不再在每次 GitHub PR 自动执行，需要时改为本地/按需运行。
