# DataOps web profile

[English](README.md) | 中文

由 `downstream/release-manifest.json` 组装，manifest 是版本权威；现流镜像 profile 由 `dsh-plus install --edition` 生成。

- `package.json` 声明 profile 实际挂载的每个依赖（bundles 加 compatibility）。workspace 成员按 constraints 协议：`@deepseek-ai/dsh-*` 用 `workspace:*`，vendor/native 用 `workspace:~`，其他成员用任意 `workspace:` 协议；`override=enabled` 的本地包用其声明的 `workspaceSpec`（默认 `workspace:*`）；npm-only 包钉住 manifest 精确版本。personal-line pin 表是超集：本 profile 不挂载的 pin 按设计缺席。
- `profile.json` 列出 bundle 组合与本地包路径（manifest `localPackages` 全部 35 项）。
- 不要手改依赖版本：先更新 release manifest。
- 镜像构建器必须消费 `profile.json` 加 `release-manifest.json`；不得读取运行中 profile 的 `node_modules`。