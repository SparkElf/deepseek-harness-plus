---
description: "基于DeepSeek Harness官方扩展点开发的SparkElf Plus能力插件package map。"
kind: "package-group"
---

# plus/ — SparkElf Plus能力插件

[English](README.md) | 中文

## Summary

`plus/` group包含源码仍由本fork持有并与official DSH source base组合的public `@sparkelf/dsh-plugin-*` capability packages。外部持有的capability保持registry dependencies：`@sparkelf/dsh-plugin-supervisor`由`SparkElf/dsh-plugins-plus`维护，可选Desktop由`SparkElf/dsh-plus-desktop`维护。official或external gaps由独立versioned patch packages拥有；本group不fork或复制external capability source。

## Packages

| Package | 职责 | ctx key |
|---|---|---|
| [`backup/`](backup/README.zh.md) | 基于文件的DSH home流式export/restore及Settings Backup UI | 注册WebServer routes与Settings UI；不新增service |
| [`mcp-credentials/`](mcp-credentials/README.zh.md) | 带current credential-backed Bearer transport的official MCP client replacement | mount后注册namespaced MCP tools |
| [`web-search-mixed/`](web-search-mixed/README.zh.md) | 回落搜索路由器：主注册提供方优先，缺失、不可用或失败时用备用提供方 | 向`ctx.web`注册一个搜索提供方 |
| [`bot-agent/`](bot-agent/README.zh.md) | Agent（bot）管理：持久 bot 实体、内置超级助手、按 bot 的预设、Agents 页面与会话行头像 | 注册 bot 生命周期服务与侧栏页面 |
| [`mcp-server/`](mcp-server/README.zh.md) | 经 Streamable HTTP 把工作区工具暴露给外部 AI 客户端的 Agent 级 MCP 服务器 | 注册对外 MCP 入口 |
| [`omitted/`](omitted/README.zh.md) | 被省略能力通过覆盖占位的包 | —（覆盖占位） |
| [`proactive-toggle/`](proactive-toggle/README.zh.md) | 主动代理的常规设置总开关与日程联动 | 注册设置行与 `proactive.enabled` 字段 |
| [`ui-skill-center/`](ui-skill-center/README.zh.md) | 侧栏技能中心：浏览、开关、创建、删除与安装技能 | 主侧栏页面 |
| [`web-runtime-compat/`](web-runtime-compat/README.zh.md) | 从 `webStartup` 提供旧版 `webRuntime` 服务的兼容层 | 为旧版 bundle 提供 `webRuntime` |

## Related documentation

- [Attachment subsystem](../../docs/subsystems/attachment.zh.md)
- [Plus Backup作为单个full-stack插件](../../.agents/notes/proposed/architecture/2026-08-30-plus-backup-plugin.zh.md)
- [Plus Supervisor与Desktop packages](../../.agents/notes/proposed/architecture/2026-09-02-plus-supervisor-packages.zh.md)
- [Workspace package](../workspace/workspace/README.zh.md)
- [Host WebServer package](../host/webserver/README.zh.md)

## Dev Note

无。
