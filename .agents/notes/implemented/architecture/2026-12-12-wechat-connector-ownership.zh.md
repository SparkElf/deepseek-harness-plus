# Agent Note: 微信群桥接是一个 Plus 连接器包

Status: implemented

[English](2026-12-12-wechat-connector-ownership.md) | 中文

## 问题

微信群机器人需要在 Windows 机器上 hook 个人账号（WeChatFerry 作用于 pin 版本微信 PC 客户端），而 DSH 运行在 WSL。harness 已有两种连接器形态层：Connectors tab 的账号连接器，以及实验性 IM bot 栈（`dsh-im` + `dsh-im-connector` + 平台适配器）。把桥接放错层，要么把未发布的实验组合拖进出厂 profile，要么把一个能力拆给两个 owner。上游 hook 已归档，因此该能力需要显式的版本 pin 与风险姿态，而不是假设上游仍在维护。

## 决定

`@sparkelf/dsh-wechat`（downstream/plugins/wechat）拥有完整能力：Host 桥接客户端与状态机、每群会话路由、四个 `wechat_*` tools、连接器页路由、连接器账号注册、settings schema、`wechat_bridge` storage 域、`windows/` 下的 Windows 服务脚本与安装器，以及双语文档。一个 Cordis 生命周期承载全部注册；停用与移除一并收回，并尽力置服务侧 kill switch。

包按自有发布周期发布 npm；Connectors catalog 行 pin `installVersion`。Plus 个人版默认安装并启用本包（`dshPlus.editions.personal` 的 bundles/packages 与 `profile.dependencies` pin）；团队版、内网团队版、警官版不默认挂载。总闸与群白名单仍是显式用户选择，空白名单拒绝一切。SparkElf Plus 发布线 owner 是挂名维护人。唯一跨包面是 `client-ui-connectors` 的 catalog 行（文案、icon、locale 键）及其 Plus residual patch。

插件主动拨出连接 Windows 服务（长轮询入站、POST 出站），NAT 模式 WSL 无需 Windows→WSL 可达。入站放行要求白名单内启用的群、@ 了登录账号的文本消息、总闸开启；消息 id 跨重启去重。每群经 `sessionController`/`agents` 公开面绑定一个持久 DSH 会话，用 webhook source 归因（`provider: 'wechat'`）；回复从会话事件流捕获，经共享最小间隔限速器发送。服务上报的微信与 SDK 版本对可配 pin（默认 3.9.12.51 + 39.5.2）校验；不匹配拒绝桥接并持续可见。风险告知（ToS 违反、封号风险、牺牲账号、上游归档、模型服务商数据流）出现在 catalog 描述、连接器页 banner 与 README 三处。

## 曾考虑的替代

**在实验性 IM connector 上注册微信平台。** 否决：`dsh-im` 及其 bot 栈不在 Plus 发布线（DataOps IM 包装器被迫 pin 第三方重发包才能用），挂载会把实验组合拉进个人版 profile，且其管理面是 Bots 页而非用户点名的 Connectors catalog。桥接改用同套公开会话接缝，代价是自持最小的放行/去重/重试逻辑。

**网页版微信代理或协议 pad 伪装。** 用户否决：网页版登录已被大面积关停，协议 pad 灰产供应链更重、封号更快。企微/飞书/钉钉官方连接器已作为 ToS 内替代告知；用户显式选择牺牲个人账号路线并接受封号与版本失效预案。

**v1 交付完整 wxauto UI 自动化适配器。** 因范围否决：v1 交付 fallback 开关与手动运行手册；第二传输使面翻倍，且其 @ 识别需单独验收。适配器延后到后续版本。

## 后果

能力有一个 owner 与一条卸载路径，出厂 profile 在用户四次显式选择前保持不动。代价是自持 IM host 本可提供的放行/去重/重试逻辑，以及对已归档上游的硬依赖：pin 版本微信停止接受登录时，路线退役而非等待修复。卸载清理是显式 purge 端点加文档化手动路径，因为 Cordis dispose 无法区分子停用与移除，且每次 dispose 清理持久状态会在每次重启时抹掉白名单。真机验收（牺牲账号＋Windows 机器）待进行；mock 套件覆盖入站闭环、kill switch、版本 pin、重连去重、凭据脱敏与会话持久化。
