# @sparkelf/dsh-wechat

[English](README.md) | 中文

DeepSeek Harness 的微信群聊连接器。一台 Windows 机器常登指定版本微信 PC 客户端（3.9.12.51，专用牺牲账号），加上 WeChatFerry hook（v39.5.2），由随包 `windows/` 目录提供的一个小型 HTTP 服务暴露能力。另有实验性的 `hook4` 模式：面向微信 PC 4.2.1.53，桥接服务以 `--mode hook4 --key-file <密钥文件>` 启动，读取本地 SQLCipher 消息库接收群消息（群列表、@ 识别、登录状态）；发送通过临时改写会话目标 + 后台 UI 投递实现（需注入 thisprobe hook，见 `windows/HOOK4-README.zh.md`）。插件主动拨出连接该服务，长轮询群消息，仅放行总闸开启时、白名单内且启用的群中 @ 机器人的消息。每条放行消息经官方 auto-resume 投递形状进入该群专属的一个持久 DSH 会话；回合回复发回群内，默认 @ 提问者，并受最小发送间隔＋随机抖动的限速约束。Connectors tab 提供按本包自有发布周期 pin 版本的「微信」行；连接器页配置服务地址与令牌、显示登录态与登录二维码、管理群白名单，并带总闸（kill switch）与服务侧紧急停止。**风险告知：此自动化违反微信条款，可能导致账号被限制或封禁；请仅使用牺牲账号。上游 WeChatFerry 已归档停更；微信升级可能使 hook 失效。群消息会进入本机 DSH 会话，并发送给你配置的模型服务商。**

### 安装

```sh
dsh plugin --profile web add @sparkelf/dsh-wechat@0.1.0
```

Connectors tab 的 Install 按钮从 npm 解析同一 pin 版本规格。包的 `dsh.bundle` 挂载 Host 插件，`dsh.client` 加载连接器页区块。Plus 个人版默认安装并启用本包（列在个人版 profile 的 bundles 与 packages 中；团队版不默认挂载）。总闸（`enabled`）仍默认关闭、空白名单拒绝所有群与私聊；未默认包含它的 profile 由用户显式安装。停用或移除 bundle 会一并收回 tools、路由、账号与槽位注册，并尽力置服务侧 kill switch。

### 配置

| 字段 | 含义 |
|---|---|
| `endpoint` | Windows 桥接服务 HTTP 基址；WSL NAT 填 Windows 主机 IP（默认网关），mirrored 模式填 `127.0.0.1` |
| `token` | 服务首启打印一次的共享 bearer 令牌；只写不回显 |
| `enabled` | 总闸（kill switch）；关闭即停收发消息并拒用 tools；默认 false |
| `fallback` | 传输期望：`off`（WeChatFerry hook）或 `wxauto`（手动手册；完整适配器后续版本提供） |
| `pinnedWechatVersion` | 要求的微信 PC 客户端版本；默认 `3.9.12.51` |
| `pinnedWcfVersion` | 要求的 WeChatFerry SDK 版本；默认 `39.5.2` |
| `pollTimeoutMs` | 长轮询保持时长（ms）；默认 25000 |
| `replyTimeoutMs` | 每条消息的回复等待（ms）；默认 300000；超时不发送任何内容 |
| `sendMinIntervalMs` | 出站发送最小间隔（ms）；默认 3000 |
| `sendJitterMs` | 每次发送的随机额外延迟上限（ms）；默认 1500 |
| `atSender` | 群回复是否 @ 提问者；默认 true |
| `sessionCwd` | 新群会话默认工作目录；留空用部署默认 |
| `sessionAgentId` | 新群会话默认智能体 ID；设置后创建会话同时带 `agentId` 与 `agentPreset`；留空回落到旧版预设路径 |
| `sessionPreset` | 旧版新群会话默认 agent 预设，仅在 `sessionAgentId` 留空时使用；留空用部署默认 |
| `messageCachePerRoom` | 每群消息缓存上限；默认 200 |
| `auditLog` | 每次连接器操作追加一行 JSONL 审计日志；默认 false（关闭） |
| `auditLogPath` | 审计 JSONL 文件路径；留空用 `$DSH_HOME/wechat-audit.jsonl`（未设 `DSH_HOME` 时为 `~/.dsh/wechat-audit.jsonl`） |

### Windows 桥接服务

`windows/` 提供服务脚本、pin 版本安装器（`install.ps1`，release 资产逐个 sha256 校验）与运行手册（`windows/README.md`）：版本 pin、防火墙限 WSL 子网、开机自启、封号应急预案、版本失效预案、wxauto 手动备选。服务在 `/status` 上报检测到的微信与 SDK 版本，并提供 `GET /health` 聚合服务、微信/登录与事件循环健康；插件对任何 pin 不匹配拒绝桥接（`version-mismatch`），并在连接器页持续显示该拒绝。插件本身不加载 DLL；只有 Windows 服务进程经 pin 版本的 `wcferry` 客户端加载。Windows 侧流程已对照上游客户端源码核验；真机验收待牺牲账号与 Windows 环境。

### 连接器页

连接器页以风险告知开头，随后是桥接状态（阶段、账号昵称、版本、传输模式、白名单会话数、失败原因）、endpoint/token 表单、总闸、操作审计开关（默认关闭）与其日志路径输入框、fallback 选择器、每群会话默认值、未登录时的登录二维码，以及与服务实时群列表合并的群白名单。白名单卡片还提供个人 wxid 输入框与添加按钮用于私聊：白名单内的个人 wxid 私聊无需 @ 即放行文本。每条白名单行显示绑定的会话 id 与「打开会话」（在页面中选中该会话）和「重置会话」（清除房间与会话绑定，下条消息新建会话，旧会话记录保留）按钮，并提供覆盖全局智能体设置的「本房间智能体」下拉框；修改智能体后当前绑定会清除，下条消息绑定新智能体。全局「智能体」与旧版预设也是下拉框，选项分别来自 bot-agent 智能体列表与部署预设清单；隐藏智能体不展示，配置中已存但不在清单内的值仍保留可选，清单不可用时回退为手动填写 ID，已选择智能体时预设置灰不生效。紧急停止按钮直接置服务侧 kill switch。向官方 `connectorAccounts` 注册表注册的账号 section 在 Plugins 与 Connectors 页显示同一状态，并驱动同一套 connect/disconnect 动作。

### 群路由与 tools

每个白名单群或个人 wxid 一个持久 DSH 会话：首条放行消息创建会话（可配智能体 ID、旧版预设兜底与工作目录，支持每群覆盖），把绑定存入 `wechat_bridge` storage 域，后续消息 resume 该会话；会话被删除时重新绑定新会话。入站投递复用 webhook source 归因（`provider: 'wechat'`），不涉及 session-format 改动。appmsg（类型 49）事件会解析 XML 标题、描述、目标 URL、数字子类型与 `refermsg` 引用信息，并把标题/描述/URL 合并进投递文本；图片事件从 `<img>` 属性解析 `md5` 与字节大小，同时保留 `[图片]` 占位；其他非文本事件以占位标签呈现（`[语音]`、`[视频]`、`[表情]`、`[名片]`、`[位置]`）。revokemsg sysmsg 事件以缓存类型 `revoke` 呈现且不启动回合。消息 id 经持久化轮询游标与有界 seen-id 集合跨重启去重。六个 tools 服务模型：`wechat_send_group_message`（`room_id` 可以是群号 `…@chatroom` 或个人 wxid；`at_wxids` 支持多个 wxid 与 `@all`，另有 `at_all` 简写；条目交给桥接并把 `@all` 映射为该传输的 token；另有可选 `quote_msg_id`/`quote_text`，在 hook4 传输上引用房间最新一条消息，要求目标会话已打开且不能与 @ 同时使用）、`wechat_list_groups`、`wechat_list_contacts`（列出桥接上报的个人联系人 `wxid` 与名字并合并白名单状态，可选 `query` 按姓名或 wxid 做不区分大小写的子串过滤；返回的每个 wxid 都可作 `room_id`）、`wechat_read_group_messages`（有界桥接缓存，非完整微信历史；`room_id` 接受群号或个人 wxid）、`wechat_get_login_status`，以及 `wechat_bind_group_agent`（把群或个人 wxid 绑定到指定智能体 ID；房间不在白名单时，桥接群列表、联系人列表能确认该房间或显式给出 `name` 才会加入；更换智能体会清空该房间当前会话绑定，绑定同一智能体则保留）。六个工具都带 `group: 'wechat'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:wechat'] }` 注册，读到随包 `wechat` 技能的 `references/tools.md` 后解锁。`GET /api/wechat/health` 返回简要插件健康摘要。桥接停用或未运行时发送被拒绝；手动发送与入站回复共享同一限速器。

### 操作审计

`auditLog` 默认 false，在连接器页或配置里开启前不会写任何文件。开启后，插件把每次操作追加为一行 JSON 到 `auditLogPath`（默认 `$DSH_HOME/wechat-audit.jsonl`，未设 DSH_HOME 时为 `~/.dsh/wechat-audit.jsonl`）。记录包含 `time`（ISO-8601）、`action`（`send`、`inbound`、入站撤回通知的 `revoke`、`whitelist.add`/`remove`/`enable`/`disable`/`reset`/`setAgent`、`config.update`），以及可选的 `roomId`、`agentId`、`text`（前 200 个字符）、`atWxids`、`quote`、`msgId`、`fields`（`config.update` 改动的配置键）、`ok` 与失败时的 `error`。配置修改只记录改动的字段名，绝不记录服务令牌等值。写入按提交顺序异步尽力执行：文件或目录不可写只记一条警告，不会让发送、白名单修改或配置保存失败或等待。插件目前未暴露 `send_image`、`send_file` 与主动 `revoke` 操作，因此只记录插件实际执行的动作；桥接服务侧的操作不在审计范围内。

### 已知限制

- 上游 WeChatFerry 已归档（最终 release v39.5.2，配套微信 3.9.12.51）；更新微信版本无上游修复可用。`hook4` 模式面向微信 4.2.1.53，发送依赖改会话目标 + 后台 UI 投递（见 `windows/HOOK4-README.zh.md`），尚未做真实群的端到端 @ 往返验证。
- wxauto 备选以配置开关＋手动运行手册交付；完整第二适配器延后到后续版本。
- `wechat_read_group_messages` 仅返回桥接运行期间观察到的消息，且每群有界。
- 入站非文本消息以占位标签（`[图片]`、`[语音]`、`[视频]` 等）呈现，不下载媒体文件；语音/视频发送未实现。仅 hook4 模式提供实验性的 `/send_image` 与 `/send_file` 剪贴板路由。微信 4 的 `.dat` 图片解密未实现：在没有真实数据库的情况下文件格式算法无法验证，因此只解析 XML 里的 `md5` 与大小信息。
- 出站引用回复仅支持 hook4 且有范围限制：`/send` 接受 `quote: {svrid?, text?}`，tool 暴露 `quote_msg_id`/`quote_text`，但 hook4 的 UI 自动化只能引用当前已打开会话里最新的一条消息、只能定位登录账号自己的绿色气泡、不能与 `at_wxids`/`at_all` 同时使用、依赖锁定版微信 4.2.1.53 中文右键菜单布局（「引用」是第 9 项），并在发送后校验数据库行（appmsg type 57 且 `refermsg` 的 svrid 匹配目标）。WeChatFerry 传输拒绝引用请求，因为其 `send_xml` 没有经过验证的 refermsg 约定。
- 白名单群的每位成员共享该群会话上下文；群本身即隐私边界。
- 卸载清理经安装期间的 `POST /api/wechat/purge`（或文档化的手动路径）；单纯停用保留白名单与绑定，群会话本体是用户数据，插件永不删除。
- 共享同一 `$DSH_HOME` 的两个进程会同时轮询服务；每个部署只跑一个桥接。
- 连接器页编辑即时生效并经 settings 服务持久化；在组装配置追平之前，会话内编辑优先于原生设置表单对同一键的值。
