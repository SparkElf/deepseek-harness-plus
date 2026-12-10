# DSH Plus 鸿蒙薄壳（M4）

[English](README.md) | 中文

自研 ArkTS 薄壳 + ArkWeb（Web 组件=系统自带 Chromium 系内核，系统维护，与 iOS WKWebView 同理：平台唯一内核，无碎片化；设计稿 [mobile-p0-webview.md](../../docs/design/mobile-p0-webview.md) ADR-6，不选 RNOH/Capacitor 适配）。壳是薄容器：ArkWeb、原生端口、相机权限、深链；UI 单源在宿主——壳加载中继 /bridge/ 手机页，配对后 SW 经 E2EE 隧道取桌面 apps/web 资产，壳不打包任何 UI 资产。推送走 Push Kit 原生通道（M6 接线）。

## 构建（需 DevEco / 鸿蒙 SDK）

本机（WSL Linux）无 DevEco Studio/hvigor/ohpm/鸿蒙 SDK，无法本地编译——如实报环境缺口。构建路径：DevEco Studio 5.0+（Windows/macOS，打开本工程目录）或华为 command-line tools（hvigorw + ohpm + SDK，API 12+）：

```sh
ohpm install
hvigorw assembleHap --mode module -p product=default -p buildMode=debug
# 安装：hdc install entry/build/default/outputs/default/entry-default-signed.hap
```

签名在 DevEco 的 signingConfigs 配置（公开仓不含证书）；compatibleSdkVersion 5.0.0(12)（javaScriptOnDocumentStart 需 API 12+）。AppScope 与 entry 的 app_icon.png 是纯色占位图，公开分发前按 BRAND_GUIDELINES 替换。ArkWeb 的 SW 支持按设计 §9 风险 6 列入 P0 实机验收（NEXT 真机）。

## 配置位

- 中继 URL：ShellConfig.DEFAULT_RELAY_URL（默认 https://www.tokensfree.eu.cc/bridge/ ，与 mobile-bridge 插件默认一致）；运行期 want.parameters.relayUrl 覆盖（hdc aa start -U dshplus://pair 或调试启动参数）。
- 直连 URL：want.parameters.directUrl（开发/冒烟直载 DSH web）。
- edition：DefaultAppPort 构造参数（public/police，警官 overlay 注入位）。

降级 bundle 资产根选择不在壳内：特性探测唯一 owner 是 bridge 手机页（M1 契约 selectAssetRoot），壳只加载 /bridge/，不传额外参数。

## 桥

javaScriptProxy（原生对象名 dshNativePort，方法 postMessage，JS→原生 JSON 字符串）+ runJavaScript（原生→JS，回分发 window.__dshNativeDispatch）。页面世界适配层 entry/src/main/ets/bridge/bridgeJs.ets（javaScriptOnDocumentStart 注入）定义 window.dshNative，与 Android page.js / iOS bridge.js 同握手：app.getInfo(id=0) 经原生 origin 校验 + bridgeProtocolVersion 精确相等才安装。原生侧 onLoadIntercept 只放行配置内 origin，postMessage 复核当前 URL。

端口（契约单源 mobile/bridge-contract，M1 所有）：

- app.getInfo → {platform:"harmony", shellVersion, bridgeProtocolVersion:1, edition}（已实现）。
- push.register → PushProvider 注入槽；公开骨架无 provider，返回 unsupported（Push Kit 接线随 M6）。
- cert.* → 警官槽，公开构建不注册，返回 unsupported（见 [police/README.md](police/README.zh.md)）。
- biometric.* → P1 槽，公开构建不注册，返回 unsupported。

wire 错误码闭集：unsupported / invalid-params / denied / internal。push.event payload 闭集 {kind}，kind ∈ approval-needed / turn-done / turn-failed，分发器只构造 kind 单字段。

## 配对与权限

- 页内扫码：bridge 手机页现成 QR 逻辑；相机经 onPermissionRequest → abilityAccessCtrl.requestPermissionsFromUser（user_grant）→ grant Web 资源（module.json5 声明 ohos.permission.CAMERA + reason）。
- 深链：dshplus://pair?ticket=<桌面 QR fragment payload>（module.json5 skills 注册 ohos.want.action.viewData + scheme/host）→ EntryAbility 解析 → 加载 <relay>/bridge/#<ticket>（复用 mobile-bridge pairingUrl 协议，不新造凭据）；完整 URL 形态票据仅允许配置内 origin。

## 未含（后续模块）

Push Kit provider（M6）、警官 cert 实现（私有仓 P1）、生物锁（P1）、AppGallery/企业分发（设计 §7）。
