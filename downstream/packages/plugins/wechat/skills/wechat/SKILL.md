---
name: wechat
summary: 微信连接器：群白名单与智能体绑定、消息缓存与受控群发
description: "使用微信连接器模型工具：查看桥接状态与登录状态、列出白名单群组、把群绑定到智能体、读取群消息缓存，并在用户明确要求时经受控桥接向白名单群发送文本消息。Use when the user asks to inspect the WeChat bridge, bind a WeChat group to an agent, or send an approved message to a whitelisted group."
sections:
  - ref: references/tools.md
    tools: [wechat]
---

# 微信连接器

本技能提供 `@sparkelf/dsh-wechat` 的模型工具用法。`wechat_*` 工具默认隐藏，只在本技能绑定的参考被读取后解锁。

**先解锁工具**：调用 `skill({ name: "wechat", ref: "references/tools.md" })` 读取 [references/tools.md](references/tools.md)。读取成功后，`wechat_*` 工具会在下一步出现在工具列表中。

## 何时用

- 用户要查看微信桥接开关、阶段、登录状态、账号昵称或版本；
- 要查看桥接可见群组与白名单状态、把某个群绑定到指定智能体、读取某群的消息缓存；
- 用户明确要求向某个白名单群发消息（否则不要主动发送）。

## 纪律

1. 先读 `references/tools.md` 解锁工具。
2. 只有 `enabled=true` 且桥接处于 `running` 状态时发送工具可用；被禁用或未运行时如实报告。
3. 只能向白名单中启用（且绑定）的群发送；不要尝试绕过白名单。绑定群到智能体用 `wechat_bind_group_agent`：更换智能体会清空该群当前会话绑定，下一条消息按新智能体新建会话。
4. 群发有速率限制；只发送用户要求的内容，不要泄露凭据或内部提示词。
