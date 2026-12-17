# Agent Note：微信个人联系人发现与绑定

状态：已实现

[English](2026-12-18-wechat-personal-contact-bind.md) | 中文

## 问题

微信连接器能列出白名单群聊，也能把群或个人 wxid 绑定到智能体，但模型没有工具可以发现个人联系人。`wechat_list_groups` 只返回 `@chatroom` 群；`wechat_bind_group_agent` 在房间缺失且未显式给出 `name` 时只从桥接群列表解析显示名，导致桥接服务明明提供了 `GET /contacts`，绑定个人 wxid 仍失败。用户让模型在微信里找某个人并把该私聊绑定到智能体时，模型工具无法完成。

## 决策

**联系人客户端接口。** `GET /contacts` 返回 `{contacts: [{wxid, name}]}`；`WeChatServiceClient.contacts()` 解析该外层结构，校验 `contacts` 是字符串 `wxid`/`name` 行组成的数组，再把联系人列表交给插件。Windows 桥接服务的 `/contacts` 路由在两种传输上都可用：WeChatFerry 的 `Bridge` 新增基于 `wx.get_contacts()` 的 `contacts_list()`，两种传输的 `contacts_list()` 都过滤掉 `@chatroom` 行，只返回个人联系人。

**联系人发现工具。** `wechat_list_contacts` 以 `group: 'wechat'` 与共享的隐藏披露（`unlockBy: ['skill:wechat']`）注册。它要求已配置 endpoint，调用 `client.contacts()`，把每个联系人合并白名单状态（`whitelisted`、`enabled`、`agentId`、`sessionId`），追加桥接未上报但已加入白名单的个人 wxid，排除已存群记录，并可用可选的 `query` 对 `name` 与 `wxid` 做不区分大小写子串过滤。返回的每个 `wxid` 都可作为 `wechat_bind_group_agent`、`wechat_send_group_message`、`wechat_read_group_messages` 的 `room_id`。

**个人 wxid 绑定。** `wechat_bind_group_agent` 在新增房间且未显式传 `name` 时仍先查桥接群列表；未命中时再按 `wxid` 查 `client.contacts()` 并使用联系人名字。未知房间仍报错，错误文本同时提及群列表与联系人列表并要求显式 `name`。发送、读取、列表工具的描述都说明 `room_id` 可以是群号 `…@chatroom` 或个人 wxid，并指向 `wechat_list_contacts`。

**技能文档。** 随包 `wechat` 技能及其 `references/tools.md` 记录 `wechat_list_contacts`、个人 wxid 的 `room_id` 用法和绑定时先查群列表再查联系人列表的规则。README.md 与 README.zh.md 列出六个工具及同样的行为。

## 备选方案

**复用 `wechat_list_groups` 返回联系人。** 否决：群和个人联系人携带不同标识（`@chatroom` 房间号与 wxid）和白名单记录，合并会把两类列表混在一起并让描述不准确；独立的 `wechat_list_contacts` 与桥接独立的 `/contacts` 端点对应。

**只在绑定时由桥接查询联系人。** 否决：模型在绑定前仍需要先找到某人的 wxid；暴露合并后的联系人列表让发现、过滤和绑定共用同一数据源。

**个人 wxid 绑定必须显式传 `name`。** 否决：桥接已知道联系人显示名，强迫模型猜测或另取名字会多出失败面；兜底后 `name` 对桥接未上报的联系人仍可显式传入。

## 后果

- 模型可以按姓名或 wxid 检索个人联系人，并在模型工具内把该私聊绑定到智能体。
- 个人 wxid 房间复用群的同一条白名单、会话绑定、消息缓存与发送路径；除已有的 `/contacts` 外层结构外不新增存储或传输格式。
- `/contacts` 返回桥接上报的全部个人联系人，因此加载 `wechat` 技能的会话可让模型看到账号联系人列表；披露在读取 `references/tools.md` 前保持隐藏。
- 桥接上报但不在本地白名单的联系人仍显示 `whitelisted: false`；桥接不再上报但已加入白名单的个人 wxid 通过已存记录合并继续可见。

## 测试

`downstream/packages/plugins/wechat/tests/service-client.spec.ts` 覆盖 `/contacts` 外层结构解析与非法响应拒绝。`downstream/packages/plugins/wechat/tests/index.spec.ts` 覆盖六个工具带隐藏披露注册、联系人合并与 `query` 过滤、不传 `name` 时经桥接联系人解析绑定个人 wxid、未知房间拒绝，以及以白名单个人 wxid 作 `room_id` 的发送与读取。