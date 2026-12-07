# DataOps web profile

[English](README.md) | 中文

由 `downstream/release-manifest.json` 生成。

- `package.json` 钉住每个 profile 依赖；`override=enabled` 的包使用 `workspace:*`。
- `profile.json` 列出 bundle 组合与本地包路径。
- 不要手改依赖版本：先更新 release manifest。
- 镜像构建器必须消费 `profile.json` 加 `release-manifest.json`；不得读取运行中 profile 的 `node_modules`。
