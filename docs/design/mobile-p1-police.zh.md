# DSH Plus 移动端 P1 设计稿（警官定向 + 体验线）——送审

[English](mobile-p1-police.md) | 中文

- 日期：2026-12-10（Asia/Shanghai）
- 任务：tree=tree-0a27e34035874f95 / task=mobile-p1-mcp-design（设计送审，**不实施**，不碰运行态/盒）
- 状态：**送审稿**。口径权威=本文件（/root/projects/reports/mobile-p1-police-design.md）；仓内送审副本 docs/design/mobile-p1-police.md（同文本，随 docs PR 提交）。
- 方法：monorepo 实读（/root/projects/deepseek-harness-plus，master，含 P0 已落地 PR）+ P0 设计稿（/root/projects/reports/mobile-p0-design.md）+ 调研报告（/root/projects/reports/dsh-desktop-mobile-research.md）。外部平台 API 未实测处一律标注「待实测」，不做断言。
- 前置裁定（用户已批）：警官证书登录逻辑不公开；私有仓 deepseek-harness-plus-police 装实现 + overlay 构建时 file:// 注入，**不发私有 npm**；公开仓只留 cert 端口类型 + externalAuth seam + police edition 投影；P1 范围=生物锁/离线缓存/鸿蒙 Push Kit/44px 触控/自适应心跳 + 警官 cert 实现本体。

---

## 0. 一句话结论

**P1 在 P0 已落地骨架上补完两条线**：体验线=生物锁三端实现 + 离线只读缓存 + 推送服务端全链（FCM/APNs/鸿蒙 Push Kit，契约已就绪、实现缺口已定位）+ 44px 触控命中区 + 蜂窝自适应心跳；警官线=新建私有仓（native cert 模块 mTLS/KeyStore/HUKS/SecIdentity + cert-login Host 插件 + relay-cert-verifier + overlay 注入脚本）+ 公开仓 police edition 投影 + 隔离门禁复验。商店合规材料（Apple 4.2 原生能力支撑、Play Data Safety 表单、微信资质边界）随 P1 备齐，**上架动作仍留 P2**。全部设计基于 master 实读现状，不重复设计已落地部分。

---

## 1. 现状基线：P0 已落地 vs 缺口（全部实读 ✓）

### 1.1 已落地 master（P1 的起点，不重做）

| 已落地项 | PR | 证据路径 |
|---|---|---|
| P0 设计稿仓内副本 | #770 | docs/design/mobile-p0-webview.md |
| M1 桥契约包（cert.*/biometric.* 端口**类型**已声明；PUSH_EVENT_KINDS；bridgeProtocolVersion） | #779 | mobile/bridge-contract/src/native-bridge.ts:16-20（cert.available/signChallenge/login、biometric.status/unlock）、:92-113（应答类型+「公开构建不注册 cert 端口」注释） |
| M5 chrome60 降级构建 + 资产根探测 | #779 | mobile/bridge-contract/src/asset-root.ts；apps/web vite.config.legacy.ts |
| M6 推送**契约侧**（平台闭集/注册路由常量/注册体校验/投递请求类型） | #779 | mobile/bridge-contract/src/push-delivery.ts:11-60（PUSH_PLATFORMS=['fcm','apns','push-kit']、PUSH_REGISTER_PATH='/bridge/api/push/register'、parsePushRegistration 闭集校验、PushDeliveryRequest 只含 platform/token/kind） |
| M2/M3/M4 三端薄壳骨架（同契约 + 模拟器冒烟绿） | #778 | mobile/android/.../NativePorts.kt（PortRegistry：certPort/biometricPort/pushProvider 可空槽，null=unsupported，无空实现）、mobile/ios/DshShell/NativePorts.swift、mobile/harmony/entry/src/main/ets/bridge/NativePorts.ets |
| B' disclosure + R1/R2（MCP 另稿依赖，此处仅登记） | #738 | packages/core/tools/src/disclosure.ts |

### 1.2 缺口（P1 要补的，已逐一核实不存在）

| 缺口 | 核实证据 |
|---|---|
| 中继服务端推送：无 push/register 路由、无 DeviceRecord.pushToken、无 FCM/APNs/Push Kit 发送 | mobile-bridge-server/src/server.ts 全文 grep「push」仅命中数组 push（:120）；store.ts DeviceRecord 无 pushToken 字段 |
| 桌面事件订阅：mobile-bridge 无审批/turn 结束事件订阅、无 notify 帧发送 | mobile-bridge/src/index.ts grep「push/notify」仅命中数组 push（:930、:1028） |
| 壳推送 provider：三端 PushProvider 槽为空（注释明示「FCM 实现随 M6 推送服务端接线」） | NativePorts.kt PushProvider 注释；公开骨架 push.register 返回 unsupported |
| police edition：dshPlus.editions 只有 personal/team/intranet-team | packages/bundle/plus/package.json:1348 附近（dshPlus.editions 键） |
| 私有仓 deepseek-harness-plus-police：不存在 | /root/projects 目录清单无此仓 |
| 生物锁/离线缓存/44px/自适应心跳：未实现 | P0 设计稿 §8.3 列为 P1；壳骨架 biometric 槽空 |
| M8 自建中继生产部署：未落地（部署仓/运维面，不在 monorepo） | P0 设计稿 §8.1 M8 |

---

## 2. ① 私有仓 deepseek-harness-plus-police 结构（警官实现本体）

```text
deepseek-harness-plus-police/
  native/
    android-cert/           # Kotlin：AndroidKeyStore 客户端证书 + mTLS（Gradle includeBuild 供 overlay）
    harmony-cert/           # ArkTS：HUKS（HarmonyOS Universal KeyStore）证书模块（DevEco 本地模块）
    ios-cert/               # Swift：SecIdentity + Keychain（本地 Swift Package）
  packages/
    cert-login/             # Host 插件：connection.authentication 注册证书 AuthenticationProvider
                            #   （先例=mobile-bridge relayAuthenticator，index.ts:169、注册面 :865-870）
    relay-cert-verifier/    # 中继侧验证器：注入 BridgeServerOptions.externalAuth['cert']
                            #   （现成 seam：server.ts:31 类型、:467-476 /bridge/api/login/external 路由）
  overlay/
    inject.mjs              # 构建注入：native 模块拷入公开仓 mobile/*/police/（gitignore 位），
                            #   Host/中继插件以 pnpm file:// 依赖写入警官 profile；不发私有 npm；
                            #   注入前 pin 公开仓 commit（防契约漂移，P0 风险 10 对策）
  edition/
    police-manifest.json    # police edition 投影源（bundles 含 cert-login file:// 行）
  ca/                       # 警官 CA 根证书与签发规程（仅构建机/警官中继持有，不进任何公开产物）
```

### 2.1 证书登录双层设计（mTLS 传输层 + 应用层身份）

**传输层 mTLS（谁能连）**：警官中继是独立部署实例，Node https 服务开启 `requestCert:true + rejectUnauthorized:true + ca:[警官CA]`——无警官客户端证书的 TLS 连接直接握手失败，公网扫描/未授权设备在传输层即被拒。公开版中继不开 requestCert，行为不变。三端壳的 TLS 客户端证书应答：

| 端 | 平台 API | 状态 |
|---|---|---|
| Android GeckoView | GeckoSession.PromptDelegate.onClientCertRequest（选择 KeyStore 别名应答） | 官方 API 存在，**实机待实测** |
| iOS WKWebView | WKNavigationDelegate.didReceiveAuthenticationChallenge（NSURLAuthenticationMethodClientCertificate → SecIdentity credential） | **实机待实测**（WKWebView 客户端证书历史上有版本差异） |
| 鸿蒙 ArkWeb | Web 组件 onClientCertRequest 回调 | **官方文档核对 + 实机待实测** |

**降级路径（决策点 A）**：若某端平台客户端证书 API 实测不可用，该端退回「应用层证书登录 + 警官内网专线/VPN 网络层隔离」，mTLS 只在可用端强制；降级不改变应用层身份协议。

**应用层证书登录（我是谁）**：复用现成 external 登录路由，不新造登录协议：

```text
壳 cert.available → true（overlay 注入后注册）
壳 cert.signChallenge(challenge)：
  challenge = 中继下发随机 nonce + 时间戳 + purpose（防重放）
  KeyStore/HUKS/SecIdentity 私钥签名（私钥永不出安全硬件）
  → {signature: base64, certChain: PEM[]}
bridge 页 → POST /bridge/api/login/external {provider:'cert', payload}
  → relay-cert-verifier：验证书链（警官 CA）+ 验签（nonce 未过期未用）
  → externalId = 证书主体标识（警号/_CN）映射
  → store.loginExternal('cert', externalId)（server.ts:473 现成调用）→ 登录态
```

- **生物锁协同**：Android KeyStore `setUserAuthenticationRequired(true)` / HUKS 用户认证绑定 / iOS Keychain `kSecAttrAccessibleWhenUnlockedThisDeviceOnly` + LAContext——警官版私钥使用本身要求生物识别，证书登录天然带生物因子（§5.1）。
- **cert-login Host 插件职责**：警官桌面 Host Web 准入的证书 AuthenticationProvider（`ctx.inject(['connection','connection.authentication'])` 注册，先例 relayAuthenticator index.ts:865-870）；警官桌面浏览器走系统证书库/USB Key 的 TLS 客户端证书或同挑战协议。桌面 cert 登录为警官版可选面（决策点 C），P1 首验移动链路。
- **relay-cert-verifier 注入**：警官中继启动配置 `externalAuth:{cert: verifier}`（server.ts:31 类型现成）；公开中继配置不含 cert provider，`unknown provider` 拒绝（server.ts:471 现成 fail-closed）。

### 2.2 构建注入与隔离（沿用 P0 ADR-7，细化验收）

1. 警官构建机 clone 公开仓（pin commit）+ 私有仓；`overlay/inject.mjs` 拷 native 模块入 `mobile/*/police/`（公开仓 gitignore 位，只有 README）；Gradle includeBuild / Xcode 本地 Package / DevEco 本地模块引用。
2. cert-login / relay-cert-verifier 以 **pnpm file:// 依赖**写入警官 profile（先例：build-personal-release.sh DIST_SOURCE 本地 swap，189-199 行实读✓）；**不发布任何私有 npm 包**。
3. 隔离门禁（§7 验收 6）：公开仓 git grep 零警官实现字符串；公开产物字符串扫描；personal/team/intranet-team 三 edition 投影构建均不含 cert-login；police 投影仅在警官构建机可解析。

---

## 3. ② 公开仓现成接缝核证表（P1 只消费，不新造）

| 接缝 | 实读证据 | P1 消费方式 |
|---|---|---|
| cert 端口类型（available/signChallenge/login）+「公开构建不注册」语义 | mobile/bridge-contract/src/native-bridge.ts:16-18、:92-102 | 私有 native 模块按类型实现；公开骨架 PortRegistry certPort=null → unsupported ✓ 已落地 |
| biometric 端口类型（status/unlock，denied 错误语义） | native-bridge.ts:19-20、:107-113 | §5.1 三端实现按类型落地 |
| 中继 externalAuth provider→verifier seam | server.ts:31（类型）、:284（默认空）、:467-476（路由+unknown provider 拒绝） | relay-cert-verifier 注入，零路由改动 |
| Host AuthenticationProvider 注册面 | mobile-bridge/src/index.ts:14（类型 import）、:169-180（relayAuthenticator 先例）、:865-870（connection.authentication 注册） | cert-login 同法注册 |
| 推送契约（平台闭集/注册路由/注册体校验/投递请求） | push-delivery.ts:11-60 | §5.3 服务端与壳 provider 按契约实现，**契约不改** |
| DeviceRecord（待扩展 pushToken/platform） | store.ts:26-33 | 加字段，撤销 owner 不变 |
| edition 投影机制 | build-personal-release.sh:189-232（dsh manifest --edition + DIST_SOURCE swap）；dshPlus.editions（bundle/plus/package.json） | §4 police 投影 |
| edition 门禁 | verify-plus-governance.ts:265 附近 assertEditionBundlesResolve | §4 门禁策略 |
| 设备撤销唯一 owner | index.ts:1071（DELETE devices）→ server.ts:518；phone.ts:298-302（revoked 持久化+暂停隧道） | pushToken 失效与离线缓存清理挂同一 owner，不新增第二撤销路径 |

---

## 4. ③ police edition 投影（公开仓唯一警官可见面）

- **落点**：packages/bundle/plus/package.json `dshPlus.editions` 新增 `police` 键：label「警官版」、profile 沿用 plus、bundles=个人版基线裁剪（去掉公开分发特有行，按警官需求定）+ `cert-login`（file:// 源 specifier）+ `relay-cert-verifier` 随中继部署配置（不进 Host bundles）。
- **投影命令**：`dsh manifest --distribution @sparkelf/dsh-plus --edition police`（build-personal-release.sh 现成链路，--edition 参数已支持任意 edition id）。
- **门禁策略（关键设计）**：assertEditionBundlesResolve 要求「每个 edition 的 bundle 行在其投影依赖内可解析」——police 行是 file:// 源，**只有警官构建机可解析**。因此：公开 CI 断言 personal/team/intranet-team 投影**不含** cert-login 行（可解析性门禁照常）；police 投影的可解析性验证只在警官构建机执行（环境标记区分），公开 CI 对 police 行只验「存在且为 file:// specifier」不验解析。这保持门禁语义不破（每个 edition 在**其构建环境**内可解析）。
- **公开仓零实现**：police edition 投影只是「挂载声明」；cert-login 包本体、native 模块、CA 全在私有仓。公开仓可见面=edition 键 + cert 端口类型 + 注入位 README（P0 已落地部分不再新增）。

---

## 5. ④ 体验线分期设计

### 5.1 生物锁（biometric 端口三端实现）

- **平台实现**：Android BiometricPrompt（BIOMETRIC_STRONG，Class 3）；iOS LocalAuthentication（LAContext，deviceOwnerAuthenticationWithBiometrics）；鸿蒙 userAuth（FACE/FINGERPRINT，按设备能力）。
- **锁时机**：壳冷启动 + 后台返回超过阈值（Config 字段 `biometricIdleLockSeconds`，默认 300；不硬编码，仓规）。锁的是**壳本地访问**，不替代 E2EE 配对——配对凭据仍在 SW/配对体系，生物锁失败不销毁配对。
- **失败恢复**：生物识别失败/取消 → `denied` 错误（契约现成语义）→ 壳显示重试；设备无生物能力/未录入 → status() 报告 unavailable → 公开版降级为「无本地锁」（现状），警官版降级为设备口令（KeyStore/HUKS 认证绑定跟随设备凭据）。
- **警官强绑定**：警官版私钥 setUserAuthenticationRequired → cert.signChallenge 本身触发生物识别（§2.1），生物锁与证书登录共用一次认证窗口（平台允许的时间窗内）。
- **推送不受锁影响**：通知内容本就是种类级（P0 ADR-4），锁屏通知照常显示；点按进壳先解锁再取详情。

### 5.2 离线缓存（只读，决策点 B）

- **静态资产**：SW precache 现成 per-pair 资产桶（phone.ts:161-302）扩展为「配对成功后预取核心资产清单」，冷启动/弱网秒开；资产桶已按配对隔离，撤销即清（现成 owner）。
- **会话只读缓存**：新增加密 CacheStorage 桶——最近 N 个会话的最近 M 条消息快照（N/M 为 Config，默认 5/50），密钥由配对密钥 HKDF 派生（与隧道同源密钥体系，不新造凭据）；页面离线时渲染只读视图 + 明确「离线」标识。
- **离线写不做**：写操作离线时明确拒绝并提示（不排队、不乐观写——避免离线冲突合并复杂度，P2 再评估）。
- **清理策略**：设备撤销（revoked 持久化现成）→ 清全部缓存桶；登出/配对过期 → 同清；缓存 TTL Config（默认 7 天，与 sessionDays 对齐）。敏感数据边界：缓存只存会话文本快照，不存凭据/密钥材料；警官版离线缓存默认关闭（Config，警官数据不落手机缓存，决策点 C）。

### 5.3 推送全链补完（含鸿蒙 Push Kit，契约已就绪只补实现）

数据流沿用 P0 §4.3（外层最小元数据 + 原生通道），P1 补四段实现：

1. **桌面事件源**（mobile-bridge/src/index.ts）：订阅 interaction 审批请求 + session turn 结束成败（现成 Host 服务，capability seam 接线，不改 agent-loop）→ 发 notify 帧：外层 `{id, push:{kind}}` + E2EE blob（完整事件）。kind 闭集=PUSH_EVENT_KINDS（契约现成）。
2. **中继注册与存储**（mobile-bridge-server）：`POST /bridge/api/push/register`（PUSH_REGISTER_PATH 契约常量），parsePushRegistration 闭集校验（现成函数直接用）；DeviceRecord 加 pushToken/platform（store.ts:26-33）；**撤销设备同步失效 pushToken**（挂现有撤销 owner）。
3. **中继投递**（新模块 push.ts）：按 PushDeliveryRequest（契约现成类型）调平台 provider——FCM HTTP v1（service account JSON）/ APNs p8（ES256 JWT）/ **Push Kit REST**（华为 AGC：agconnect-services.json 配置 + OAuth client_credentials token + push-api.cloud.huawei.com messages:send）。投递 payload 只含种类级文案，**无会话 ID/标题/内容**（契约注释已钉死，抓包验收）。外层 push 字段转发前剥离（P0 协议）。
4. **壳 PushProvider 三端**（NativePorts 槽现成）：Android firebase-messaging getToken（**国内无 GMS 设备走 Push Kit/厂商通道，见决策点 D**）；iOS UIKit registerForRemoteNotifications + APNs token；鸿蒙 pushService.getToken（AGC 配置）。token 交 bridge 页调 push/register；onEvent 收点按 → 开壳 → 隧道取详情。

- **国内可达性（警官主场景）**：警官设备以华为/荣耀为主 → **Push Kit 优先**；FCM 服务海外/带 GMS 设备；不引入第三方厂商通道聚合 SDK（隐私面与警官审查成本）。无推送通道设备降级=壳前台时 WS 实时通知（现状能力），如实标注。
- **iOS 壳内无 Web Push**（P0 已核证）→ APNs 是唯一可靠路径，本设计不依赖内核 Web Push。

### 5.4 44px 触控命中区

- **标准**：调研 #11627 草案 + dsh-ui-lab 真比例测量法（335 个触控目标最小 44px 实测先例）。
- **落点**：apps/web 移动视口交互目标审计（审批卡按钮/会话列表项/输入区/设置项优先）；尺寸修正在 ui-theme token 层 + 组件级，不散落魔法数；与 P0 降级 bundle 的 CSS 回退层协同（postcss-preset-env 已在降级链）。
- **验收**：verify-kit 测量脚本（枚举可交互元素 bounding box ≥44px）+ 实机审批卡操作全路径（仓规：UI 验收实机截图）。

### 5.5 蜂窝自适应心跳

- **现状**：桌面→中继 30s 固定心跳（server.ts:624-672）；手机 SW↔中继 /ws/client 独立 WS。调研 #10402：2s 心跳~12s 断连与蜂窝相冲是社区五大阻塞之一。
- **设计**：
  - 手机侧：壳原生网络检测（Android ConnectivityManager / iOS NWPathMonitor / 鸿蒙 connection API）→ 桥契约**新增事件** `network.state {type:'wifi'|'cellular'|'offline'}`（加法扩展，bridgeProtocolVersion 握手校验现成）→ SW 按状态调 WS 心跳：Wi-Fi 30s / 蜂窝 45-60s+抖动 / 离线暂停；`visibilitychange` 回前台急切重连（不等心跳周期）。
  - 桌面侧：心跳间隔参数化 Config（heartbeatMs+jitter，现 30s 为默认），不硬编码（仓规）。
  - 中继侧：idle 超时 ≥ 2×最大心跳+余量（协调验证列入验收）；后台/锁屏不依赖 WS 保活——可达性靠原生推送（P0 ADR-4 分工不变）。
- **不做**：UA 嗅探、第二套协议；navigator.connection 为 Chromium 专属 API，GeckoView 不可用，故网络状态以壳原生检测为唯一 owner。

---

## 6. ⑤ 商店合规（材料随 P1 备齐，上架动作 P2）

| 项 | 要求 | P1 产出 |
|---|---|---|
| Apple 4.2 最低功能 | 纯壳包网站会被拒；需实质原生能力 | 原生推送（APNs）+ 生物识别锁 + 警官证书登录 = 三项实质原生能力清单与演示材料；「远程控制自己电脑上的 agent」形态有 Claude/ChatGPT/Cursor 远程 IDE 上架先例（调研 §3/§6）；先 TestFlight 验证 |
| Play Data Safety | 如实披露数据类型/加密/删除 | 表单草案：收集=设备路由 ID+事件种类元数据+推送 token；E2EE 内容不出隧道（盲转发设计，server.ts 头注）；传输加密（TLS+E2EE 双层）；删除请求=设备撤销（现成 owner，缓存/pushToken 同步清）；隐私政策正文（mobile/README.md 隐私披露节，P0 ADR-4 已钉） |
| 微信资质 | 开放平台 APP_ID/SECRET + URL Scheme | 无资质前只开邮箱验证码登录（server.ts wechat seam 现成但配置关闭）；资质申请列为警官/公开分发前置项，不阻塞 P1 技术面 |
| 品牌 | bridge 手机页现用官方 DeepSeek 品牌（README 明示） | 按 BRAND_GUIDELINES.md 参数化替换（P0 已列公开分发前置项，P1 完成资产与参数化） |
| 鸿蒙 | AppGallery 公开 / 华为企业证书内部 | 警官定向走企业内部分发；公开版 AppGallery 材料随 P2 |
| 自购证书 | Android upload key（自管）/ Apple Developer $99/年 / 鸿蒙企业证书 | 采购清单与保管规程（keystore 离线保管，P0 §7.1 沿用） |

---

## 7. ⑥ 分期任务清单 + 并行图 + 验收判据

### 7.1 任务清单

| 模块 | 目标 | 文件范围 | 前置 |
|---|---|---|---|
| P1-A1 生物锁 | 三端 biometric 端口实现 + 锁时机/恢复 | mobile/{android,ios,harmony} 壳内 biometric 模块 + 壳 Config | P0 契约✓ |
| P1-A2 离线缓存 | SW precache + 加密只读会话缓存 + 清理 | mobile-bridge-server/src/phone.ts、bridge 页离线视图 | P0 资产桶✓ |
| P1-A3 44px 触控 | 移动视口命中区审计+修正+测量脚本 | apps/web（token 层+组件）、verify-kit 测量脚本 | 无 |
| P1-A4 自适应心跳 | network.state 契约事件 + SW 分级心跳 + 急切重连 + Config 参数化 | bridge-contract（加法）、phone.ts、mobile-bridge Config、server.ts 超时协调 | 契约版本握手✓ |
| P1-B1 推送桌面侧 | 审批/turn 事件订阅 + notify 帧 | mobile-bridge/src/index.ts | P0 协议✓ |
| P1-B2 推送服务端 | push/register 路由 + DeviceRecord 扩展 + FCM/APNs/Push Kit 投递 | mobile-bridge-server/src/{server,store,push}.ts | 契约✓；与 B1 同 PR 或紧邻 PR（协议两端同步，仓规） |
| P1-B3 壳推送 provider | 三端 PushProvider 实现 + AGC/FCM/APNs 配置 | mobile/{android,ios,harmony} | B2 路由 |
| P1-C1 私有仓 | native cert 三模块 + cert-login + relay-cert-verifier + inject.mjs | 私有仓（新建） | 公开仓接缝✓（§3） |
| P1-C2 police 投影 | dshPlus.editions.police + 门禁策略 + 隔离扫描 | packages/bundle/plus/package.json、verify-plus-governance.ts | C1 包名定稿 |
| P1-C3 警官中继部署 | mTLS 中继实例 + 专线/VPN + CA 签发规程 | 部署仓/运维（不在 monorepo 运行态） | C1、M8 自建中继 |
| P1-D 合规材料 | Data Safety 草案 + 4.2 能力清单 + 隐私政策 + 品牌参数化 | mobile/README.md、品牌资产、docs | A1/B3 能力定稿 |

并行图：A1/A2/A3/A4 并行（文件范围不相交；A2 与 B2 同改 mobile-bridge-server 的区段由 lead 集成按 PR 顺序合并）→ B1→B2→B3 串行链（协议两端同 PR 同步）→ C1→C2→C3 串行链（私有仓独立，与 A/B 全并行）→ D 汇总 → **集中验收**。

### 7.2 验收判据（集中验收，实机 UI 全路径；smoke 只作环境就绪不作证据）

1. **生物锁**：三端实机冷启动/后台超阈值返回 → 生物解锁成功；失败/取消 → denied 恢复路径；无生物能力设备降级路径；警官版 cert.signChallenge 触发生物认证实锤。
2. **离线缓存**：飞行模式开壳 → 缓存会话只读可看 + 离线标识；写操作明确拒绝；桌面撤销 → 缓存全清（实机验证）；警官版默认关闭生效。
3. **推送三事件**：三端实机锁屏/杀进程态收到需审批/完成/失败通知，点按 → 隧道详情；**鸿蒙 NEXT 实机 Push Kit 全路径**；抓包实证推送 payload 与中继外层均无会话内容；撤销后 pushToken 失效（不再收到推送）。
4. **44px**：测量脚本全交互目标 ≥44px（审批卡/会话列表/输入区优先）+ 实机审批操作截图。
5. **心跳**：蜂窝实机前后台切换 30 分钟无断连风暴；回前台重连 <3s；中继 idle 超时与最大心跳协调验证。
6. **警官证书登录 + 隔离复验**：警官构建机注入 → mTLS 握手成功（抓包 CertificateRequest/CertificateVerify，或降级路径的网络层隔离实证）→ 证书登录全路径 → 桌面撤销 → 重新登录；公开仓 git grep 零警官实现字符串；公开产物字符串扫描；personal/team/intranet-team 投影构建不含 cert-login；police 投影警官构建机门禁 PASS。
7. **合规材料**：Data Safety 表单草案 + 4.2 原生能力清单 + 隐私政策文本评审通过（上架动作 P2，不在本验收）。

---

## 8. ⑦ 风险清单

| # | 风险 | 事实/证据 | 对策 |
|---|---|---|---|
| 1 | 平台 TLS 客户端证书 API 差异 | GeckoView onClientCertRequest 官方存在；WKWebView 客户端证书历史版本差异；ArkWeb 待核对 | 三端实机列验收 6；不可用端降级应用层+专线（决策点 A），不赌单端 API |
| 2 | HUKS/KeyStore 证书导入格式 | 警官 CA 签发 PKCS12/DER 与平台 keystore 导入兼容性未实测 | P1-C1 首周做导入 spike；格式约束写进 CA 签发规程 |
| 3 | 国内推送可达性 | FCM 依赖 GMS，警官国产设备普遍无 | Push Kit 优先（华为/荣耀）；无通道设备降级前台 WS 通知并如实标注；不引入聚合 SDK |
| 4 | 离线缓存敏感数据 | 会话文本落手机缓存 | 加密桶（配对密钥派生）+ 撤销即清 + TTL + 警官版默认关 |
| 5 | 警官注入漂移 | file:// overlay 与公开仓契约版本错配 | inject.mjs pin 公开仓 commit + bridgeProtocolVersion 握手 + edition 门禁 + 隔离扫描（P0 风险 10 沿用） |
| 6 | 心跳与中继超时错配 | 蜂窝心跳拉长后中继 idle 超时可能先断 | 超时 ≥2×最大心跳+余量，协调验证列验收 5；参数全 Config |
| 7 | 生物识别强度 | Class 2 弱生物可被 spoof | Android 仅 BIOMETRIC_STRONG；iOS/鸿蒙平台生物 API 本身强认证；警官私钥认证绑定平台强认证 |
| 8 | 推送元数据隐私 | 中继/推送通道见事件种类+路由 ID | P0 ADR-4 闭集校验现成（parsePushRegistration/PushDeliveryRequest）；抓包验收 + Data Safety 如实披露 |
| 9 | 44px 修正回归桌面 | token 层改动影响桌面视口 | 移动断点内生效 + 桌面截图对照（verify-kit） |

---

## 9. ADR 汇总 + 送审决策点

- **ADR-P1-1 证书登录=双层（mTLS 传输准入 + externalAuth 应用身份）**，复用现成 seam 零新协议；平台 API 不可用端降级应用层+网络层隔离。
- **ADR-P1-2 离线=只读缓存**，不做离线写队列；加密桶+撤销即清+警官默认关。
- **ADR-P1-3 推送=契约已就绪只补实现**；国内 Push Kit 优先，不引入厂商聚合 SDK；payload 零会话内容（契约钉死+抓包验收）。
- **ADR-P1-4 生物锁=壳本地锁**，不替代 E2EE 配对；警官版与私钥认证绑定共用认证窗口。
- **ADR-P1-5 心跳=壳原生网络检测唯一 owner + 分级参数 Config**；不做 UA 嗅探；后台可达性靠原生推送不靠 WS。
- **ADR-P1-6 police edition=投影声明在公开仓、实现全在私有仓**；门禁按构建环境区分可解析性验证，公开 CI 验「公开 edition 不含警官行」。

**送审决策点**（需 lead/用户拍板）：
- **A. mTLS 双层 vs 仅应用层**：推荐双层（警官内网零信任：传输层拒未授权设备+应用层定身份）；若三端实测有平台 API 不可用，该端降级应用层+专线，不阻塞整体。
- **B. 离线只读 vs 离线写队列**：推荐只读（冲突合并复杂度留 P2）；备选写队列需新冲突协议，工作量翻倍。
- **C. 警官版策略**：生物锁强制（推荐）+ 离线缓存默认关（推荐）+ 桌面 cert 登录是否 P1 纳入（推荐 P1 只验移动链路，桌面 cert 登录 P2）。
- **D. 国内推送通道**：推荐 Push Kit 优先+FCM 海外，无聚合 SDK；若警官设备含小米/OV 需评估厂商通道（各自资质与审查成本），本稿不默认纳入。
- **E. police edition profile 命名与 bundles 裁剪清单**：推荐 profile 沿用 plus、bundles 以个人版基线裁剪，具体清单随 C1 包名定稿送审。

---

## 10. 证据与实读路径

仓内实读（/root/projects/deepseek-harness-plus，master，2026-12-10）：
- mobile/bridge-contract/src/native-bridge.ts:16-20、:31-32、:92-113（cert/biometric 端口类型与 unsupported/denied 语义）；push-delivery.ts:11-60（PUSH_PLATFORMS/PUSH_REGISTER_PATH/parsePushRegistration/PushDeliveryRequest）；asset-root.ts。
- mobile/android/.../NativePorts.kt（PortRegistry 可空槽、PushProvider 注入注释、DefaultAppPort edition 字段）；mobile/ios/DshShell/NativePorts.swift、mobile/harmony/.../NativePorts.ets（同构槽）。
- mobile-bridge-server/src/server.ts:31/284/467-476（externalAuth seam+unknown provider 拒绝）、:444-465（email 登录先例）、:624-672（30s 心跳/4001）；store.ts:26-33（DeviceRecord）；phone.ts:161-302（per-pair 资产桶/撤销持久化）。
- mobile-bridge/src/index.ts:14/169-180/865-870（AuthenticationProvider 类型/relayAuthenticator/connection.authentication 注册）、:1071（撤销 owner）。
- packages/bundle/plus/package.json dshPlus.editions（personal/team/intranet-team，:1348 附近）；scripts/deploy/build-personal-release.sh:189-232（DIST_SOURCE swap+edition 投影）；scripts/verify-plus-governance.ts:265 附近（assertEditionBundlesResolve）。
- git log：#770（P0 设计稿）、#779（M1/M5/M6 契约侧）、#778（M2/M3/M4 骨架）、#738（B' disclosure）。
- P0 设计稿 /root/projects/reports/mobile-p0-design.md（ADR-1..7、推送协议、警官边界）；调研报告 /root/projects/reports/dsh-desktop-mobile-research.md（#10402 心跳/44px/#11627、4.2/Data Safety/微信资质、自托管中继）。

证据局限：GeckoView/WKWebView/ArkWeb 客户端证书 API 实机行为、HUKS/KeyStore 证书导入格式、Push Kit 真机可达性、44px 测量基线均标注 P1 实测，本稿不做断言；「警官设备以华为/荣耀为主」为场景假设，实际设备清单随警官需求定稿。

（用时披露：任务 10min 帽，核证+成稿超帽，已在里程碑消息向 lead 披露。）
