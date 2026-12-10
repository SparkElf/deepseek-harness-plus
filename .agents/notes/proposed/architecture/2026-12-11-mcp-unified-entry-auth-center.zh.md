# Agent Note: MCP 对外暴露采用后端统一入口与认证中心 token

Status: proposed

[English](2026-12-11-mcp-unified-entry-auth-center.md) | 中文

## Problem

2026-12-10 的 agent-scoped 对外暴露设计稿（#796）推荐「每工作区 MCP endpoint 起步 + owner 自签 bearer」。外部 AI 对接方将各自发现并填写工作区 URL，每个工作区 owner 都要在统一认证中心之外自行签发/撤销 token。用户两点都否决：对外暴露必须给一个统一 URL，凭据必须来自统一认证中心。#821 已把废案从 master 撤回；替代设计需要决策记录，防止被否方向重新提案。

## Proposal

采纳替代设计（[docs/design/mcp-unified-exposure.zh.md](../../../../docs/design/mcp-unified-exposure.zh.md)，送审稿 R1）：

- 部署：后端统一 MCP 入口为第一版形态。KB/问数检索留在已实现的后端统一 server（`ai/knowledge-mcp`、`ai/data-query/mcp`）；agent-scoped 会话工具/技能层=后端→工作区中继（mobile-bridge relay 模式），终点为每连接新建专属 Agent 的 server。stdio 保留本地开发态可选。
- 鉴权：Bearer=统一认证中心 token 直收；AuthGuard external-token 路径每请求经现成 verifyExternalAccessToken 链代验（SSO userinfo claims jh/gmsfz → 账号匹配），服务端内部签短 JWT 用完即弃——零手动交换。API Key（现成 x-api-key 面）为长期选项；certlogin 换得 JWT 仅调试用；OAuth 2.1 自动刷新留 M3。不允许 owner 自签 token。
- scope：复用 ai-knowledge-mcp scope 词表与 kb-scope-policy fail-closed 闸门；不另造第二套策略。
- 分期：中心 gateway 归 M1/M2，不是评估项；M3 改 attach/老会话 + OAuth 2.1 评估。

实施仍需安全 opt-in 批准；本记录的是已批方向，不是已落地行为。外部对接指南（[docs/user/guide/mcp-external-integration.zh.md](../../../../docs/user/guide/mcp-external-integration.zh.md)）为对接方记录已实现的统一 URL 与凭据链。

## Alternatives considered

**每工作区 endpoint 起步（#796 废案）。** 每个工作区暴露自己的 MCP URL，owner 自签 bearer。用户否决：外部 AI 不应按人发现 URL，自签 token 在统一认证中心之外重复造凭据管理。

**KB/问数工具搬进工作区 MCP server（案 C）。** 更早否决（原理稿 §3）：守护写权、凭据、个人 scope 需跨进程新桥；后端统一 server 已以调用者 principal 实现检索。

**中心 gateway 推迟到 M3。** 用户裁定否决：统一入口是第一版形态；只有 attach/老会话与 OAuth 留评估。

## Acceptance criteria

- 替代设计稿记录裁定（ADR-M-7/M-8 + 修订记录）并通过 docs 门。
- 外部对接指南记录已实现统一 URL、certlogin 交换、客户端 snippet、scope 规则、错误码与 token 生命周期。
- M1 实施验收按设计稿 §6.2：统一 URL 连接、路由隔离、披露投影、dispose 释放。

## Risks

- 中继一跳增加一个网络边界；误路由由 ai-dsh-route 绑定先例 (userId, workspaceId, authTabId) 与服务端 owner 复核对治。
- 认证中心网关不可用 fail-closed（GATEWAY_UNAVAILABLE 先例）；外部调用拒绝，绝不回退匿名或自签凭据。
- 拟议 `ai/agent-mcp` 路由未实现；指南把已实现 URL 与设计断言分开。
