# DSH Plus Android 薄壳（M2）

[English](README.md) | 中文

自研 Kotlin 薄壳 + 官方 GeckoView AAR（设计稿 [mobile-p0-webview.md](../../docs/design/mobile-p0-webview.md) ADR-1/ADR-2，不引入 Capacitor 运行时）。壳是薄容器：内核、原生端口、相机权限、深链；UI 单源在宿主——壳加载中继 /bridge/ 手机页，配对后 SW 经 E2EE 隧道取桌面 apps/web 资产，壳不打包任何 UI 资产。

## 构建

工具链（本机已核证版本）：JDK 17、Gradle 9.6.0（wrapper）、AGP 9.5.3（内置 Kotlin；KGP pin 2.4.21——GeckoView 162 携带 kotlin-stdlib 2.4.21，AGP 默认 KGP 2.2.10 读不了其 2.4.0 元数据，按 AGP 官方 buildscript classpath 机制对齐）、SDK platform android-37.2 + build-tools 37.0.0（GeckoView 162 aar-metadata 要求 minCompileSdk=37 / minCompileMinorSdk=2）。

```sh
# local.properties 写 sdk.dir（gitignore），或导出 ANDROID_HOME
./gradlew :app:assembleDebug                      # 默认 arm64-v8a 单 ABI
./gradlew :app:assembleDebug -Pdsh.abi=x86_64     # 模拟器冒烟
./gradlew :app:assembleDebug -Pdsh.legacyPackaging=false # AGP 默认未压缩 mmap 打包（体积对照；默认已 JNI 压缩）
```

GeckoView 依赖 pin org.mozilla.geckoview:geckoview-omni-<abi>:162.0.20261204170453（maven.mozilla.org，升级走 PR）。依赖源显式用 https://dl.google.com/dl/android/maven2（google() 实体）与 mavenCentral。minSdk=26（Android 8.0）：GeckoView 162 AAR manifest 合并器实测门槛（设计风险 7 的 P0 实测答案）；低于门槛的老机不装壳，走降级 bundle 浏览器路径（设计 §3.3）。

## APK 体积门（决策 B，2026-12-10 已批）

门 = arm64 单 ABI 压缩打包 APK ≤110MiB，门值单一来源 `gradle.properties` `dsh.apkSizeGateMiB=110`。每个 variant 的 `assembleDebug`/`assembleRelease` 完成后自动跑 `check<Variant>ApkSizeGate` 任务，调零依赖门脚本 `apk-size-gate.mjs` 断言产物体积；超限构建立即失败并打印实测/门值/决策依据。`-Pdsh.apkSizeGateMiB=<n>` 覆盖仅供实验/负例；抬门值须用户批准并走 PR。

决策依据：设计原 ~30MB 口径被 P0 实测推翻——arm64-v8a GeckoView AAR 实测 94MB，libxul.so 解压 156MB、APK 压缩内 ~71MB，另有 omni.ja，引擎主导体积。用户批准（2026-12-10）：默认 JNI 压缩打包（`useLegacyPackaging=true`），arm64 debug 实测 101.4MiB；压缩打包用安装时解压换下载体积，安装解压 ~190MB，分发说明须如实披露安装占用。`-Pdsh.legacyPackaging=false` 回 AGP 默认未压缩 mmap 打包（对照位）。

focused 测试：`node --test mobile/android/apk-size-gate.test.mjs`（门值/边界/CLI 行为/构建接线/本披露）。

## 配置位

- 中继 URL：优先级为运行期 intent extra relayUrl > App 内「桥接服务设置」保存的地址 > 构建期 -Pdsh.relayUrl=<url>（默认 https://www.tokensfree.eu.cc/bridge/ ，与 mobile-bridge 插件默认一致）。App 右上角的半透明齿轮按钮在页面加载失败时也能打开设置对话框：仅接受 http(s) 地址，路径为空、/bridge 或安全路径前缀（如 http://20.x.x.x/YJZS_TEST/bridge/，未写 /bridge/ 自动补齐），保存时规范化为 `<scheme>://<host>[:<port>][/<prefix>]/bridge/`；地址持久化在 SharedPreferences `dsh_shell` / `relay_base_url`，保存后重建 GeckoSession 并加载新地址；「恢复默认」清除该键并加载构建期默认地址。纯 HTTP 中继（如内网移动警务网 http://20.x.x.x/<prefix>）由壳写入 Gecko 首选项 `dom.securecontext.allowlist`（当前中继主机视为安全上下文，crypto.subtle / Service Worker / CacheStorage 可用）与 `dom.serviceWorkers.testing.enabled=true` 兜底。
- 直连 URL：构建期 -Pdsh.directUrl=<url>（开发/冒烟直载 DSH web）；运行期 intent extra directUrl。
- edition：-Pdsh.edition=public 或 police（警官 overlay 注入位）。
- ABI：-Pdsh.abi=arm64-v8a（默认）或 x86_64（模拟器）等。

降级 bundle 资产根选择不在壳内：特性探测唯一 owner 是 bridge 手机页（M1 契约 selectAssetRoot），壳只加载 /bridge/，不传额外参数。

## 自动升级

壳内原生检查更新（不依赖页内 JS）：版本源恒为当前生效中继的基址（含路径前缀），即 `<base>/bridge/app/latest.json`，APK 位于 `<base>/bridge/app/<file>.apk`。中继只从更新目录静态提供文件（`MOBILE_BRIDGE_APP_DIR`，默认 bundled bridge-server.mjs 同级的 `./app`）：`latest.json` 为 `application/json` 且 `Cache-Control: no-store`，APK 为 `application/vnd.android.package-archive`；目录或文件缺失返回 JSON 404，仅接受 GET/HEAD，拒绝路径穿越及 `latest.json` / `*.apk` 以外的文件名。

`latest.json` 字段：`versionCode`（整数）、`versionName`、`apk`（`/bridge/app/` 下的相对文件名或绝对 http(s) URL）、`size`（字节）、`sha256`（64 位十六进制），可选 `minVersionCode`、`notes`、`publishedAt`。

流程：

- 冷启动约 2 秒后自动检查，每 24 小时最多一次（SharedPreferences 时间戳；网络/解析失败静默）。设置齿轮对话框内还有「检查更新」按钮，可手动检查并明确反馈结果。
- 清单 `versionCode` 大于 `BuildConfig.VERSION_CODE` 时弹窗显示版本名、大小（MB）与 `notes`，按钮为「立即更新」/「稍后」；点「稍后」会记住该版本 24 小时内自动检查不再弹出。若已安装的 `versionCode` 低于清单 `minVersionCode` 则为强制更新：只提供「立即更新」，返回键与点外部都不能关闭。
- 「立即更新」带进度对话框下载到 `filesDir/update/<versionCode>.apk`，下载完成后校验字节数与 SHA-256；不符则删除文件并弹出错误对话框（可重试）。
- 安装经 `FileProvider`（`com.deepseek.dshplus.shell.fileprovider`，仅暴露 `filesDir/update/`）发 `ACTION_VIEW` + `application/vnd.android.package-archive`。若 `canRequestPackageInstalls()` 为 false，则跳到本应用的 `Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES`，返回后（`onResume` + ActivityResult）继续安装。vivo 等机型系统还会弹「超级守护」授权页，用户点「继续安装 / 授权」即可——这是系统流程，不属于壳。

## 发布 APK 更新源

每个中继各自托管 app 目录（内网中继与外网中继相互独立；App 永远查询其配置中继的 origin，因此每个中继的 `app/` 目录需分别上传）。

1. 修改 `mobile/android/app/build.gradle.kts` 的 `versionCode` / `versionName` 并构建签名 APK：`./gradlew :app:assembleDebug`（arm64-v8a；存在固定签名 keystore `/root/.dsh/keys/dshplus-release.jks` 或 `DSHPLUS_KEYSTORE` 时自动使用，否则回退 Android 默认 debug 签名；keystore 密码可用 `DSHPLUS_KEYSTORE_PASSWORD` / `DSHPLUS_KEY_PASSWORD` 传入，默认同 Android debug key 密码）。
2. 用 `apksigner verify --print-certs` 核对签名（证书 SHA-256 必须保持 `3681dd38…f1dc48`，已装版本才能原地升级）。
3. 运行 `node scripts/release/mobile-apk-manifest.mjs --apk <apk> --out <app-dir> --apk-name <file.apk> --version-code <n> --version-name <x.y.z> [--min-version-code <n>] [--notes <text>] [--published-at <iso>]`：复制 APK、计算大小/SHA-256 并写出 `latest.json`。
4. 上传目录内容到中继：部署在 `/opt/dsh-mobile-bridge/` 的中继执行 `scp <app-dir>/* tokensfree:/opt/dsh-mobile-bridge/app/`（默认 app 目录就在 `bridge-server.mjs` 同级），随后用 `curl https://<relay>/bridge/app/latest.json` 验证。

## 桥

GeckoView 官方 WebExtension 模式：assets/bridge-ext/ 内置扩展，setMessageDelegate(delegate, "dsh_native") 与 browser.runtime.connectNative("dsh_native") 对接（原生应用名须匹配 ^\w+(\.\w+)*$，连字符非法——首轮冒烟实测纠正）。适配层为三段链：background.js（扩展 background 页，持 connectNative port——Gecko 实测 nativeMessaging 仅允许 privileged 扩展上下文，content script 直连报 Native messaging not allowed）↔ content.js（隔离世界，runtime.sendMessage/tabs.sendMessage 中继）↔ page.js（world:"MAIN"，定义 window.dshNative，window.postMessage 中继；隔离世界 window 属性对页面不可见）。安装前握手 app.getInfo(id=0)：原生校验顶层 + 配置 origin，页面校验 bridgeProtocolVersion===1，不匹配不安装。

端口（契约单源 mobile/bridge-contract，M1 所有）：

- app.getInfo → {platform:"android", shellVersion, bridgeProtocolVersion:1, edition}（已实现）。
- push.register → PushProvider 注入槽；公开骨架无 provider，返回 unsupported（FCM 接线随 M6）。
- cert.* → 警官槽，公开构建不注册，返回 unsupported（见 [police/README.md](police/README.zh.md)）。
- biometric.* → P1 槽，公开构建不注册，返回 unsupported。

wire 错误码闭集：unsupported / invalid-params / denied / internal。push.event payload 闭集 {kind}，kind ∈ approval-needed / turn-done / turn-failed，分发器只构造 kind 单字段。

## 配对与权限

- 页内扫码：bridge 手机页现成 QR 逻辑（GeckoView 无 BarcodeDetector → ZXing-C++ WASM 兜底）；壳经 PermissionDelegate 授予 CAMERA 运行时权限 + 后置摄像头视频源。
- 深链：dshplus://pair?ticket=<桌面 QR fragment payload> → 加载 <relay>/bridge/#<ticket>（复用 mobile-bridge pairingUrl 协议，不新造凭据）；完整 URL 形态票据仅允许配置内 origin。
- 文件选择：PromptDelegate.onFilePrompt → 系统 ACTION_OPEN_DOCUMENT（单/多选/目录）。

## 冒烟

smoke/ 是本地冒烟夹具（不进 APK）：node smoke/serve.mjs 起测试页 + 结果收集，模拟器安装 debug APK 后以 relayUrl extra 指向 http://10.0.2.2:8899/ ，页面走 window.dshNative 全端口往返并把结果 POST 回服务端断言。运行记录见 PR 描述。

## 未含（后续模块）

FCM provider（M6）、警官 cert 实现（私有仓 P1）、生物锁（P1）。
