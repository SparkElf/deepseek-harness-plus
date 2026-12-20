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

- 中继 URL：优先级为运行期 intent extra relayUrl > App 内「桥接服务设置」保存的地址 > 构建期 -Pdsh.relayUrl=<url>（默认 https://www.tokensfree.eu.cc/bridge/ ，与 mobile-bridge 插件默认一致）。App 右上角的半透明齿轮按钮在页面加载失败时也能打开设置对话框：仅接受 http(s) 地址（建议 HTTPS），路径为空或 /bridge，保存时规范化为 `<scheme>://<host>[:<port>]/bridge/`；地址持久化在 SharedPreferences `dsh_shell` / `relay_base_url`，保存后重建 GeckoSession 并加载新地址；「恢复默认」清除该键并加载构建期默认地址。
- 直连 URL：构建期 -Pdsh.directUrl=<url>（开发/冒烟直载 DSH web）；运行期 intent extra directUrl。
- edition：-Pdsh.edition=public 或 police（警官 overlay 注入位）。
- ABI：-Pdsh.abi=arm64-v8a（默认）或 x86_64（模拟器）等。

降级 bundle 资产根选择不在壳内：特性探测唯一 owner 是 bridge 手机页（M1 契约 selectAssetRoot），壳只加载 /bridge/，不传额外参数。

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

更新器/自建 feed（设计 §7.1，M2 后续）、FCM provider（M6）、警官 cert 实现（私有仓 P1）、生物锁（P1）。
