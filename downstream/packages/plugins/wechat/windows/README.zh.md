# Windows 侧桥接服务运行手册

[English](README.md) | 中文

本目录是「微信」连接器的 Windows 侧组件：一台 Windows 机器常登一个专用牺牲实名微信号，WeChatFerry（DLL 注入 hook）把群消息暴露为 HTTP 服务，供 WSL 里的 DSH 插件拨号访问。DSH 进程本身不加载任何 DLL。

> 风险告知：自动化违反微信条款，可能导致账号被限制或封禁。请仅使用专用牺牲账号。上游 WeChatFerry 已归档停更；下方 pin 组合是唯一已实证配套。

## 1. 版本 pin 清单（实证对，勿单独升级任何一侧）

| 组件 | pin | 来源 |
|---|---|---|
| 微信 PC 客户端 | **3.9.12.51** | WCF v39.5.2 release 说明明确配套；安装包随 release 资产分发 |
| WeChatFerry SDK | **v39.5.2**（sdk.dll＋spy.dll） | GitHub release 资产；sha256 见 install.ps1 |
| Python 客户端 | **wcferry==39.5.2.0** | PyPI（MIT） |
| Python | 建议 3.10（wcferry 要求 ≥3.8） | python.org |

- 上游仓库 lich0821/WeChatFerry 已归档（只读）；v39.5.2 是其最终 release，没有后续修复。
- PyPI 另有 39.6.0.0（归档前最后一发），其配套微信版本未实证——未经重新核验不要升级。
- 安装后关闭微信自动升级（微信设置→关于；必要时用防火墙阻止其升级通道）。
- 插件对 `/status` 上报的版本做 pin 校验；不匹配即拒绝桥接（`version-mismatch`）。

## 2. 安装与启动

```powershell
# Administrator PowerShell (the firewall rule needs it)
.\install.ps1 -InstallDir C:\wechat-bridge -Port 8765
# Start the service (the token prints once on first start; copy it into the DSH connect page)
C:\wechat-bridge\venv\Scripts\python.exe C:\wechat-bridge\wechat_bridge_service.py --host 0.0.0.0 --port 8765
```

1. 启动 pin 版本微信 PC 客户端，用牺牲账号扫码登录。
2. 服务 watcher 检测到登录后自动开启收消息。
3. 在 WSL 里查 Windows 主机 IP：`ip route show default`（NAT 模式默认网关即主机 IP，重启可能变化）。
4. DSH 插件页 → Connectors → 微信 → 连接器页：填 `http://<主机IP>:8765`＋token，开总闸，加群白名单。
5. 防火墙：install.ps1 已加 `TCP 8765 / remoteip=LocalSubnet` 入站规则（覆盖 WSL NAT 子网）。mirrored 模式用户填 `http://127.0.0.1:8765`。

开机自启（可选）：任务计划程序建一个登录时运行上述启动命令的任务，或 `schtasks /create /sc onlogon /tn WeChatBridge /tr "<python> <script> --port 8765"`。

## 3. HTTP 契约（插件↔服务；所有路由需 `Authorization: Bearer <token>`）

| 路由 | 语义 |
|---|---|
| `GET /status` | `{service, mode, wechatVersion, wcfVersion, loggedIn, wxid, nickname, killSwitch}` |
| `GET /health` | 聚合运维健康：`{ok, service, mode, time, uptimeSec, wechat:{version,wcfVersion}, login:{loggedIn,wxid,nickname}, killSwitch, events:{watcherAlive,receiving,lastPollAt,lastEventAt,queued,seq,error}}`；仅当已登录、watcher 存活、kill switch 关闭且无错误时 `ok` 为 true |
| `GET /groups` | `[{roomId, name, memberCount}]`（登录后可用） |
| `GET /contacts` | `{contacts:[{wxid, name}]}` 个人联系人，不含 `@chatroom` 行（登录后可用） |
| `GET /login/qr` | `{qrBase64}`（未登录时；来自微信客户端） |
| `GET /events?cursor=&timeout=` | 长轮询 `{events:[{seq,id,ts,roomId,senderWxid,senderName,type,text,atList,isAtSelf,quote?,appmsg?,image?}], nextCursor}`；服务端环形缓冲 2000 条 |
| `POST /send` | `{roomId, text, atWxids?, atNames?, quote?}` → `{ok, msgId?, error?}`；`atWxids` 支持多个 wxid 及 `@all`（WeChatFerry 映射为 `notify@all`，hook4 映射为 `所有人`）。hook4 的 `quote: {svrid?, text?}` 通过消息右键菜单引用当前已打开会话的最新一条消息（仅自己的消息；不能与 `atWxids` 同时使用），并校验落库的 appmsg type 57 行带有目标 `refermsg` svrid；WeChatFerry 拒绝引用请求 |
| `POST /kill` | `{enabled}` → 服务侧硬停（收＋发） |

非文本内容由服务归一化：appmsg XML 输出标题/描述/URL 文本行，并附带可选的 `appmsg`（`title`、`des`、`url`、`subtype`、`image`）与 `quote`（`title`、`ref`）；图片 XML 保留 `[图片]` 占位并附带 `image`（`md5`、`size`）；其他非文本类型使用占位标签（`[语音]`、`[视频]`、`[表情]`、`[名片]`、`[位置]`、`[其他消息]`）；sysmsg XML 原样传递，插件可据其解析撤回通知。入站方向＝插件拨出（长轮询）；不要求 Windows→WSL 可达。插件持久化游标、重启续读；插件侧 msgId 去重集合防止重复回复。

## 4. kill switch（三层）

1. DSH 总闸 `enabled=false`：停轮询、拒用 tools，并调 `/kill` 置服务侧硬停。
2. 每群白名单启用位：单群静默。
3. 服务侧 `/kill {enabled:true}`：服务进程内独立硬停，不依赖 DSH。连接器页「紧急停止」按钮直达此层。

## 5. 封号应急预案

1. 立即：连接器页关总闸（或紧急停止）——全链路静默。
2. 退出微信登录；停止服务进程（Ctrl+C 会自动置 kill 并关闭）。
3. 彻底移除 hook：卸载微信或重装官方最新版（hook DLL 随进程退出失效；sdk.dll/spy.dll 文件可删）。
4. 账号被限制/封禁：走微信客户端内申诉流程；插件不存任何微信密码，换号只需重新扫码。
5. 换新牺牲账号后：白名单与群→会话绑定可保留；建议新号先观察数日再开桥接。
6. 日常降险：仅白名单群被动回复；限速（默认最小发送间隔 3s＋0–1.5s 抖动）；不群发、不营销、不加好友；牺牲号与主号隔离。

## 6. 版本失效预案

- 症状：`/status` 版本不匹配（version-mismatch）、微信强制升级后 hook 失效、SDK 初始化报错。
- 处置：①kill switch 全停；②回退安装 pin 版本（install.ps1 的 WeChatSetup-3.9.12.51.exe，建议离线留存）；③若腾讯禁止 pin 版本登录，退役本路线（连接器描述已预警），转正规替代（企微/飞书官方连接器）。
- wxauto UI 自动化备选（Apache-2.0、活跃维护、不注入 DLL、支持新版微信）：v1 交付开关＋本手册；完整 wxauto 适配器后续版本提供。手动备选步骤：
  1. `pip install wxauto`（Windows 侧，独立 venv）；
  2. 微信客户端登录牺牲账号（新版亦可）；
  3. 用 wxauto 的 `WeChat()` 实例：`AddListenChat(群名)` 监听、`SendMsg(群名, 文本)` 回复；
  4. 按第 3 节契约自行包一层 HTTP（或等官方适配器）；@ 识别靠 UI 文本解析，可靠性弱于 hook，须单独验收。
  插件配置 `fallback=wxauto` 只是期望声明；服务 `--mode wxauto` 在 v1 打印指引并退出（适配器未随 v1 发布）。

## 7. 凭据与数据边界

- 微信登录态完全留在 Windows 微信客户端内；服务与 DSH 插件都不接触微信密码/cookie。
- 服务 token：首启生成、打印一次、存 `bridge-token.txt`（请自行限制该文件 ACL）；DSH 侧存于插件配置 secret 位，永不回显。
- 群消息进入本机 DSH 会话后，会发送给你配置的模型服务商——这是连接器风险告知的一部分。
- 日志不含 token；`/status` 的 wxid 是群路由必需标识，UI 优先显示昵称。

## 8. 供应链信任披露

- sdk.dll/spy.dll 是上游预编译二进制（非本仓自编译）；install.ps1 按 GitHub release 公布的 sha256 逐个校验后才使用。
- WeChatFerry 核心 MIT；wcferry MIT；wxauto Apache-2.0。上游已归档：无安全修复承诺，使用即接受该风险。
- 上游免责声明随安装分发为 DISCLAIMER.md（release 资产）。
