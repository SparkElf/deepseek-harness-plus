# @sparkelf/dsh-mobile-shell-contract

[English](README.md) | 中文

DSH Plus 移动工程 JSON 桥契约的唯一事实源。三端原生壳工程、bridge 手机页与中继推送扩展共同消费这一个包；移动工程总览与推送隐私披露见 [mobile README](../README.zh.md)。现成中继请求/响应帧（`RelayRequest`/`RelayFrame`）、`relayAuthenticator` 与设备撤销仍归 `@sparkelf/dsh-mobile-bridge` 与 `@sparkelf/dsh-mobile-bridge-server` 所有，本包不重复定义。

## 导出面

- `src/index.ts`（构建产物在 `lib/`）：TS 类型与 JSON 校验函数。校验函数是每个 wire 边界的可执行权威；同进程类型化调用方不重复校验。
- `schema/bridge-contract.schema.json`（导出名 `./schema.json`）：供 Kotlin/Swift/ArkTS 壳侧使用的 JSON Schema 2020-12。`PushHint` 与 `PushRegistration` 是闭集对象；请求、响应、事件与 `AppInfo` 宽容额外字段。
- 包为 `private: true`，不发 npm；壳从仓库读源码与 schema，插件消费 workspace 构建产物。

## window.dshNative 消息

各平台适配层（GeckoView WebExtension port、WKScriptMessageHandler、ArkWeb javaScriptProxy）原样传输这些 JSON 消息，并把页面消费面安装为 `window.dshNative`（`DshNativeBridge`）：`request(method, params?)` 以该方法的结果字段 resolve，以纯 `{code, message}` 对象 reject；`on(event, listener)` 返回退订函数；`protocolVersion` 携带所实现的版本。

- 请求：`{id, method, params?}` —— 页面→原生。
- 响应：`{id, result}` 或 `{id, error: {code, message}}` —— 原生→页面，二者恰居其一。
- 事件：`{event: 'push.event', payload: {kind}}` —— 原生→页面的推送点按。
- 事件：`{event: 'network.state', payload: {type}}` —— 原生→页面的可达性变化（`wifi | cellular | offline`）。

| 方法 | 参数 | 结果字段 | 可用性 |
|---|---|---|---|
| `app.getInfo` | — | `{platform, shellVersion, bridgeProtocolVersion, edition}` | P0 |
| `push.register` | — | `{platform, token}` | P0 |
| `cert.available` | — | `{available}` | 警官槽；公开构建答 `unsupported` |
| `cert.signChallenge` | `{challenge}` | `{signature}`（base64） | 警官槽 |
| `cert.login` | — | `{payload}`，交中继 `cert` external 登录验证器 | 警官槽 |
| `biometric.status` | — | `{available, enrolled}` | P1 |
| `biometric.unlock` | `{reason}` | `{unlocked}` | P1 |

错误码为闭集：`unsupported`（可选端口未注册）、`invalid-params`、`denied`（用户拒绝生物识别或证书提示）、`internal`。版本不匹配是壳本地判定，绝不是 wire 错误码。

字段宽容刻意不对称：端口结果可携带额外字段（警官 overlay），消费方不得因此拒绝；push hint 与推送点按 payload 是闭集 `{kind}` 对象，多一个字段即拒，因为它们会进入推送通道。

## 握手

`bridgeProtocolVersion` 为 `1`。壳将其与 `app.getInfo().bridgeProtocolVersion` 精确相等比较；`readNativeBridge` 仅在版本精确相等时返回类型化桥。不匹配意味着配对前必须升级壳或桌面插件。

## 网络状态

`network.state` 是版本 1 的加法事件：没有原生检测器的壳不发它，页面把缺失按 Wi-Fi 档处理。payload 是闭集 `{type}` 对象，取值 `wifi | cellular | offline`；分类的唯一 owner 是壳原生检测（ConnectivityManager / NWPathMonitor / connection API）——不做 UA 嗅探，不读 Chromium 专属 `navigator.connection`。各适配层缓冲最近一次 payload 并在订阅时回放，壳在每次 `app.getInfo` 握手后重发当前状态，订阅晚的页面也能拿到当前档。手机 SW 把档位映射为心跳间隔；档位值由桌面 Config 拥有并随配对 QR payload 下发。

## 外层推送元数据

desktop→relay 外层帧在不透明 E2EE blob 之外新增两个可选字段：`v`（信封版本）与 `push: {kind}`，`kind` 取值 `approval-needed | turn-done | turn-failed`。中继读取 hint 触发原生推送，随后转发去掉 `push` 字段的帧（`omitPushHint` 逐字节保留其余全部字段）。会话 ID、标题与内容绝不进入 hint；详情在点按后经 E2EE 隧道获取。隐私披露义务见 [mobile README](../README.zh.md)。

- 注册：bridge 页以设备会话鉴权，向 `PUSH_REGISTER_PATH`（`/bridge/api/push/register`）POST `{platform: 'fcm' | 'apns' | 'push-kit', token}`。设备撤销经现成撤销 owner 同步失效所存 token。
- 投递：`PushDeliveryProvider.deliver({platform, token, kind})` 是中继侧接缝，由 bridge server 内的 FCM HTTP v1、APNs p8、Push Kit REST 发送器实现。结果为 `accepted | invalid-token | failed`；`invalid-token` 告知中继丢弃所存 token。

## 降级资产根选择

bridge 手机页是 modern/legacy 选择的唯一 owner：`probeModernFeatures()` 实测 ES2022 class 静态块语法探针与 dynamic import 探针（均经 `new Function` 构造，老引擎在构造期失败而非模块解析期），`selectAssetRoot` 仅在双探针通过时返回 `modern`，否则 `legacy`（`LEGACY_ASSET_ROOT = '/mobile/legacy/'`）。不做 UA 嗅探，不存在第二探测器。消费方手机页把探测结论随配对状态缓存，内核升级后重探。chrome60 构建本体归 `apps/web`（`vite.config.legacy.ts`）所有。

## 构建与测试

```sh
pnpm --filter @sparkelf/dsh-mobile-shell-contract run build   # tsc declarations + tsdown ESM
pnpm --filter @sparkelf/dsh-mobile-shell-contract run test    # contract specs
```

根 `vitest` 经 `mobile/*/tests/**/*.spec.ts` 收录这些测试；schema 测试断言 JSON Schema 与 TS 校验函数对同一组 fixture 同收同拒。
