# Agent Note: Plus 发行只保留个人版与团队版

Status: implemented

[English](2026-12-17-plus-editions-personal-team-only.md) | 中文

## 问题

Plus 发行此前声明四个 edition：`personal`、`team`、`intranet-team` 与 `police`。内网部署使用 `intranet-team`（profile `dataops-web`），它相对 `team` 只差在省略插件市场与视频预览、并列出 DataOps 包。`police` edition 的唯一用途是通过 edition 的 `sources` 映射从私有 checkout 携带 `@sparkelf/dsh-cert-login`，因此 profile manifest、lockfile 生成器与发布彩排都为这条公开发布从不安装的私有路径保留了 `file:` 与符号链接处理。

## 决策

`dshPlus.editions` 只保留 `personal` 与 `team`；内网部署使用 `team` edition，其 profile 为 `plus`。删除 `ProfileEdition` 上的 `sources` 字段，仍声明 `dshPlus.editions.<id>.sources` 的发行会以退役字段错误显式失败。`assertEditionBundlesResolve` 不再给私有 checkout 例外，profile lockfile 生成器不再绝对化相对 `file:` 规格，发布彩排只审计 carrier 自钉与未展开的 `workspace:` 范围，治理门禁枚举 `personal` 与 `team` 并继续拒绝 cert-login 行及移动注入目录中的实现文件。`dsh-plus manifest` 的默认 edition 改为 `team`。工作区镜像构建改为修改 `team` edition，并把物化出的 `plus` profile 移到其现有的 `dataops-web` profile 目录。

## 备选方案

**把 `intranet-team` 保留为 `team` 的别名。** 否决：用户决定只保留两个发行 edition，别名会让同一部署组合继续维护两份 edition 声明。

**去掉 `file:` 源后保留 `police` edition。** 否决：police edition 的用途就是私有 cert-login checkout；没有该 bundle 的 edition 是空壳，而本地 overlay 交付不属于公开分发。

## 影响

仍声明 edition `sources` 的发行会加载失败并报退役字段错误。内网部署跟随 `team` edition 组合与 profile `plus`；工作区镜像在构建期把物化出的 `plus` profile 移到原路径，保留运行时 profile 目录名 `dataops-web`。

## 验证

`pnpm exec vitest run packages/bundle/plus/tests/*.spec.ts` 通过（33 个文件、248 个测试），覆盖随包 edition 投影测试与退役 `sources` 拒绝测试。`pnpm exec vitest run scripts/release/generate-profile-lockfile.spec.ts scripts/release/rehearse-release.spec.ts scripts/release/publish-plus.spec.ts` 通过（44 个测试）。`pnpm run verify:plus-governance` 报告 profile 组合、补丁包、source base 与 curation 一致。

## 相关

- [警官版 file 源投影](../../archived/feature/2026-12-11-police-edition-file-source-projection.md) — 已被取代：police edition 及其 `sources` 处理被删除。
- [内网团队版超级助手 edition 对齐](../../archived/bug-fix/2026-12-07-intranet-team-super-assistant-edition-parity.md) — 已被取代：intranet-team edition 被删除，内网部署使用 `team`。