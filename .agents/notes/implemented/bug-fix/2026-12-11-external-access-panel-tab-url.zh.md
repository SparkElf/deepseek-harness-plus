# Agent Note: 对外接入面板请求携带 per-tab 路由前缀

Status: implemented

[English](2026-12-11-external-access-panel-tab-url.md) | 中文

## 问题

对外接入面板（`dataops-managed` 客户端 `ExternalAccessSection`）以根绝对路径读取统一 MCP 入口 URL 并管理调用者的 MCP API key：`fetch(\`/${MCP_ACCESS_PATH}\`)` 与 `fetch(\`/${MCP_KEYS_PATH}\`)`。门户把 DSH 挂载在 per-tab 路径前缀 `/dsh/t/<token>/` 下，只有携带该前缀的请求才经 `/dsh` 代理到达工作区 Host。根绝对请求按门户源根解析，脱离 `/dsh` 代理，落到门户 SPA fallback（`text/html`）。面板的 JSON 解析拒绝 HTML 正文，于是三张 URL 卡停留在加载态、签发 key 返回 `null`。独立根挂载不受影响，因为那里根路径就是工作区 Host 本身。

同插件的其他工作区调用早已按文档 base 解析：`branding-client` 用 `tabUrl(BRANDING_PATH)`，managed-auth 与 browser-bridge 调用用 `tabUrl()` / `new URL(path, document.baseURI)`。对外接入客户端是不一致的那一处。

## 决策

四个 fetch 助手——`fetchMcpAccess`、`fetchMcpKeys`、`issueMcpKey`、`revokeMcpKey`——经 `tabUrl()` 解析路径。`tabUrl` 每次调用读取 `document.baseURI`，把基础路径名作为工作区路径的前缀，因此原地替换文档 base 的路由令牌续期在下一次请求即生效。独立根挂载时基础路径名为 `/`，`tabUrl` 返回不变的根路径，保留先前行为。

## 考虑过的替代方案

**给门户或后端 HTTP 转发服务增加 `/integrations` 代理路由。** 否决。后端转发服务刻意排除 `/integrations/*`，因为这些路径与门户自身的 managed-auth 路由冲突；扩大转发面会重新打开该冲突。门户代理则会重复 `/dsh` 路由已做的 per-tab 路径解析。缺陷在客户端的 URL 解析，就在其他所有工作区客户端已正确解析之处修复。

## 后果

面板在嵌入门户 iframe 内加载 URL 卡并签发、列出、吊销 key。改动仅在客户端：Host 路由与 DataOps 后端不变。`dataops-managed` 包版本前进，消费者不会装到陈旧构建；部署在下次工作区镜像重建与 adopt 时取得修复，独立 DSH 挂载不受影响。

## 测试

聚焦 Vitest 文件 `tests/external-access-client.test.ts` 覆盖独立根挂载（不回归）、四个助手的 per-tab 前缀，以及一个负对照，断言修复前的根绝对模式丢掉 `tabUrl` 保留的前缀。对修复前代码四个 per-tab 测试失败；用 `tabUrl` 后通过。`tests/branding-client.test.ts` 确认共享的 `tabUrl` 路径不变。在已部署门户上的全身份 iframe 复核在线缆层记录同一对照：根绝对 GET 返回 `text/html` SPA fallback，`tabUrl` GET 返回 `application/json`，签发 POST 返回一次性明文，DELETE 吊销。