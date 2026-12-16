---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-17-session-agent-id

[English](2026-12-17-session-agent-id.md) | 中文

## 概述

在 SessionHeader 中新增可选的 agentId 直接绑定智能体（bot），并写入 JSONL 头部行与 SQLite 头部 JSON。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-17-session-agent-id
baseline: false
changes:
  - root: "JsonlHeaderLine"
    previous: "2026-12-03-session-origin-rewind"
    after: "a61ccf4d6ac454a8886fd73a62175d93b00d4504e165bae7ae0642225a1fc933"
    decision: same-version
  - root: "SessionHeader"
    previous: "2026-12-03-session-origin-rewind"
    after: "2cf48e3954e21476deea0bd9e9b6789485230960df88eb1ca889cafc920206bb"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

已有记录仍然有效：缺少 agentId 时保持原含义（会话未绑定智能体）。只有当前写入方记录 agentId；V4 编解码器让它像 V4 专用 origin 一样绕过冻结的 V2 头部编解码器。已发布的 JSONL 与 SQLite 读取方对头部做严格校验，遇到未知的 agentId 字段会在读取事件前拒绝该会话，因此旧版本不会误读、修改或截断会话；其字节与事件保持不变，供较新的读取方读取。忽略该字段的头部读取方把会话视为未绑定，并继续走旧的按 preset 回退逻辑。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/session/session-format-v3-to-v4/tests/codec.spec.ts packages/session/session-persistence-jsonl/tests/jsonl.spec.ts packages/session/session-persistence-sqlite/tests/codec.spec.ts packages/session-query/session-query-sqlite/tests/query.spec.ts packages/session-query/session-query-sqlite/tests/sqlite.spec.ts packages/api/session-controller/tests/session-presets.host.spec.ts packages/api/session-controller/tests/session-projections.host.spec.ts：全部测试通过，包含 V4 agentId 往返以及 JSONL/SQLite 头部编解码。

<a id="dev-note"></a>
## 开发备注

无。
