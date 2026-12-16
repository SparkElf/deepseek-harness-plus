---
kind: upgrade-guide
description: "standalone 万相 DataOps 连接从 @sparkelf/dsh-dataops-integration 迁入 @sparkelf/dsh-dataops-managed。"
---

# 用 dataops-managed 替代 DataOps 集成插件

[English](guide.md) | 中文

## 变更

`@sparkelf/dsh-dataops-integration` 已归档，不再属于 workspace 或发布 profile。它的 OAuth 2.0 授权码加 PKCE 流程现在由 `@sparkelf/dsh-dataops-managed` 提供：`authMode: auto` 在存在 DataOps 托管工作区环境标记时选择托管 JWT 接收，否则选择 standalone OAuth。standalone profile 配置 `baseUrl`（万相 origin），可选 `webBaseUrl`、`credentialRef`（默认 `DATAOPS_ACCESS_TOKEN`）、`targetCredentialRef`（默认 `DATAOPS_DSH_TARGET`）和 `callbackOrigin`（默认取 DSH WebServer 回环 origin）。`/integrations/dataops/callback` 的 OAuth 回调不再要求 Host 登录态，改由一次性 PKCE state 保护。仍挂载 `dataops-integration`、或让共享团队数据插件依赖其 `DATAOPS_MCP_TOKEN` 凭据的 profile 需要迁移到 `dataops-managed` 并重新连接。

## 迁移

1. 从 profile 的 `cordis.patch.yml` 删除 `dataops-integration` 行（或从 profile 卸载 `@sparkelf/dsh-dataops-integration`），并确认已安装并启用 `dataops-managed`。
2. 给 `dataops-managed` 配置指向万相 origin 的 `baseUrl`；只有门户与 API 分离部署才设置 `webBaseUrl`。把 `credentialRef` 设为 `DATAOPS_ACCESS_TOKEN`，让 `knowledge-base`、`group-chat` 和其他团队插件读取同一凭据；除非必须保留旧的 `DATAOPS_DSH_TARGET`，`targetCredentialRef` 保持默认。
3. 启动 DSH，打开 Plugins 页的 `dataops-managed` bundle 详情；若原凭据未自动延续，点击**连接 DataOps**，在万相授权页完成登录，并确认 `GET /integrations/dataops/connection` 返回 `mode: "standalone"`、`connected: true` 和 `state: "valid"`。