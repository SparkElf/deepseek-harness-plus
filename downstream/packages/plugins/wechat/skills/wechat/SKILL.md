---
name: wechat
summary: 微信连接器：群与联系人发现、白名单与智能体绑定、消息缓存与受控发送
description: "使用微信连接器模型工具：查看桥接状态与登录状态、列出桥接可见群聊与个人联系人、把群或个人微信联系（wxid）绑定到智能体、读取白名单房间消息缓存，并在用户明确要求时经受控桥接向白名单房间发送文本消息。Use when the user asks to inspect the WeChat bridge, find a WeChat contact, bind a WeChat group or personal chat to an agent, or send an approved message to a whitelisted room."
sections:
  - ref: references/tools.md
    tools: [wechat]
---

# 微信连接器

本技能提供 `@sparkelf/dsh-wechat` 的模型工具用法。`wechat_*` 工具默认隐藏，只在本技能绑定的参考被读取后解锁。

**先解锁工具**：调用 `skill({ name: "wechat", ref: "references/tools.md" })` 读取 [references/tools.md](references/tools.md)。读取成功后，`wechat_*` 工具会在下一步出现在工具列表中。

## 何时用

- 用户要查看微信桥接开关、阶段、登录状态、账号昵称或版本；
- 要查看桥接可见群组或联系人（个人微信 wxid）与白名单状态、把某个群或个人联系（wxid）绑定到指定智能体、读取某群或私聊的消息缓存；
- 用户只说了某位联系人姓名、要找出其 wxid 时，用 `wechat_list_contacts` 按姓名检索；
- 用户明确要求向某个白名单群或个人联系发消息（否则不要主动发送）。

## 纪律

1. 先读 `references/tools.md` 解锁工具。
2. 只有 `enabled=true` 且桥接处于 `running` 状态时发送工具可用；被禁用或未运行时如实报告。
3. 只能向白名单中启用（且绑定）的群或私聊（`room_id` 可以是群号 `…@chatroom` 或个人 wxid）发送；不要尝试绕过白名单。绑定房间到智能体用 `wechat_bind_group_agent`：更换智能体会清空该房间当前会话绑定，下一条消息按新智能体新建会话。
4. 群发有速率限制；只发送用户要求的内容，不要泄露凭据或内部提示词。
