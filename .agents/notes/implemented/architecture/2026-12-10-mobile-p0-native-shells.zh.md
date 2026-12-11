# Agent Note: 移动 P0 原生壳消费单一桥契约

Status: implemented

[English](2026-12-10-mobile-p0-native-shells.md) | 中文

## Problem

移动 P0 设计稿（`docs/design/mobile-p0-webview.md`，中文主稿无双语配对）坚持 apps/web 为唯一 UI 源、经 mobile-bridge E2EE 中继呈现，但 PWA 无法在锁屏/杀进程态送达原生推送，无法在碎片化的安卓 WebView 上保证现代内核，也无法承载警官证书端口。因此需要三个原生容器，且不 fork UI、不造第二套桥协议、公开仓零警官实现。

## Decision

`mobile/android`、`mobile/ios`、`mobile/harmony` 是自研薄壳，消费 `mobile/bridge-contract`（M1）所有的单一 wire 契约。每端在一个平台文件（`BridgeContract.kt`、`BridgeContract.swift`、`BridgeContract.ets`）镜像定稿常量：`bridgeProtocolVersion = 1` 精确相等握手、点号式方法（`app.getInfo`、`push.register`、`cert.available`、`cert.signChallenge`、`cert.login`、`biometric.status`、`biometric.unlock`）、wire 错误码闭集 `unsupported | invalid-params | denied | internal`、推送种类 `approval-needed | turn-done | turn-failed`。`mobile/contract-consistency.test.mjs`（零依赖 `node --test`）断言三端镜像与三端页面适配层同面，并在契约包落地后升级为全包比对。

Android 为 Kotlin + 官方分 ABI GeckoView AAR，pin `162.0.20261204170453`，AGP 9.5.3 / Gradle 9.6.0 / JDK 17，platform android-37.2（AAR 元数据要求 `minCompileSdk=37`、`minCompileMinorSdk=2`）。KGP 经根 buildscript classpath pin 2.4.21——GeckoView 162 携带 kotlin-stdlib 2.4.21，AGP 默认 KGP 2.2.10 读不了其元数据。manifest 合并器实测 GeckoView 门槛 minSdk 26；更老设备留在浏览器降级 bundle 路径。桥为官方内置 WebExtension 模式（`setMessageDelegate` ↔ `connectNative`），适配层三段链针对实测的两条 Gecko 限制：native messaging 仅允许 privileged 扩展上下文，content script 的 window 属性对页面不可见。`background.js`（扩展 background 页）持 native port，`content.js`（隔离世界）经 runtime messaging 中继，`page.js`（`world: "MAIN"`）经 `window.postMessage` 中继定义 `window.dshNative`。iOS 用 WKWebView + `WKScriptMessageHandler` 通道 + `WKUserScript` 页面世界适配层；鸿蒙用 ArkWeb `Web` 组件 + `javaScriptProxy`（`dshNativePort.postMessage`）+ `runJavaScript` 回分发 + `javaScriptOnDocumentStart` 适配层。三端适配层都只在 `id: 0` 的 `app.getInfo` 握手通过原生 origin 校验与精确版本校验后才安装 `window.dshNative`；`protocol-mismatch` 是壳本地判定，永不上 wire。

端口是声明的扩展点而非空实现：`app.getInfo` 各端已实现；`push.register` 路由到 `PushProvider` 注入槽（FCM/APNs/Push Kit 接线随 M6），未注入 provider 时返回 `unsupported`；`cert`/`biometric` 端口公开构建不注册，返回 `unsupported`。警官 overlay 注入 gitignore 的 `police/`（iOS `Police/`）槽位，由各 README 说明。分发器把 `push.event` payload 构造为闭集单字段 `{kind}` 对象，闭集外种类拒发。壳配置为中继 base URL + 可选直连 URL，构建期可设、运行期可覆盖（Android intent extra、iOS 启动参数经 `NSArgumentDomain`、鸿蒙 `want.parameters`）；壳只加载 `<relay>/bridge/`，不参与降级资产根选择（唯一 owner 是 bridge 手机页）。深链 `dshplus://pair?ticket=…` 复用桌面 QR fragment payload 协议（mobile-bridge 的 `pairingUrl`），完整 URL 形态票据仅允许配置内 origin。

## Alternatives considered

Capacitor 被设计稿 ADR-1 否决：安卓引擎替换仅有 0-star 社区 fork（自带 Firefox 源码 fork），鸿蒙无官方 Capacitor 支持，三个原生端口全定制，插件生态价值为零且会引入第二套桥实现。壳打包 UI 资产会破坏 E2EE 单源。单 GeckoView content script 无法暴露页面可见的 `window.dshNative`：世界隔离隐藏其 window 属性，且 Gecko 仅允许 privileged 扩展上下文用 native messaging，故 background/content/page 三段中继是可行形态（与 Mozilla 自家 webchannel 的事件中继同模式）。安卓系统 WebView 会保留设计正要消除的内核碎片化。

## Consequences

每端自维护约千行壳代码对齐一份契约；漂移由一致性测试捕获，M1 合入后升级为全包比对。GeckoView 引擎主导 APK 体积：arm64-v8a AAR 实测 94MB，libxul.so 解压 156MB / 压缩 66MB，远超设计 ~30MB 预期；决策 B（体积门）已于 2026-12-10 拍板：单 ABI 压缩打包 APK ≤110MiB（arm64 debug 实测 101.4MiB），默认 JNI 压缩打包，见 [mobile-android-apk-size-gate](../process/2026-12-10-mobile-android-apk-size-gate.zh.md)。iOS 与鸿蒙无法在 Linux 开发机编译（无 Xcode、无 DevEco/SDK），首次编译发生在 macOS CI 或 DevEco 机器，手写最小 `project.pbxproj` 在那里验证。Android 冒烟夹具（`mobile/android/smoke/`）在模拟器上驱动全端口往返，不进 APK。

## Testing

`node --test mobile/contract-consistency.test.mjs` 覆盖三端镜像、适配层面、闭集 push payload 构造与契约包比对。Android 模拟器冒烟安装 x86_64 debug APK，把中继配置指向本地夹具，断言 `app.getInfo` 结果与未注入端口的 `unsupported`/`invalid-params` 判定；单 ABI APK 体积从打包产物实测。
