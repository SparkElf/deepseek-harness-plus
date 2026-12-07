---
kind: package-readme
---

# @sparkelf/dsh-group-chat

[English](README.md) | 中文

DataOps 托管 DSH 工作区的人机群聊。

房间是其成员共享的消息总线。每个成员的工作区保留每条消息自己的副本，每个成员的 agent 是**本地订阅者**，只对自己的指令行事：

| 情况 | 发生什么 |
| --- | --- |
| 任何成员发布任何内容 | 广播给每个成员；每个工作区把它追加到房间会话，因此每个 agent 都能读到整个对话 |
| 成员提及**自己** | 该成员自己的 agent 运行一个轮次 |
| 成员提及他人 | 普通消息——记录并阅读，绝不执行 |
| `@everyone`，或无提及 | 普通消息——没有 agent 运行 |

## 为什么提及规则这么窄

一条规则决定所有情况：**消息只有在发送者提及自己时才运行 agent。** 其余一切都记录并阅读，绝不执行。

这是刻意的权衡，也正是它使设计安全而简单：

- **没人能驱动他人的 agent。** 提及绝不到达另一成员的容器，因此绝不能花费其模型预算或触及其文件。
- **无扇出。** `@everyone` 是普通消息，因此不启动 N 个 agent 运行。
- **可见性不设门，只门控执行。** 每条消息仍进入每个 agent 的上下文，因此稍后回答的 agent 已读过整个对话。

权衡是房间没有共享智能——只有每个成员自己的 agent 加一份共享转录。作为交换，不需要跨容器协调协议、共识算法或分布式事务。

## 架构

```
   DataOps backend            ← identity, global order, storage, routing
     ↑ POST (ack)  ↓ pull (cursor)
   workspace container         ← one DSH per member
     agent + session log
```

- **上行**是 awaited POST。后端分配全局有序 id 并返回定稿事件；事件**只有在该确认之后**才本地追加，因此被拒绝的消息绝不进入只追加日志。
- **下行**是游标拉取。后端是唯一的跨容器交汇点，因此也是唯一的顺序权威；游标是全部同步状态，且在重启后存活。
- **幂等性**是 `source.rpcId`——DSH 已为调和乐观与持久消息铸造的身份——由唯一索引强制，因此重试或双击发送只产生一条消息。
- **只发布轮次最终的 `assistant/message`。** 中间步骤、文件读取与工具输出绝不离开成员自己的工作区。

## 配置

插件读取 DataOps 已注入容器的工作区身份。它不铸造自己的凭据：

| 变量 | 用途 |
| --- | --- |
| `DATAOPS_AI_WORKSPACE_INTERNAL_TOKEN` | 后端校验的凭据 |
| `DATAOPS_AI_WORKSPACE_USER_ID` | 此工作区归属的账号 |
| `DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL` | 后端 origin |
| `DATAOPS_AI_WORKSPACE_MOUNT_PATH` | 工作区根，用作房间会话的 `cwd` |

**在任何缺少这些变量的 DSH 上——例如开发者自己的安装——插件完全不注册：** 无路由、无监听器、无计时器。普通会话在安装与否时逐字节一致。这由一个上下文在每次属性读取时抛出的测试断言。

## 房间与会话

一个房间映射到一个 DSH 会话，命名 `group-room-<roomId>`。绑定住在会话 id 里，因为 `SessionHeader` 不携带自由格式元数据字段。普通会话绝不匹配该前缀，这是本插件不碍事的第二半。

打开房间是**解析或创建**：插件先解析持久化会话，只在会话不存在时才调控制器的创建路径。创建调用不是创建或复用调用——一旦命名会话运行过轮次，控制器会铸造新的 `session-<uuid>`——因此每次 host 重启都调它会留下一次性会话目录。旧构建正是如此；一个房间可能增长到数千目录并拖慢 shell 的 `session/list`。

从此类构建升级的工作区可为一个房间报告或清除残留：

```bash
# Report (default; no writes)
curl -sS -X POST http://127.0.0.1:3080/dsh-group-chat/api/rooms/<roomId>/sessions/cleanup \
  -H 'content-type: application/json' -d '{}'

# Archive: mark them hidden from grouping surfaces, keep the files
curl -sS -X POST .../rooms/<roomId>/sessions/cleanup \
  -H 'content-type: application/json' -d '{"dryRun":false}'

# Purge: delete the throwaway directories (canonical room session and subagent children are kept)
curl -sS -X POST .../rooms/<roomId>/sessions/cleanup \
  -H 'content-type: application/json' -d '{"dryRun":false,"purge":true,"confirm":"<roomId>"}'
```

规范的 `group-room-<roomId>` 会话绝不是清理候选，因此房间历史保持可打开。若房间已解散且后端不再列出它，用 `"directory": "..."` 显式传其项目目录。

## 已知限制

- **显示名不是认证。** 后端校验调用者*是谁*（工作区作用域 HMAC 把凭据绑定到一个账号）；它不校验他们输入的名字。
- **成员昵称是快照。** 它在写入时复制，因此之后的改名不能改写历史。
- **离线成员按游标追赶。** 持续不可达的工作区在其本地副本中保留缺口；插件不为它伪造完整性标记。
