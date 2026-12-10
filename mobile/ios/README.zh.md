# DSH Plus iOS 薄壳（M3）

[English](README.md) | 中文

自研 Swift 薄壳 + WKWebView（系统强制内核，设计稿 [mobile-p0-webview.md](../../docs/design/mobile-p0-webview.md) ADR-1）。壳是薄容器：WKWebView、原生端口、相机系统权限、深链；UI 单源在宿主——壳加载中继 /bridge/ 手机页，配对后 SW 经 E2EE 隧道取桌面 apps/web 资产，壳不打包任何 UI 资产。壳内 WKWebView 无 Web Push（iOS 16.4+ Web Push 仅限主屏 PWA），推送走 APNs 原生通道（M6 接线）——这是原生壳而非 PWA 的关键论据。

## 构建（需 macOS）

本机（WSL Linux）无 Xcode，无法本地编译——如实报环境缺口。构建路径：macOS CI（GitHub Actions macos runner）或真 Mac：

```sh
xcodebuild -project DshShell.xcodeproj -scheme DshShell -configuration Debug \
  -destination 'generic/platform=iOS Simulator' build
# 冒烟（模拟器）：启动参数经 NSArgumentDomain 覆盖 URL 配置位
xcrun simctl launch booted com.deepseek.dshplus.shell -relayUrl http://127.0.0.1:8899/
```

工程为手写最小 pbxproj（objectVersion 56，Xcode 14+ 可读）：单 app target，无第三方依赖，部署目标 iOS 15.0（WKWebView getUserMedia 需 14.3+，设计 §3.1）。首次 CI 构建即验证工程文件合法性。

## 配置位

- 中继 URL：Info.plist DSHRelayBaseURL（默认 https://www.tokensfree.eu.cc/bridge/ ，与 mobile-bridge 插件默认一致）；启动参数 -relayUrl <url> 覆盖（UserDefaults NSArgumentDomain）。
- 直连 URL：Info.plist DSHDirectBaseURL；启动参数 -directUrl <url>。
- edition：Info.plist DSHEdition（public/police，警官 overlay 注入位）。

降级 bundle 资产根选择不在壳内：特性探测唯一 owner 是 bridge 手机页（M1 契约 selectAssetRoot），壳只加载 /bridge/，不传额外参数。

## 桥

WKScriptMessageHandler（通道名 dshNative）+ evaluateJavaScript 回分发。页面世界适配层 DshShell/bridge.js（WKUserScript，documentStart，mainFrameOnly）定义 window.dshNative，与 Android page.js 同握手：app.getInfo(id=0) 经原生 origin 校验 + bridgeProtocolVersion 精确相等才安装。原生侧校验 message.frameInfo.isMainFrame + 配置 origin；导航策略只放行配置内 origin。

端口（契约单源 mobile/bridge-contract，M1 所有）：

- app.getInfo → {platform:"ios", shellVersion, bridgeProtocolVersion:1, edition}（已实现）。
- push.register → PushProvider 注入槽；公开骨架无 provider，返回 unsupported（APNs 接线随 M6）。
- cert.* → 警官槽，公开构建不注册，返回 unsupported（见 [Police/README.md](Police/README.zh.md)）。
- biometric.* → P1 槽，公开构建不注册，返回 unsupported。

wire 错误码闭集：unsupported / invalid-params / denied / internal。push.event payload 闭集 {kind}，kind ∈ approval-needed / turn-done / turn-failed，分发器只构造 kind 单字段。

## 配对与权限

- 页内扫码：bridge 手机页现成 QR 逻辑；相机走系统权限弹窗（Info.plist NSCameraUsageDescription），iOS 14.3+ WKWebView 支持 getUserMedia。
- 深链：dshplus://pair?ticket=<桌面 QR fragment payload>（CFBundleURLTypes 注册 scheme）→ 加载 <relay>/bridge/#<ticket>（复用 mobile-bridge pairingUrl 协议，不新造凭据）；完整 URL 形态票据仅允许配置内 origin。

## 未含（后续模块）

APNs provider（M6）、警官 cert 实现（私有仓 P1）、生物锁（P1）、TestFlight/企业分发（设计 §7.1，P2 决策）。
