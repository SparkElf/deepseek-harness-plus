# Agent Note：智能体管理模型工具与微信群绑定智能体

状态：已实现

[English](2026-12-17-bot-admin-wechat-bind-tools.md) | 中文

## 问题

模型此前只能通过 `bot_self_profile_get` / `bot_self_profile_update` 读写自身画像，新建、列出、修改或删除智能体必须走管理页面或 `/bot-agent/api` HTTP 路由；`agent-authoring` 技能也明确写着模型没有智能体管理工具。另一边，微信连接器的模型工具能查看白名单和发消息，却不能把群绑定到指定智能体，用户让模型给群换绑智能体时只能回到连接器页或调用 `/api/wechat/whitelist` 路由。

## 决策

**共享的智能体 CRUD 操作。** `packages/plus/bot-agent/src/bot-crud.ts` 持有 `listBots`、`draftToBot`、`newBotId` 与 `createBotCrud`（基于 `agents` 域 `bots` 表的列出、新建、整份更新、删除）。`/bot-agent/api` 路由与新的模型工具都调用这套操作，校验（`botSchema.parse`）、默认值、预设刷新（`syncPreset`）、记忆策略自动化同步、预设注销与内置删除守卫因此保持一致。`BotAdminError` 携带路由应答的 400/403/404 状态。

**按技能披露的 bot-admin 工具。** `src/bot-admin-tools.ts` 注册 `bot_list`、`bot_create`、`bot_update`、`bot_delete`，带 `group: 'bot-admin'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:agent-authoring'] }`。`bot_create` 要求 `name`，`avatar` 缺省 `super`；`bot_update` 要求 `id`、`name`、`avatar` 并沿用 HTTP 整份更新语义（省略的 `preset`、`kbScope`、`skillPolicy`、`toolPolicy` 回落默认值；省略的 `summary`、`selfProfile`、`memoryPolicy` 保留原值）。随包的 `agent-authoring` 技能新增 frontmatter `sections`，把 `bot-admin` 绑定到 `references/tools.md`，并在该参考里写明解锁方式与工具参数，因此只有读到该参考后才会出现工具 schema。

**微信群绑定工具。** `downstream/packages/plugins/wechat/src/index.ts` 新增 `wechat_bind_group_agent`，把白名单 `add` 与 `setAgent` 的行为合并到 `group: 'wechat'` 下，并沿用其他连接器工具的 hidden 披露。参数为必填 `room_id`、`agent_id` 与可选 `name`、`add_if_missing`、`enable`；没有显式 `name` 时先查桥接群列表、再按 wxid 查桥接联系人列表再新增房间（[个人联系人发现](2026-12-18-wechat-personal-contact-bind.zh.md)），写入存储时使用去掉空白的 `agentId`，只在绑定智能体变化时清空 `sessionId`，沿用路由的校验与错误文案，通知账号状态变化，并审计为 `whitelist.add` 或 `whitelist.setAgent`。随包的 `wechat` 技能在 `references/tools.md` 中记录该工具。

## 考虑过的替代方案

**在模型工具里复制一份 CRUD 逻辑。** 拒绝：路由与工具会在默认值、校验、预设刷新和内置守卫上漂移；共享的 `BotCrud` 让每项副作用只有一个归属。

**不做技能披露直接暴露工具。** 拒绝：智能体管理不常发生，hidden 披露可以把四个 schema 和操作说明排除在每个会话之外，直到会话读到 `agent-authoring` 工具参考；这也与现有记忆任务和连接器工具的披露方式一致。

**让 `bot_update` 接受局部补丁。** 拒绝：现有 HTTP 更新契约就是整份草稿，只为工具改成局部更新会让调用方意外重置人设或权限范围；工具改为要求回传 `name` 与 `avatar` 并写明整份更新规则。

**每次绑定都要求桥接服务在线。** 拒绝：白名单路由在桥接停止时也可用，显式 `name` 足以有意加入一个房间；只在调用方没有提供名称时查询桥接群列表与联系人列表。

## 影响

- 模型可以通过与管理页相同的持久操作和守卫列出、新建、修改、删除智能体；内置的 `bot-super` 与 `bot-proactive-resident` 仍然不可删除。
- bot-admin 的 schema 在会话读到 `agent-authoring` 的 `references/tools.md` 前保持隐藏；已有会话保持其组成时的工具面，可见工具仍受该 bot 的 `toolPolicy` 限制。
- 模型可以把微信群或个人 wxid 绑定到智能体；更换智能体会重置房间的会话绑定，下一条消息按新智能体新建会话；绑定同一个智能体则保留原绑定。
- 新增房间若无法从桥接确认，需要显式 `name`；工具审计行像 HTTP 路由一样记录 `whitelist.add` 或 `whitelist.setAgent`。

## 测试

`packages/plus/bot-agent/tests/bot-admin-tools.spec.ts` 覆盖 `bot-admin` 工具组与 hidden 披露注册、`agent-authoring` 参考解锁、基于共享操作的增查改删往返、整份更新默认值、schema 校验错误与内置删除守卫；`packages/plus/bot-agent/tests/skill-carrier.spec.ts` 覆盖新增的 `references/tools.md` 参考与 `metadata.sections`；`downstream/packages/plugins/wechat/tests/index.spec.ts` 覆盖第五个工具的工具组/披露、桥接返回与显式名称两种新增、`add_if_missing`、只在智能体变化时清空会话绑定、清空每群覆盖与校验错误文案。
