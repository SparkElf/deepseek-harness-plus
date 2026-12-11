# @sparkelf/dsh-mobile-bridge

[English](README.md) | 中文

DeepSeek Harness 的独立移动连接插件。默认连接 `https://www.tokensfree.eu.cc`（可在设置中修改），桌面端主动连接公网中继并按可配置间隔（`heartbeatMs`，默认 30 秒，附加随机抖动）发送 WebSocket 心跳以维持长时间浏览会话；超过最大间隔（`heartbeatMs` + `heartbeatJitterMs`）的两倍仍收不到协议 pong 时，桌面端终止这条半开隧道并按重连策略重建，手机通过一次性配对二维码访问本地 Harness；HTTP 与 Harness 应用 WebSocket 流量均使用端到端加密，中继服务器只读取外层设备路由 ID 并转发密文。手机登录页使用官方 DeepSeek 品牌和无外框布局，支持中英文及浅色/深色主题、深色可见网格和页面内相机扫码；相机会请求高分辨率后置画面，在设备支持时降低曝光并对可用焦距做一次清晰度评估后锁定最佳档位。decoder 按浏览器 capability 选择：原生 `BarcodeDetector` 由 `qr-scanner` 接入，其余浏览器在用户打开相机后才懒加载 ZXing-C++ WASM。两条路径都会框出识别到的二维码，首屏不下载 decoder JavaScript 或 WASM；手机在消费一次性票据前会确认 Service Worker 已接管页面。桌面端可设置手机关闭浏览器后的登录保持天数，默认 7 天。

插件同时拥有 Host 与 Client 两部分：Host 负责出站隧道与状态路由；Client 通过 Harness 的 `settings.section` Slot 注册“移动连接”，用于编辑服务器地址、本地端口、加密口令、所有者邮箱、扫码邮箱二因子，以及独立的启动自动连接和断线自动重连策略；页面提供主动连接/断开按钮，并持续显示配对二维码和六位配对码。加密口令是只写设置：页面只显示是否已设置，留空保存不会清除原值，输入新值才会替换。文本与数字在完成编辑时自动保存，开关在切换后立即保存；保存期间仍可继续编辑或切换开关，连接、断开与刷新会等待最新草稿保存成功，保存失败时不执行动作；保存只确认配置已写入，连接状态通过实时状态更新单独反馈；票据会在过期前或手机配对后自动换新，换新期间显示刷新动效且不再展示旧二维码；中继对换新请求回答 `401 bridge is offline`（注册表已无活隧道的权威宣告）时，桌面端立即重新注册，而不是重试到票据过期。已配对设备列表显示在线状态、IP、首次配对和最近连接时间，桌面端可以逐台下线；其他设备和下一张配对票据不受影响；被下线手机会暂停全部 Harness 隧道请求，在当前 Harness 页面弹出下线提示与重新扫码操作；没有打开页面时，下一次访问仍显示重新扫码页。插件不提供独立 HTML 配置面板。同一持久化桌面身份被另一 Harness 实例接管时，中继会以 `4001 desktop reconnected` 结束旧连接；旧实例保持断开，不自动争抢身份，手机请求和事件流继续由新实例承载。

插件同时是官方连接器：Host 通过官方 `connectorAccounts` 注册表注册「移动桥接」账号，Plugins 页的连接器标签列出移动桥接行（按插件自身发布周期固定安装版本），行点击进入详情页，提供安装、启用开关与「配置与账号」入口；账号区显示隧道状态、中继地址与配对设备数，连接/断开与设置区共用同一 relay 动作，不新增传输。个人版预装本 bundle；团队版/内网团队版维持不预装，连接器行在该版本显示为可安装。

“远程 DOM 诊断”默认关闭，切换时不重建移动隧道。开启后，重新打开已配对手机页面即可开始；只有经端到端加密隧道访问 Harness 的手机会在页面加载和用户布局交互后按事件采集一份有界几何快照；快照包含 viewport、可见交互元素及其少量布局祖先的 role、aria label、class、data 属性名、矩形和 computed layout，不包含聊天文本、输入值或 URL query。Host 内存中每台设备只保留最新一份，并在已配对设备行显示 viewport、元素数和时间；本机 AI 可读取 `GET /mobile/bridge/diagnostics`。关闭开关会立即停止采集并清空全部快照。

### 安装

```sh
dsh plugin --profile web add @sparkelf/dsh-mobile-bridge@0.2.11
```

安装会通过包内 `dsh.bundle` 挂载 Host 插件，并通过 `dsh.client` 加载浏览器设置页面。手机端仅注入应用 WebSocket facade；Harness 界面的响应式样式继续由各界面所属包负责。禁用或移除该 bundle 会同时移除路由、连接和设置菜单。

`0.2.10` 直接通过公开 Settings service 注册并观察自己的 namespace，并使用 DSH alpha.2 的斜杠 Remote 路由与 `payload.args` 协议；运行时不依赖 alpha.2 已删除的 Settings helper export。

### 配置

| 字段 | 含义 |
|---|---|
| `serverUrl` | 公网移动桥接服务器的 HTTPS 地址 |
| `localPort` | 本机 Harness Web 端口 |
| `userKey` | 可选加密口令；设置后手机扫码后仍需输入 |
| `ownerEmail` | 扫码邮箱二因子的收件地址 |
| `emailTwoFactor` | 是否要求扫码后输入邮箱验证码 |
| `sessionDays` | 手机关闭浏览器后的登录保持天数；默认 7，范围 1-365 |
| `autoConnect` | 启动时是否连接 |
| `autoReconnect` | 断线后是否重连 |
| `domDiagnostics` | 是否允许已配对手机上报有界 DOM 几何诊断；默认关闭 |
| `heartbeatMs` | 桌面→中继 ping 间隔毫秒；默认 30000，设置后无需重建隧道即生效 |
| `heartbeatJitterMs` | 每次桌面 ping 附加的随机抖动上限毫秒；默认 5000 |
| `offlineCache` | 手机离线只读加密缓存；默认开，警官 profile 置关 |
| `offlineCacheSessions` | 离线缓存保留的会话数；默认 5 |
| `offlineCacheMessages` | 每会话缓存的消息数；默认 50 |
| `offlineCacheTtlDays` | 离线缓存存活天数；默认 7 |
| `phoneHeartbeatWifiMs` | 手机 SW Wi-Fi 心跳档毫秒；默认 30000，随配对 QR 下发 |
| `phoneHeartbeatCellularMs` | 手机 SW 蜂窝心跳档毫秒；默认 50000，随配对 QR 下发 |
| `phoneHeartbeatJitterMs` | 手机心跳随机抖动上限毫秒；默认 10000 |

桌面订阅审批请求（`approval/request` 瀑布观察员）与 turn 结束（`completed`/`error`），向每个已配对设备发种类级 notify 帧：外层闭集 `{kind}` 提示触发中继原生推送（FCM/APNs/Push Kit），E2EE blob 携带完整事件供前台应用内横幅；subagent 会话与自动批准不通知。手机侧生物锁、离线只读缓存与分级心跳见 bridge-contract README（`mobile/bridge-contract/README.zh.md`）与移动 P1 设计稿。
