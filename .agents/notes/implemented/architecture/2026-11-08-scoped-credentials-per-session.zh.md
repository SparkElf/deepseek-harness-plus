# Agent Note: 作用域凭据让房间为其成员行事

Status: implemented

[English](2026-11-08-scoped-credentials-per-session.md) | 中文

## 问题

工作区归属一个 DataOps 主体，每个受管调用都携带该主体的 JWT。群聊房间打破了这一假设：房间为发言的成员行事，而该成员可能持有比工作区所有者更少的权限。base patch `visibility-filters` 回答了披露的一半——Session 携带不透明 `actor`，插件隐藏该 actor 不可用的工具与技能。没有东西回答凭据的一半：房间的 MCP 调用仍以工作区所有者身份认证，因此成员身份从未到达 DataOps。

## 决策

MCP 调用经 `AsyncLocalStorage`（`packages/plus/mcp-credentials/src/session-scope.ts`）携带其 Session，凭据解析器在每次网络请求前立即读取它：

```text
Session.actor === undefined  -> DATAOPS_ACCESS_TOKEN            (workspace credential, unchanged)
Session.actor !== undefined  -> DATAOPS_ACCESS_TOKEN_S_<SID>    (scoped, minted by the connector)
                                falling back to the workspace entry when absent
```

ref 字母表是大写下划线，因此 Session id 由 `scopedCredentialRef` 折叠进去（`group-room-<uuid>` 变为 `GROUP_ROOM_<UUID>`）。连接器用同一函数铸造条目；分歧会静默回退到工作区凭据，这正是本笔记消除的缺陷。

`runWithSession` 恰好为一次执行器调用设置身份。无 actor 的调用不记录任何东西，因此每个普通对话解析的正是它之前解析的。

## 考虑过的替代方案

**每会话一个 MCP 连接。** 它按活跃房间数倍增连接，并为一个本就按请求的决定改变重连语义。

**为房间转发工作区 JWT。** 那正是缺陷本身：房间会以工作区所有者身份行事。

**在桥内解释 actor。** 角色与权限归属连接器，依单授权主体规则；桥只检查 actor 存在。

## 后果

- 房间凭据在其 TTL 后过期；在连接器刷新作用域条目之前，调用回退到工作区凭据而非失败，因此陈旧房间以工作区权限继续工作。这是刻意的可用性选择，受连接器刷新窗口约束。
- 作用域条目由连接器创建；本包绝不铸造凭据。
- `Session.actor` 结构化地到达本包（`{ id, actor? }`），因为其依赖可能早于 base patch；该字段不公开放宽。
