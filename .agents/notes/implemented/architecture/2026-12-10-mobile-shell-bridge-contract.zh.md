# Agent Note: 移动壳桥契约——唯一 JSON 消息源、仅种类推送元数据、chrome60 降级

Status: implemented

[English](2026-12-10-mobile-shell-bridge-contract.md) | 中文

## Problem

移动工程在现成 E2EE 桥之上新增三端原生壳（Android GeckoView、iOS WKWebView、鸿蒙 ArkWeb）、老机浏览器降级与原生推送。没有一份归属明确的 wire 契约，每个壳都会自造消息名、错误码与推送元数据，中继也没有安全办法在保持盲转发的同时触发推送。老机还需要同一份 web UI 而非第二套代码，且 apps/web 预览入口以 top-level await 持页，任何 polyfill 都无法降级该语法。

## Decision

`mobile/bridge-contract`（`@sparkelf/dsh-mobile-shell-contract`，private，永不发布）是 JSON 桥契约的唯一事实源：`window.dshNative` 请求/响应/事件消息及其闭集方法、错误码与事件名；外层 push hint；推送注册与中继投递接口；协议版本；降级资产根探测与选择。三端壳、bridge 手机页与中继推送扩展消费它；JSON Schema 2020-12 副本（`schema/bridge-contract.schema.json`）服务 Kotlin/Swift/ArkTS 侧。现成中继帧（`RelayRequest`/`RelayFrame`）、`relayAuthenticator` 与设备撤销仍归 mobile-bridge 插件所有，本包不重复定义。

推送元数据是闭集 `{kind}` 对象，`kind` 取值 `approval-needed | turn-done | turn-failed`。中继读取 hint、转发前剥离（`omitPushHint` 逐字节保留其余全部字段），并把 `{platform, token, kind}` 交给 bridge server 内 FCM HTTP v1 / APNs p8 / Push Kit REST 发送器实现的 `PushDeliveryProvider`。注册为 `POST /bridge/api/push/register`，请求体是闭集 `{platform, token}`；设备撤销经现成撤销 owner 失效 token。隐私披露正文在 `mobile/README.md`。

字段宽容刻意不对称：端口结果宽容额外字段，警官 overlay 得以扩展；push hint、推送点按 payload 与注册体是闭集对象，校验函数拒绝任何额外字段。`bridgeProtocolVersion` 为 `1`，握手精确相等比较；不匹配是壳本地判定，绝不是 wire 错误码。

降级兜底是同一 apps/web 源码的第二构建目标（`vite.config.legacy.ts`）：esbuild target `chrome60`、`@vitejs/plugin-legacy` 提供 core-js polyfill 与 SystemJS 包装、排除 top-level-await 的 preview/bootstrap 入口，并以 ResizeObserver ponyfill（`@juggle/resize-observer`）补 core-js 不覆盖的 DOM 缺口。`apps/web/scripts/verify-legacy-bundle.ts` 门禁产物：每个脚本通过 esbuild chrome60 语法核、每个 legacy chunk 为 SystemJS 包装且无 chrome60 之后语法、预览面缺席、polyfill chunk 携带初始 API 清单。手机页特性探测（`probeModernFeatures` + `selectAssetRoot`）是 modern/legacy 选择的唯一 owner；不存在 UA 嗅探。

## Alternatives considered

**Capacitor 运行时。** 设计稿 ADR-1 已否：Android 引擎替换仅有 0-star 社区 Firefox fork（~120MB、Gradle 9），鸿蒙无官方支持，三个原生端口全定制。薄壳共享本契约替代之。

**零元数据推送。** 什么都看不见的中继无法盲触发推送；手机常驻 WebSocket 到不了锁屏或已杀进程的壳（iOS 后台限制）。接受仅种类暴露并如实披露，换来社区第一诉求可达。

**UA 嗅探选降级。** UA 字符串会说谎且按厂商碎片化；探测之外的第二探测器会分裂归属。语法探针实测真实引擎。

**在契约内重定义中继帧。** `RelayRequest`/`RelayFrame` 双 owner 必漂移；契约只拥有新增外层元数据与原生消息。

**在本次改动内实现中继投递与桌面事件订阅。** 派单把服务端投递留给中继/原生插件工；契约先行既解锁三端壳任务，又不触碰运行中的桥协议。

## Consequences

三端壳对齐同一组字符串（定稿 push kind 取代设计稿旧拟名 `approval-required | completed | failed`；设计稿已载定稿名）。接线义务随各自 owner 落地：手机页随配对状态缓存探测结论并服务 legacy 资产根，桌面插件服务 `dist-legacy` 并订阅三事件源，中继剥离 hint、存储 token 并调用投递 provider。契约包新增 `packages/` 之外的 workspace 层（`mobile/bridge-contract`）；其测试经根 vitest include `mobile/*/tests/**/*.spec.ts` 收录。

## Testing

契约测试钉死闭集词表，拒绝 push hint 的任何额外字段（含会话 ID、标题与嵌套数据），断言 `omitPushHint` 逐字节保留 blob，并校验 JSON Schema 与 TS 校验函数对同一组 fixture 同收同拒。探测 happy path 在纯 Node 子进程实测，因为模块运行器上下文对 `new Function` 没有 dynamic-import 回调。降级产物门在 `build:legacy` 后运行；现成 mobile-bridge 与 bridge-server 套件守护未动的中继协议。
