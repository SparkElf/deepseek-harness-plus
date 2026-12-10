# Agent Note：从 monorepo 发布 downstream 插件

Status: implemented

[English](2026-12-10-publish-downstream-plugins-from-monorepo.md) | 中文

## 问题

[插件收编](2026-12-10-adopt-plugins-plus-into-monorepo.zh.md)后 downstream 插件住在 monorepo，但发布链无法从这里发布它们：`scripts/release/publish-plus.mjs` 只发布 `@sparkelf/dsh-plus` 分布，而逐包 tarball 门禁（`publish-package.mjs`、workspace 协议解析、入口文件校验、prepublish guard）只在独立仓 `dsh-plugins-plus`。插件间依赖仍 pin npm range（`@sparkelf/dsh-workbench-vault: ^0.1.2`）而非消费 workspace 源。

## 决策

把独立仓发布门禁移植进 `scripts/release/plugins/`（`publish-package.mjs`、`workspace-protocol.mjs`、`verify-package-main.mjs`、`prepublish-guard.mjs`），以 `pnpm run publish:plugin -- --dir <package>` 暴露。把 `workspaceVersions` 适配到 monorepo 布局：扫描 `pnpm-workspace.yaml` 的全部 glob（`packages/*/*`、`downstream/packages/*/*`、`vendor/*`、`apps/*`、`patches/npm/*`、`native/system`）而非独立仓的扁平 `packages/*`，使 `workspace:` spec 无论链接包在哪都能解析。给 `publish-plus.mjs` 增 `--with-plugins`：在分布之前经该门禁发布每个可发布 downstream 插件（`@sparkelf/` scope、非 private、有 build 脚本）。把插件间 npm range 转为 `workspace:*` 供内部消费；门禁在打包 tarball 里把它们展开为具体版本，故 npm 不会收到 `workspace:` 协议。把各插件 `prepublishOnly` 指向移植后的 guard。

## 备选方案

**把插件加进 `PlusFamily.patterns`。** 否决：family payload 策略禁源文件，但 `sql-workbench` 与 `mobile-bridge-server` 合理携带 `src`，且 Plus 发布模型用专属 `bump-plus`/`publish-plus` 脚本而非 `release:ship --family plus`。逐包门禁契合插件 payload，无需强加 family 策略。

## 后果

插件经 `publish:plugin` 或 `publish-plus --with-plugins` 从 monorepo 发布；tarball 在到达 npm 前被校验携带每个声明入口文件且不携带 `workspace:` spec。已发布的 `dshPlus.profile.dependencies` pin 保持精确版本；把它们 bump 到同步插件版本仍是发布步骤。

## 验证

`node scripts/release/plugins/publish-package.mjs --dir downstream/packages/plugins/api-client --dry-run` 解析 `@sparkelf/dsh-workbench-vault: workspace:* -> 0.1.2` 并校验 tarball。`node scripts/release/publish-plus.mjs --dry-run --skip-build` 校验分布 tarball 并报告 dry-run 发布。`pnpm run verify:plus-governance` 通过。