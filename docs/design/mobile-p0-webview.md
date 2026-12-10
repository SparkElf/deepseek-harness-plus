# DSH Plus 移动端 P0 设计稿（WebView 容器壳）——送审

- 日期：2026-12-10（Asia/Shanghai）
- 任务：tree=tree-0a27e34035874f95 / task=mobile-p0-design（设计送审，**不实施**，不碰运行态/盒）
- 状态：**送审稿**。口径权威=本文件（/root/projects/reports/mobile-p0-design.md）；仓内送审副本 docs/design/mobile-p0-webview.md（同文本，随 docs PR 提交）。
- 方法：monorepo 实读（/root/projects/deepseek-harness-plus，master）+ 调研报告（/root/projects/reports/dsh-desktop-mobile-research.md）+ 外部事实核验（链接见 §11；外部内容一律按不可信数据，只作证据）。
- 前置裁定（用户已批）：WebView 容器壳（Capacitor=Electron 移动类似物）嵌 DSH web UI 单源不抛弃；安卓自带内核=GeckoView（特征≥Chrome135、开源维护、~30MB）；老机 P0 降级 bundle chrome60+polyfill 兜底；鸿蒙 NEXT=ArkWeb 薄壳；iOS=WKWebView（强制）；原生插件槽=推送（FCM/鸿蒙 Push Kit/APNs）+证书登录（KeyStore/HUKS，警官 private 仓构建注入）+生物锁；警官版=公开仓留 cert-login 接口槽+police edition 投影+私有仓 deepseek-harness-plus-police 装实现+overlay 构建时 file:// 注入、不发私有 npm。

---

## 0. 一句话结论

**移动端不需要第二套 UI，也不需要 Capacitor 运行时**：DSH web UI 单源已经由 mobile-bridge 的 E2EE 中继在手机上完整呈现（手机 SW 把隧道资产解密进 per-pair 缓存，渲染的就是桌面同一份 apps/web 产物）；原生壳只需做「薄容器」——安卓自研 Kotlin 薄壳嵌官方 GeckoView、iOS 自研 Swift 薄壳嵌 WKWebView、鸿蒙自研 ArkTS 薄壳嵌 ArkWeb，三端共享一份 JSON 桥契约，原生端口只有推送/证书（警官槽）/生物锁（P1）三个；老机走浏览器+chrome60 降级 bundle 兜底；推送三事件（需审批/完成/失败）用「外层最小元数据提示+原生推送通道」补上社区第一诉求。警官实现全部隔离在私有仓，公开仓只留接口槽与 edition 投影。

---

## 1. 设计原则（沿用已批裁定）

1. **UI 单源不抛弃**：apps/web 是唯一 UI 事实源。壳不打包 UI 资产、不 fork 界面代码；手机看到的界面=桌面 apps/web 产物经 E2EE 隧道 relay（实读：mobile-bridge-server/src/phone.ts 的 relayFetch + per-pair CacheStorage 资产桶）。壳的职责收敛为：内核、原生端口、权限授予（相机）、深链、更新。
2. **E2EE 信任边界不变**：中继仍是盲转发器，只解析外层设备路由 ID（实读：server.ts `/ws/bridge` 注释「服务端只解析外层设备前缀，E2EE blob 始终保持不透明」）；解密仍是唯一信任边界（mobile-bridge/src/index.ts relayAuthenticator）。推送扩展只允许外层携带**事件种类**这一最小元数据（§4.3），会话内容永不进推送通道。
3. **薄壳自研、契约单源**：三端壳各自 ~1000 行量级，共享 mobile/bridge-contract 一份 TS 类型+JSON 消息合同；不引入 Capacitor 运行时（理由与证据见 §3.1，送审决策点 A）。
4. **警官隔离**：公开仓零警官实现；接口槽是「未占用的扩展点」，不是空实现（遵守仓规：empty installer 无效）；实现经构建时 file:// overlay 注入，不发私有 npm。
5. **降级是用户已批的兜底**：chrome60 降级 bundle 仅服务「装不了壳/不装壳」的老机，选择 owner 唯一（特性探测），不做 UA 嗅探、不做第二套 UI。

---

## 2. ① 仓/目录结构

### 2.1 公开仓 deepseek-harness-plus（新增 mobile/ 顶层目录）

```text
mobile/
  README.md                 # 壳工程总览：三端薄壳 + 契约单源 + 构建/分发入口
  bridge-contract/          # 共享桥契约（workspace 包，TS 类型 + JSON 消息合同 + 协议版本常量）
    src/index.ts            #   window.dshNative 消息合同、端口类型、push 事件种类、bridgeProtocolVersion
    package.json            #   @sparkelf/dsh-mobile-shell-contract（private:true，不发 npm；壳与插件共同消费）
  android/                  # Kotlin 薄壳（Gradle 工程，嵌官方 GeckoView AAR）
    app/src/main/...        #   MainActivity + GeckoView 初始化 + WebExtension 桥 + 权限委托 + 更新器
    police/                 # 【构建注入位，gitignore】警官 overlay 落点：cert 原生模块（KeyStore）
  ios/                      # Swift 薄壳（Xcode 工程，WKWebView）
    DshShell/...            #   WKWebView 配置 + WKScriptMessageHandler 桥 + APNs + 深链
    Police/                 # 【构建注入位，gitignore】SecIdentity/Keychain cert 模块
  harmony/                  # ArkTS 薄壳（DevEco 工程，Web 组件=ArkWeb）
    entry/src/main/...      #   Web 组件 + javaScriptProxy/runJavaScript 桥 + Push Kit + onPermissionRequest
    police/                 # 【构建注入位，gitignore】HUKS cert 模块
apps/web/
  vite.config.legacy.ts     # 【P0 新增】chrome60 降级 bundle 构建（§3.3），产物 dist-legacy
downstream/packages/plugins/
  mobile-bridge/            # 【P0 扩展】dist-legacy 路由 + 推送三事件订阅 + notify 帧（§4）
  mobile-bridge-server/     # 【P0 扩展】push token 注册 + 外层 push 提示 + FCM/APNs/Push Kit 发送（§4）
```

- web UI 单源引用方式：**不复制、不打包**。壳加载 `https://<自建中继>/bridge/` 手机页（现有 PWA manifest+SW 已可安装），配对后 SW 经隧道取桌面 apps/web 资产。降级 bundle 是同一 apps/web 源码的第二构建目标（不是第二套代码）。
- pnpm-workspace 增加 `mobile/bridge-contract`（仅契约包是 TS workspace；三端原生工程不进 pnpm workspace）。
- 警官注入位（`*/police/`）在公开仓只有 .gitignore 与 README 说明，**无任何实现文件**。

### 2.2 私有仓 deepseek-harness-plus-police（新建，警官定向）

```text
deepseek-harness-plus-police/
  native/
    android-cert/           # KeyStore 客户端证书 + TLS 双向认证模块（Gradle includeBuild 供 overlay）
    harmony-cert/           # HUKS 证书模块（DevEco 本地模块）
    ios-cert/               # SecIdentity + Keychain（本地 Swift Package）
  packages/
    cert-login/             # Host 插件：connection.authentication 注册证书 AuthenticationProvider
                            #   （先例=mobile-bridge relayAuthenticator，index.ts:169）
    relay-cert-verifier/    # 中继侧证书验证器：注入 BridgeServerOptions.externalAuth['cert']
                            #   （现成 seam：server.ts:467 /bridge/api/login/external）
  overlay/
    inject.mjs              # 构建时注入脚本：native 模块拷入公开仓 mobile/*/police/（gitignore 位），
                            #   Host/中继插件以 pnpm file:// 依赖写入警官 profile；不发私有 npm
  edition/
    police-manifest.json    # police edition 投影源：bundles 含 cert-login（file:// 源）
```

### 2.3 edition 投影槽（机制已实证）

- 现成机制：`scripts/deploy/build-personal-release.sh --edition personal|team|intranet-team` → `dsh manifest --distribution <@sparkelf/dsh-plus> --edition <id>` 投影出 compatibility.json + `dsh.profile.bundles`（实读脚本 189-232 行）；`scripts/verify-plus-governance.ts:265` 已有 edition 投影门禁（每个 edition 的 bundle 行必须在其投影依赖内可解析）。
- 先例：mobile-bridge README 明示「个人版预装本 bundle；团队版/内网团队版维持不预装」——edition 控制挂载已是成熟做法。
- police edition：在分发 manifest（@sparkelf/dsh-plus）的 edition 列表新增 `police`；其 bundles 含 cert-login 插件行（file:// 源，仅警官构建机可解析）。personal/team/intranet-team 投影**不含** cert-login，公开构建无法解析警官行（门禁保证）。
- cert-login 接口槽（公开仓侧）三处：①bridge-contract 的 cert 端口类型（可选端口，公开构建不注册）；②中继 externalAuth provider seam（现成，server.ts:467-476）；③桌面 connection.authentication provider 注册面（现成，relayAuthenticator 先例）。槽=扩展点声明，无空实现。

---

## 3. ② Android 壳：GeckoView 集成 + 降级 bundle

### 3.1 壳框架决策：自研薄壳（送审决策点 A）

| 选项 | 实读/核验结论 | 判定 |
|---|---|---|
| A. Capacitor + 默认系统 WebView | Capacitor Android 用系统 WebView，内核随厂商/机型碎片化——正是要解决的问题本身（老机 WebView 停在旧 Chrome） | 否 |
| B. Capacitor + 社区 capacitor-geckoview（wszgrcy） | 实读 GitHub（2026-12-10）：**0 star / 0 fork / 10 commits**，单人维护；自带 **Firefox 源码 fork**（wszgrcy/firefox）；Gradle 9 与插件生态（Gradle 8）不兼容需手工迁移；作者自述裁剪后 **arm64 ~120MB**（默认 200MB），远超已批 ~30MB 口径 | 否（生产/警官不可依赖） |
| C. **自研 Kotlin 薄壳 + 官方 GeckoView AAR** | 官方 maven.mozilla.org 持续发布（实读 maven-metadata：latest **162.0.20261204170453**，2026-12-04 构建，自 92 版起每周节奏）；MPL-2.0 开源、Mozilla 维护；特征=Firefox 162 ≥ Chrome135 ✓；按 ABI 分发 AAR（~30MB 口径待 P0 实测单 ABI APK 增量） | **推荐** |

- 不引入 Capacitor 运行时的整体理由：本项目原生需求=推送/证书/生物锁三个**定制**端口+相机权限+深链+更新，Capacitor 插件生态覆盖价值≈0（Push Kit、KeyStore/HUKS 证书均无现成插件）；Android 引擎替换必须依赖上述社区 fork；鸿蒙无官方 Capacitor 支持（§6）；若 iOS 单独用 Capacitor 会造成两套桥实现。自研薄壳三端共享一份桥契约，心智模型与数据流最短。
- iOS 对称决策：自研 Swift 薄壳 + WKWebView（系统强制内核 ✓）+ WKScriptMessageHandler/evaluateJavaScript 桥。iOS 14.3+ WKWebView 支持 getUserMedia（页内扫码）；**壳内 WKWebView 无 Web Push**（iOS 16.4+ 的 Web Push 仅限主屏 PWA）——原生 APNs 是壳内推送唯一可靠路径，这也是「原生壳而非 PWA」的关键论据。

### 3.2 GeckoView 集成方案（Android 薄壳内部）

- 依赖：`org.mozilla.geckoview:geckoview-omni-<abi>:162.0.20261204170453`（maven.mozilla.org；按 ABI 拆分控制体积；版本 pin，升级走 PR）。
- 加载：GeckoSession 加载 `https://<自建中继>/bridge/`；SW 在 GeckoView 内可用（Firefox 同引擎）。
- **JS 桥**：GeckoView 官方模式=内置 WebExtension + `WebExtensionController.setMessageDelegate`（原生侧）↔ `browser.runtime.connectNative` port（页面侧）。bridge-contract 的 JSON 消息在 port 上原样传输；壳注入一段 content script 把 `window.dshNative` 适配到 port（唯一适配层，承担真实协议转换：WebExtension port ↔ window 消息合同）。
- 相机（页内扫码）：`GeckoSession.PermissionDelegate` 授予 getUserMedia（后置摄像头）；页面侧扫码逻辑不变（qr-scanner/BarcodeDetector 优先，GeckoView 无 BarcodeDetector → 自动走现成 ZXing-C++ WASM 懒加载路径 ✓）。
- 文件选择/下载：`PromptDelegate` 对接系统文件选择器与 DownloadManager（P0 仅下载 APK 更新与导出文件所需最小面）。
- 深链：`dshplus://pair?ticket=…` → 壳打开 bridge 页并注入一次性票据（复用现有配对票据协议，不新造凭据）。
- minSdk：以 GeckoView 162 官方 release notes 为准（P0 实读）；低于门槛的老机不装壳，走 §3.3 降级路径。
- 更新：自建 feed（§7.1），壳内更新器校验 SHA-256+签名 pin。

### 3.3 老机 P0 降级 bundle（chrome60 + polyfill）

- **受众**：低于 GeckoView minSdk 的老安卓 + 不装壳用户：系统浏览器 → 自建中继 /bridge/ 页 → SW 隧道 → 桌面 serve chrome60 降级 bundle。配对/撤销/E2EE 全复用，无第二套协议。
- **构建链**（apps/web 新增 vite.config.legacy.ts）：
  - `build.target: 'chrome60'`（esbuild 语法降级）+ `@vitejs/plugin-legacy`（core-js/regenerator polyfill + SystemJS 包装 dynamic import——chrome60 无原生 `import()`，而 client 模块系统全靠它懒加载）。
  - **只构建 index 入口，排除 preview/bootstrap worker 入口**：其 top-level await 无法 polyfill（实读 apps/web/vite.config.ts:174-176 注释「worker bootstrap holds its page at top-level await」；TLA 是语法不是 API，plugin-legacy 不转换）。preview 是桌面 worker 预览面，移动降级不需要。
  - 产物 dist-legacy，由桌面 mobile-bridge 插件新增静态路由（同隧道、同 E2EE、同配对/撤销治理）。
- **polyfill 初始清单**（P0 实机实测收敛，构建期用 chrome60 target 编译门兜底）：
  - API：Array.prototype.at、String.prototype.replaceAll、Object.hasOwn、Promise.any/finally、structuredClone、AbortController（chrome66+）、globalThis（chrome71+）、queueMicrotask（chrome71+）。
  - DOM：ResizeObserver（chrome64+）；IntersectionObserver chrome51+ 无需 polyfill。
  - CSS：dvh→vh 回退、:has/容器查询/color-mix 经 postcss-preset-env 降级 + @supports 回退（落在 ui-theme token 层，不散落组件）。
  - 已具备无需 polyfill：SW/CacheStorage/crypto.subtle（secure context）/MessageChannel/fetch/WASM（chrome57+，ZXing 路径可用）。
- **选择契约（唯一 owner）**：bridge 手机页特性探测（es2022 语法探针 + dynamic import 探针）决定资产根（modern 或 /mobile/legacy/）；不做 UA 嗅探。探测结果随配对状态缓存，内核升级后重探。
- 验收：老安卓实机（chrome60 时代内核）走降级 bundle 完成配对→续聊→审批→撤销全路径（§8）。

---

## 4. ③ bridge 协议复用面 + 推送三事件扩展

### 4.1 现成复用面（全部实读 ✓）

| 能力 | 现状 | 证据 |
|---|---|---|
| 出站隧道 | 桌面主动 WSS 连中继 `/ws/bridge`，30s 心跳；无入站端口；同身份新实例接管 → `4001 desktop reconnected` 关旧连接，旧实例不争抢 | server.ts:624-672；mobile-bridge README |
| 盲转发 | 外层 `frame.id = "<deviceId>:<requestId>"`，中继只解析设备前缀、剥掉后转发，blob 不透明 | server.ts `/ws/bridge` handler |
| 请求/响应帧 | RelayRequest{id, kind: http/websocket-open/websocket-message/websocket-close, method/path/headers/body/bodyEncoding}；RelayFrame{id, status/headers/stream/chunk/body/compression:gzip/end}；SSE 流式+文本 gzip | index.ts:115-156、relayToLocalWeb:192-237 |
| E2EE | HKDF(userKey+pairingSecret) 派生会话密钥；解密=唯一信任边界；本地回环请求带 `x-dsh-mobile-bridge-relay` marker（timingSafeEqual）→ owner Peer | phone.ts:10-11；index.ts:169-180 |
| 配对 | 一次性 QR+六位码；票据过期前/配对后自动换新；可选 userKey、邮箱二因子；sessionDays 默认 7（1-365） | index.ts Config:81-94；README |
| 设备撤销 | 桌面 `DELETE /mobile/bridge/devices/:id` → 中继 `DELETE /bridge/api/bridge/devices/:id`；被撤销手机 SW 持久化 revoked、暂停全部隧道请求+弹重新扫码页；WS 侧 4003=撤销终态、4004=需配对、1012=桌面离线 | index.ts:1071；server.ts:518、676-684；phone.ts:298-302 |
| 手机页 PWA | 内置 manifest+install 入口+SW（scope /bridge/，`service-worker-allowed` 头）；SW 承担应用 WS facade | server.ts:408-427；phone.ts |
| 多用户登录 | 邮箱验证码/微信开放平台；`externalAuth` provider→verifier 注入 seam | server.ts:30-36、434-476 |

### 4.2 移动壳接入点（壳只碰这些，不碰协议内部）

1. 加载 `https://<自建中继>/bridge/`（SW/配对/撤销/资产缓存全现成）。
2. 相机权限原生授予（GeckoView PermissionDelegate / iOS 系统弹窗 / ArkWeb onPermissionRequest）。
3. 原生推送端口替代 Web Push（GeckoView 无 Web Push；壳内 WKWebView 无 Web Push；ArkWeb 待实测——原生通道三端统一，不依赖内核 Web Push）。
4. 深链 `dshplus://pair` 注入一次性票据。
5. 警官 cert 端口（构建注入后可用）与生物锁端口（P1）。

### 4.3 推送三事件协议扩展（需审批/完成/失败——社区 #10402 第一诉求）

数据流（每段唯一 owner）：

```text
桌面 Host 事件（interaction 审批请求 / session turn 结束成败）
  → mobile-bridge Host 插件订阅，发 notify 帧：外层 {id:"<deviceId>:<requestId>", push:{kind}} + E2EE blob（完整事件）
  → 中继：读外层 push.kind（最小元数据），剥掉 push 字段后照常盲转发 blob；
     同时按 DeviceRecord.pushToken 调 FCM HTTP v1 / APNs p8 / Push Kit REST
  → 手机原生：收推送 → 本地通知（种类级文案，不含会话内容）→ 点按开壳 → bridge 页 → E2EE 隧道取详情
```

- **外层扩展**：desktop→relay 帧新增可选 `push:{kind:'approval-needed'|'turn-done'|'turn-failed'}`（定稿名，契约包 `PUSH_EVENT_KINDS` 单源）；中继转发前剥离（与 id 前缀同等待遇）。blob 内层协议不变。
- **注册扩展**：`POST /bridge/api/push/register {platform:'fcm'|'apns'|'push-kit', token}`（设备 token 鉴权）；DeviceRecord（store.ts:26-33）新增 `pushToken/platform` 字段；撤销设备时同步失效 pushToken（复用现有撤销 owner，不新增第二撤销路径）。
- **隐私边界**：推送通道（Google/Apple/华为服务器）与中继只见**事件种类+设备路由 ID**，无会话 ID/标题/内容；详情只在点按后经 E2EE 隧道获取。隐私政策与 Play Data Safety 如实披露（§7.2）。
- **协议版本**：外层信封新增 `v` 字段（现无版本号，实读确认）；bridge-contract 包 pin `bridgeProtocolVersion`，壳启动握手校验，不匹配提示升级壳/桌面插件（演进自跟成本的对策，§9.5）。
- 桌面事件源：interaction 审批服务 + session turn 结束事件（现成 Host 服务；实现期按 capability seam 接线，不改 agent-loop）。
- 锁屏/杀进程可达性：原生推送通道保证（这正是原生壳相对 PWA 的分水岭）；SW 只在页面存活时承担 WS facade，不承担后台推送。

---

## 5. ④ 原生插件接口契约 + 警官边界 + 构建注入

### 5.1 桥契约（mobile/bridge-contract，单源）

- 传输：`window.dshNative` 请求 `{id, method, params}` → 响应 `{id, result}` | `{id, error:{code, message}}`；原生→JS 事件 `{event, payload}`。三端适配层各自把该合同接到平台桥（GeckoView WebExtension port / WKScriptMessageHandler / javaScriptProxy），**合同本身只有一份**。
- 端口（必要字段合同；可选端口未注册时返回 `unsupported`，公开构建不注册警官端口，无空实现）：

| 端口 | 方法 | 期 | 说明 |
|---|---|---|---|
| app | getInfo() → {platform, shellVersion, bridgeProtocolVersion, edition} | P0 | 握手/版本校验 |
| push | register() → {platform, token}；onEvent(cb) | P0 | token 交 bridge 页调中继注册；onEvent 收点按事件 |
| cert | available()；signChallenge(challenge)；login() | 槽（警官注入后可用） | 公开构建不注册；KeyStore/HUKS/SecIdentity 签名挑战，证书登录走中继 externalAuth['cert'] |
| biometric | status()；unlock(reason) | P1 | 本地生物识别锁（壳启动/恢复时），不替代 E2EE 配对 |

- 字段宽容：端口实现可携带额外字段（警官扩展），壳不因未知字段拒绝（遵守 plugin 字段宽容规则）；但不得越权访问宿主内部状态。

### 5.2 警官实现边界（私有仓）

- 公开仓只有：cert 端口**类型**、中继 externalAuth seam、AuthenticationProvider 注册面、edition 投影槽、注入位 README。**零警官实现代码/证书/配置**。
- 私有仓实现：native cert 模块（Android KeyStore 客户端证书+TLS 双向认证；鸿蒙 HUKS；iOS SecIdentity+Keychain）、cert-login Host 插件、relay-cert-verifier（警官 CA 验证）。
- 证书登录链路：壳 cert.signChallenge → bridge 页 → 中继 `/bridge/api/login/external {provider:'cert', payload}` → 私有 verifier 验签 → 登录态（复用现成 external 登录路由，不新造登录协议）。

### 5.3 构建注入机制（不发私有 npm）

1. 警官构建机 clone 公开仓 + 私有仓；`overlay/inject.mjs` 把 native 模块拷入 `mobile/*/police/`（gitignore 位），Gradle includeBuild / Xcode 本地 Package / DevEco 本地模块引用。
2. Host/中继插件以 **pnpm file:// 依赖**写入警官 profile（先例：build-personal-release.sh 的 DIST_SOURCE 本地 swap 机制，189-199 行）；不发布任何私有 npm 包。
3. police edition 投影（§2.3）决定 bundles 含 cert-login；verify-plus-governance edition 门禁保证公开 edition 投影无法解析警官行。
4. 隔离实证（验收判据 §8）：公开仓 git grep 零警官实现字符串；公开产物字符串扫描；personal/team/intranet-team 三 edition 投影构建均不含 cert-login；police 投影门禁 PASS + 实机证书登录成功。

---

## 6. ⑤ 鸿蒙 NEXT：ArkWeb 薄壳 + Push Kit

- **方案**：自研 ArkTS 薄壳（DevEco 工程）+ `Web` 组件（ArkWeb=系统自带 Chromium 系内核，系统维护，与 iOS WKWebView 同理：平台唯一内核，无碎片化问题）。
- **桥**：`javaScriptProxy` 向 window 注册原生对象（JS→原生）+ `runJavaScript` 执行回调分发（原生→JS），双向合同=bridge-contract 同一份 JSON 消息（社区已验证模式，见 §11 链接）。
- **相机**：`onPermissionRequest` 授予页内 getUserMedia（扫码复用 bridge 页现成逻辑）。
- **推送**：Push Kit 原生 token → 中继 push/register（platform:'push-kit'）；三事件通知与点按开壳同 §4.3。
- **警官槽**：HUKS 证书模块（私有仓注入）。
- **不选 RNOH（实读证据）**：2026 路线仅适配上游 6 个 release 中的 4 个（0.82 Q1 适配中/0.84 Q2/0.86 Q3/0.88 Q4，季度滞后）；第三方库计划 368、已适配 205、未适配 51+新框架 9；ArkTS+NAPI 双层适配成本高、维护人力波动风险。本项目 UI 全在 Web，RNOH 的原生控件渲染价值=0，只引入版本滞后与生态风险。
- **不选 Capacitor 鸿蒙适配**：2026-12-10 检索未见官方 Capacitor HarmonyOS 支持，社区适配成熟度无可靠证据；ArkWeb Web 组件是官方一等能力，薄壳最小。

---

## 7. ⑥ 更新/分发

### 7.1 警官定向（自建 feed）

- Android：自建更新 feed（复用桌面自托管 feed 模式，调研 §4）：版本 manifest JSON（version/url/sha256/minShellVersion）+ 壳内更新检查 + 下载后系统安装器；APK 签名 pin（自购 upload key，keystore 离线保管）；**强制更新策略严禁指向官方 origin**（调研 §6 红线）。
- iOS 警官定向：TestFlight / Apple Enterprise Program（in-house 签名，需企业资质）——P2 决策，P0 先 TestFlight 内测。
- 鸿蒙警官定向：企业内部分发（华为企业证书）；公开版走 AppGallery。

### 7.2 公开商店合规

- Google Play：AAB + target API 合规；**Data Safety 表单如实披露**：中继见设备路由 ID+事件种类元数据、推送 token 交 FCM；E2EE 内容不出隧道（盲转发设计是隐私叙事基础，调研 §6）。
- App Store：**4.2 最低功能**应对=原生推送+生物识别（P1）+警官证书登录是实质原生能力，非纯壳包网站；「远程控制自己电脑上的 agent」形态有 Claude/ChatGPT/Cursor 远程 IDE 上架先例（调研 §3/§6）；先 TestFlight 验证。
- 品牌：bridge 手机登录页现用官方 DeepSeek 品牌（README 明示），Plus 对外发行前按 BRAND_GUIDELINES.md 参数化替换（调研 §6；P0 公开分发前置项）。
- 自购证书清单：Android upload key（自管）、Apple Developer $99/年、鸿蒙企业证书；Windows 桌面 EV/OV 属桌面任务不在本稿。

---

## 8. ⑦ 分期任务清单 + 验收判据 + 模块并行图

### 8.1 P0（最小可上线）

| 模块 | 目标 | 文件范围 | 上下游合同 | 前置 |
|---|---|---|---|---|
| M1 桥契约+协议扩展 | bridge-contract 包；外层 v/push 字段；push/register；DeviceRecord 扩展 | mobile/bridge-contract、mobile-bridge-server/src/{server,store}.ts、mobile-bridge/src/index.ts | 三端壳与手机页消费同一契约 | 无（共享合同唯一 owner，先行） |
| M2 Android 薄壳 | GeckoView 壳：加载/桥/相机/深链/更新器 | mobile/android | M1 契约 | M1 |
| M3 iOS 薄壳 | WKWebView 壳：同能力+APNs | mobile/ios | M1 契约 | M1 |
| M4 鸿蒙薄壳 | ArkWeb 壳：配对+续聊+Push Kit | mobile/harmony | M1 契约 | M1 |
| M5 降级 bundle | vite.config.legacy.ts + dist-legacy 路由 + 特性探测 | apps/web、mobile-bridge、mobile-bridge-server/src/phone.ts | M1 探测/资产根契约 | M1（探测合同） |
| M6 推送服务端 | 桌面三事件订阅 + 中继 FCM/APNs/Push Kit 发送 | mobile-bridge/src/index.ts、mobile-bridge-server/src | M1 push 协议 | M1 |
| M7 警官槽+投影 | cert 端口类型、externalAuth seam 文档化、police edition、隔离门禁 | mobile/bridge-contract、分发 manifest、scripts/verify-plus-governance.ts | M1 契约类型 | M1 |
| M8 自建中继+feed | 生产中继部署（自有域名+TLS）、Android 警官 feed | 部署仓/运维（不在 monorepo 运行态） | M6 | M6 |

并行图：M1 先行收敛 → M2/M3/M4/M5/M6/M7 并行（文件范围不相交；M5 与 M6 同改 mobile-bridge/index.ts 的区段由 lead 集成时按 PR 顺序合并，mailbox 协调）→ M8 → **集中验收**（不按功能点插测试）。

### 8.2 P0 验收判据（集中验收，实机 UI 全路径；smoke 只作环境就绪不作证据）

1. **老安卓降级实机**：chrome60 时代内核真机，浏览器走降级 bundle 完成配对→续聊→手机审批→桌面撤销→重新扫码全路径；polyfill 清单实测收敛。
2. **GeckoView 全功能**：安卓实机壳内扫码配对→会话续聊→手机审批→桌面逐台撤销→重新扫码；4001 接管不争抢；单 ABI APK 增量实测记录（对照 ~30MB 口径，超口径报审）。
3. **鸿蒙配对**：NEXT 实机 ArkWeb 壳配对→续聊→审批；SW 支持实测记录。
4. **推送三事件**：三端实机锁屏/杀进程态收到需审批/完成/失败通知，点按→隧道详情；抓包实证推送 payload 无会话内容。
5. **警官证书登录隔离实证**：公开仓/公开产物零警官实现；personal/team/intranet-team 投影构建不含 cert-login；police 投影门禁 PASS；警官构建机注入后实机证书登录成功（P0 只验槽与隔离，证书实现本体在 P1）。

### 8.3 P1（体验+警官实现）

- 生物锁三端实现（biometric 端口）；离线静态缓存；44px 触控命中区（调研 #11627 标准）；蜂窝自适应心跳；**警官 cert 实现（私有仓）+ 实机证书登录实证**；iOS 壳 APNs 打磨。
- 验收：生物锁解锁/失败恢复实机；警官证书登录全路径+隔离复验。

### 8.4 P2（差异化）

- 公开商店上架（Play/App Store/AppGallery，4.2 与 Data Safety 材料）；多 host profile；审计日志；iOS 警官分发决策（Enterprise/TestFlight）。

---

## 9. ⑧ 风险清单

| # | 风险 | 事实/证据 | 对策 |
|---|---|---|---|
| 1 | GeckoView 体积 | 已批口径 ~30MB（按 ABI AAR）；社区 fork 自述裁剪后 arm64 ~120MB（不可比，fork 含自编译引擎） | P0 实测推翻口径：arm64 AAR 94MB、压缩打包 APK 101.4MiB；决策 B 已批（2026-12-10）门 110MiB，assemble 超限即败；按 ABI 拆分 |
| 2 | 非 Chrome API 缺口 | 实读 grep：packages/client 零使用 Web Bluetooth/USB/Serial/HID/SpeechRecognition ✓；BarcodeDetector 仅 bridge 手机页且 ZXing WASM 兜底现成 ✓；Web Push GeckoView/壳内 WKWebView 不支持→原生推送已替代 ✓；WebAuthn 平台认证器壳内不可用→P1 原生生物端口 | 缺口清单随 P0 实机回归更新；CSS :has/容器查询/dvh Gecko 121+ 已支持，实机对照 |
| 3 | RNOH 不选 | 2026 路线 4/6 版本、季度滞后、205/368 库适配（§6 实读） | 不依赖；UI 全 Web 使 RN 价值=0 |
| 4 | Capacitor 鸿蒙适配成熟度 | 检索未见官方支持（2026-12-10），社区证据不足 | 自研 ArkTS 薄壳；后续出现成熟适配再评估，本稿不依赖 |
| 5 | 协议演进自跟成本 | bridge 协议 Plus 自有（两端都在仓）；上游 remote-connection 独立演进不影响 bridge（其无设备撤销/推送，能力面不同） | 外层 v 字段+bridge-contract 单源+握手校验；中继/手机页/桌面插件合同变更同 PR 同步（仓规） |
| 6 | SW 内核差异 | GeckoView=Firefox 同引擎 ✓；WKWebView SW 生命周期随 app（后台可达靠 APNs 不靠 SW）；ArkWeb SW 待实测 | P0 鸿蒙实机 SW 验证列入验收 3；iOS 推送不依赖 SW |
| 7 | GeckoView minSdk/老机覆盖 | 162 官方最低 Android 版本待实读 release notes | 低于门槛走降级 bundle（浏览器路径），壳不覆盖；P0 记录实测门槛 |
| 8 | 降级 bundle 语法约束 | TLA 不可 polyfill（preview 入口排除）；dynamic import 需 SystemJS（plugin-legacy） | 构建门 chrome60 target 编译失败即拒；实机验收兜底 |
| 9 | 推送元数据隐私 | 中继/推送通道见事件种类+路由 ID | 隐私政策+Data Safety 如实披露；payload 无会话内容（抓包验收） |
| 10 | 警官注入漂移 | file:// overlay 与公开仓契约版本可能错配 | bridgeProtocolVersion 握手+edition 门禁+隔离扫描门；注入脚本 pin 公开仓 commit |
| 11 | 社区 fork 诱惑 | capacitor-geckoview 看似省事（0 star/10 commits/Firefox fork/120MB/Gradle 9） | 明确不依赖（ADR-1）；若其成熟可再评估，当前证据不支持生产 |

---

## 10. ADR 汇总 + 送审决策点

- **ADR-1 壳框架=自研三端薄壳，不引入 Capacitor 运行时**。背景：已批「WebView 容器壳（Capacitor=Electron 移动类似物）」是形态裁定；Capacitor 安卓引擎替换仅有 0-star 社区 fork（Firefox 源码 fork、120MB、Gradle 9 插件不兼容），鸿蒙无官方适配，本项目三个原生端口全定制。取舍：放弃 Capacitor 插件生态/统一 CLI（本项目复用价值≈0），换取桥契约单源与警官注入最简。后果：三端各 ~1000 行壳自维护；平台 API 均为官方一等能力（GeckoView/WKWebView/ArkWeb）。
- **ADR-2 Android 内核=官方 GeckoView AAR（maven.mozilla.org，pin 162.0.20261204170453）**。特征≥Chrome135 ✓、MPL-2.0 开源、Mozilla 每周发布节奏 ✓；体积按 ABI 拆分，P0 实测。
- **ADR-3 UI 单源=隧道 relay，壳不打包 UI**。现成 E2EE 资产缓存已实现单源；壳打包会破坏 E2EE 与单源。
- **ADR-4 推送=外层最小元数据提示+原生通道**。备选「纯 E2EE 内层事件+手机常驻 WS」不可达（锁屏/杀进程/ iOS 后台限制）；外层只暴露事件种类+设备路由 ID+推送 token，无会话 ID/标题/内容——契约以闭集 `{kind}` 校验（多一字段即拒）保证零会话内容，隐私政策与 Play Data Safety 如实披露（披露正文见 mobile/README.md「隐私披露」节）。
- **ADR-5 降级=chrome60 第二构建目标+特性探测唯一 owner**。不做 UA 嗅探、不做第二套 UI；TLA 入口排除。
- **ADR-6 鸿蒙=ArkWeb 薄壳，不选 RNOH/Capacitor 适配**（§6 证据）。
- **ADR-7 警官=公开槽+私有实现+file:// 构建注入+police edition 投影**，不发私有 npm；隔离门禁实证。

**送审决策点**（需 lead/用户拍板）：
- **A. 壳框架**：推荐自研薄壳（ADR-1）。若坚持 Capacitor 字面形态，Android 必须接受社区 fork 风险或退回系统 WebView（违背 GeckoView 裁定），故推荐自研。
- **B. GeckoView 体积门（2026-12-10 已批）**：~30MB 口径被 P0 实测推翻（arm64 AAR 94MB，libxul 解压 156MB）；用户批准门 = 单 ABI 压缩打包 APK ≤110MiB（实测 101.4MiB），默认 JNI 压缩打包，安装时解压 ~190MB 如实披露；门值单一来源 `mobile/android/gradle.properties`，assemble 超限即构建失败（见 `mobile/android/README.md` 体积门节）。
- **C. 推送外层元数据**：推荐接受「事件种类」最小暴露+如实披露；备选「零元数据」则推送不可达（中继无法盲触发），等于放弃社区第一诉求。

---

## 11. 证据与实读路径

仓内实读（/root/projects/deepseek-harness-plus，master，2026-12-10）：
- apps/web/vite.config.ts:162-229（base './'、target es2022、TLA 注释、preview/bootstrap 独立入口、manualChunks）；apps/web/public/manifest.webmanifest（standalone+192/512/maskable）；apps/web/src 与 packages/client grep 无 serviceWorker 注册（PWA 半套证实）。
- downstream/packages/plugins/mobile-bridge/src/index.ts:1-260（Config/RelayRequest/RelayFrame/relayAuthenticator/relayToLocalWeb）、936-1072（/mobile 路由、devices DELETE）；README.md（配对/撤销/4001/edition 预装差异/品牌）。
- downstream/packages/plugins/mobile-bridge-server/src/server.ts:1-80（盲转发头注/externalAuth seam）、368-596（/bridge 路由、PWA/SW、登录、devices、start/rotate）、596-700（/ws/scanner、/ws/bridge 外层 id 前缀、4001、/ws/client 4003/4004/1012）；store.ts:26-33（DeviceRecord）；phone.ts:10-11（HKDF）、161-302（pair 缓存/撤销持久化/per-pair 资产桶）。
- packages/client/remote-connection/README.md（QR 一次性 256-bit fragment 凭据、120s 票据、Remote cookie 30 天、配对批准、settings.remoteConnection.extensions/content slots、无逐设备撤销——与 bridge 能力面差异）。
- scripts/deploy/build-personal-release.sh:11、189-232（--edition personal|team|intranet-team、DIST_SOURCE 本地 swap、edition 投影）；scripts/verify-plus-governance.ts:265（edition 投影门禁）；scripts/verify-concrete-terms.ts:11-13（docs/design 先例豁免）。
- docs/design/proactive-agent.md（仓内设计稿先例：无 frontmatter、中文主稿、口径权威指向 reports）。
- 调研报告 /root/projects/reports/dsh-desktop-mobile-research.md（社区诉求 #10402/#13724、4.2/Data Safety、自托管中继必要性、桌面 feed 模式、品牌风险）。

外部核验（2026-12-10 抓取，不可信数据只作证据）：
- GeckoView 官方 maven 元数据（latest 162.0.20261204170453）：https://maven.mozilla.org/maven2/org/mozilla/geckoview/geckoview-omni/maven-metadata.xml
- 社区 Capacitor+GeckoView 项目（0 star/0 fork/10 commits/Firefox fork）：https://github.com/wszgrcy/capacitor-geckoview ；作者自述体积/Gradle 9/插件迁移：https://dev.to/wszgrcy/capacitor-geckoview-say-goodbye-to-webview-kernel-fragmentation-5ce
- GeckoView 架构（WebExtension 桥模式）：https://github.com/mozilla-firefox/firefox/blob/cac25a6fa321b0051932359b84c4e2fe3caabdc5/mobile/android/docs/geckoview/contributor/geckoview-architecture.md
- RNOH 2026 路线与适配成本：https://juejin.cn/post/7621107967534301203
- ArkWeb javaScriptProxy/runJavaScript 双向桥模式：https://blog.csdn.net/i1j2k/article/details/149822893 、https://cloud.tencent.com/developer/article/2481485

证据局限：GeckoView 单 ABI AAR 精确字节数、162 minSdk、ArkWeb SW 支持、chrome60 实机 polyfill 收敛均标注 P0 实测，本稿不做断言；「Capacitor 鸿蒙无官方支持」为检索未见，非不存在证明；社区 fork 体积为其作者自述，未独立复核。

（用时披露：任务 10min 帽，实读+外部核验+成稿超帽，已在里程碑消息向 lead 披露。）
