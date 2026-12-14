---
kind: upgrade-guide
description: "@sparkelf/dsh-plus 退役 republish 层：apply 拥有 edition 投影与单次 install，official 包走源码链接，republish 重定向导出被移除。"
---

# `@sparkelf/dsh-plus` republish 层退役

[English](guide.md) | 中文

## 变更

本 release 前，`dsh-plus apply` 从发行版基础 bundle 列表重写 profile，republish 层把被打补丁的 official 包重定向到 `npm:@sparkelf/<pkg>@<version>-sparkelf.N` 别名。推进基线先跑 `scripts/release/republish-patched-official.mjs`，宿主构建器把别名改写回 official 版本、离线投影 edition、分多趟安装 profile。`@sparkelf/dsh-plus` 导出重定向助手 `isRedirectAlias`（apply）、`deriveRedirects`、`republishedName`、`assertRedirectsPublished`（manifest）、`alignOfficialVersions`、`realignedOverride`（profile）与生成的 `official-closure.generated` 模块。

下一 release 退役该层。`dsh-plus apply --edition <id> [--exclude <pkg>] [--profile <dir>]` 自行投影 edition，写入不含任何 `@deepseek-ai/*` 依赖的 profile 需求，应用 source patch，跑单次 source install 与 `build:official`，并从被打补丁的源码 checkout 链接 official 包。profile 的 `.pnpmfile.cjs` 从第三方 manifest 剥离 official 边，使 install 绝不拉取重复 registry 副本。profile 存在 `pnpm-lock.yaml` 时经 CLI 旗标冻结离线 install。导出 `isRedirectAlias`、`deriveRedirects`、`republishedName`、`assertRedirectsPublished`、`alignOfficialVersions`、`realignedOverride` 与 `official-closure.generated` 模块被移除；`release:republish-patched`、`gen-official-closure`、`verify-official-closure` 脚本被移除。受影响的是这些内部导出与脚本的消费者；仅运行 `dsh-plus install`/`apply` 的部署不受影响。

## 迁移

1. 把「`dsh-plus apply` 后另跑 edition-bundle 恢复」的调用改为 `dsh-plus apply --dsh-root <checkout> --edition <id>`；apply 现在写入 edition 自己的 bundle 列表。
2. 从 `@sparkelf/dsh-plus` 移除对 `isRedirectAlias`、`deriveRedirects`、`republishedName`、`assertRedirectsPublished`、`alignOfficialVersions`、`realignedOverride`、`official-closure.generated` 的 import；official 包从 apply 链接的源码 checkout 解析，而非 republish 别名。
3. 从推进 runbook 移除 `release:republish-patched`、`gen-official-closure`、`verify-official-closure`；推进改为构建 mirror 并跑 `dsh-plus-build --post-apply` 复用 `build:official` 产物。
4. 跑 `dsh-plus apply --dsh-root <checkout> --edition <id>`，确认 profile `package.json` 不含 `@deepseek-ai/*` 依赖、`node_modules/@deepseek-ai/*` 是指向源码 checkout 的软链、`.dsh-plus/patchset.lock.json` 记录 edition 的 bundles。
