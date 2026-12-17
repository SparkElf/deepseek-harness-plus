# 微信连接器工具参考

读取本参考后，以下 `wechat_*` 模型工具会在下一步解锁并出现在工具列表中。

## 状态与读取

- `wechat_get_login_status`：读取主开关、桥接阶段、登录状态、账号昵称、微信/WeChatFerry 版本、传输模式与失败原因；桥接停止时也可读取。
- `wechat_list_groups`：列出桥接可见的群组并合并白名单状态（是否白名单/启用/会话绑定）。需要已配置 endpoint 且账号已登录。
- `wechat_list_contacts(query?)`：列出桥接可见的个人联系人（`wxid`、`name`）并合并白名单状态（是否白名单/启用/会话绑定）。`query` 可选，按姓名或 wxid 做不区分大小写的子串过滤。每个 `wxid` 都可作为 `room_id` 用于绑定、发送和读取；桥接没有上报的联系人不会出现在列表中。需要已配置 endpoint 且账号已登录。
- `wechat_read_group_messages(room_id, limit?)`：读取桥接运行期间某个白名单房间（群 `…@chatroom` 或个人 wxid 私聊）的有限缓存消息（收发均含，旧消息在前）；默认 50 条，上限 200。不是完整聊天历史。

## 发送

- `wechat_send_group_message(room_id, text, at_wxids?, at_all?, quote_msg_id?, quote_text?)`：通过 Windows 桥接向白名单房间发送一条文本消息；`room_id` 可以是群号 `…@chatroom` 或个人 wxid 私聊。群聊中可选 @ 一个或多个成员或 @all（取决于账号和传输模式），hook4 传输下还可引用最新消息但不能与 @ 同时使用。桥接禁用或未运行、房间不在启用白名单时拒绝。

## 白名单与智能体绑定

- `wechat_bind_group_agent(room_id, agent_id, name?, add_if_missing?, enable?)`：把群（`…@chatroom`）或一对一 `wxid` 绑定到指定智能体（`agent_id`，传空字符串清除每群覆盖、回落到全局默认）。
  - 房间不在白名单时：默认 `add_if_missing=true`，会先查桥接群列表、再按 wxid 查桥接联系人列表确认该房间并使用其名字；显式传 `name` 时直接接受该房间加入白名单。`add_if_missing=false` 时拒绝并报 `wechat: room is not in the whitelist`。
  - 房间已在白名单时：更新 `agentId`；`name` / `enable` 提供时一并更新。只有 `agentId` 真的变化时才清空该房间的 `sessionId`（下一条消息按新智能体新建会话），绑定同一个智能体保留原会话绑定。
  - 新加入的房间默认 `enabled=true`（可用 `enable` 指定）；`room_id` 为空会报 `wechat: roomId is required (a group …@chatroom or one-to-one wxid)`。

## 纪律

- 发送前先用 `wechat_list_groups` / `wechat_list_contacts` / `wechat_get_login_status` 确认状态与目标房间。
- 绑定房间到智能体前先用 `wechat_list_groups` 确认群号，或用 `wechat_list_contacts` 按姓名找到个人联系人的 wxid；不确定房间号时不要猜，先列出桥接可见的群或联系人。
- 消息发送受最小间隔与抖动限流；不要把群发用于用户未要求的广播。
- 不要在回复中重复服务 token 或任何凭据。
