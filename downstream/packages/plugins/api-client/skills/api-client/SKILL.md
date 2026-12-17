---
name: api-client
summary: API 客户端：请求、环境与工作区管理
description: "使用 API 客户端模型工具：查看工作区、集合、环境与已保存请求，创建或更新请求与环境，删除请求并只通过 credential_ref 引用密钥。Use when the user asks to manage saved API Client requests, environments, or collections."
sections:
  - ref: references/tools.md
    tools: [api]
---

# API 客户端

本技能提供 `@sparkelf/dsh-api-client` 的模型工具用法。`api_*` 工具默认隐藏，只在本技能绑定的参考被读取后解锁。

**先解锁工具**：调用 `skill({ name: "api-client", ref: "references/tools.md" })` 读取 [references/tools.md](references/tools.md)。读取成功后，`api_*` 工具会在下一步出现在工具列表中。

## 何时用

- 用户要查看、准备、保存、创建或删除 API Client 的请求、环境变量或集合信息；
- 模型工具不会替用户发送请求；需要发送时先用 `api_prepare_request` 让用户在 API Client 页面确认并发送；
- 授权信息只以 `credential_ref` 引用 DSH 凭据，不要索要、打印或传递明文 token、密码或密钥。

## 工作流

1. 先读 `references/tools.md` 解锁工具。
2. 查看现有内容：`api_list_requests` / `api_get_request`。
3. 保存或修改请求用 `api_save_request`；保存环境用 `api_save_environment`；删除请求用 `api_delete_request`。这些写操作需要用户审批。
4. 把请求交给用户执行：`api_prepare_request` 只准备并返回不可执行标记，由用户在 API Client 中确认发送。