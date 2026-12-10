# DSH Plus 移动工程

[English](README.md) | 中文

移动工程保持唯一 UI 事实源：`apps/web` 经 `mobile-bridge` 端到端加密隧道到达手机，原生壳是其薄容器（内核、原生端口、权限授予、深链、更新）。三端壳、bridge 手机页与中继推送扩展共享一份 JSON 桥契约 [bridge-contract](bridge-contract/README.zh.md)。设计权威为 [docs/design/mobile-p0-webview.md](../docs/design/mobile-p0-webview.md)。

## 目录

- [bridge-contract](bridge-contract/README.zh.md) —— 共享契约包：`window.dshNative` 消息、外层推送元数据、推送注册与投递接口、降级资产根选择。
- Android、iOS、鸿蒙壳工程位于本目录旁侧并消费该契约；绝不 fork web UI 或中继协议。

## 能力复用

会话列表、续聊、实时轮次状态与审批就是桌面 web UI 本体，经现成隧道中继；没有任何壳原生重实现它们。配对、设备撤销与 E2EE 信任边界仍归 `@sparkelf/dsh-mobile-bridge` 与 `@sparkelf/dsh-mobile-bridge-server` 所有，保持不变。原生端口只有推送（FCM/APNs/Push Kit，P1）、警官证书槽（私有 overlay）与生物锁（P1）。P1 体验线——生物锁、离线只读加密缓存、分级心跳与推送全链——记录于[移动 P1 桥体验 Agent Note](../.agents/notes/implemented/feature/2026-12-11-mobile-p1-bridge-experience.zh.md)。

## 隐私披露（推送元数据）

推送三事件（`approval-needed`、`turn-done`、`turn-failed`）经原生推送通道通告，以到达锁屏或已杀进程的壳。元数据边界是精确的：

- 中继与推送通道（Google FCM、Apple APNs、华为 Push Kit）只见设备路由 ID、事件种类与设备推送 token。
- 它们绝不见会话 ID、标题、消息内容或工具输出：E2EE blob 对中继保持不透明，外层 push hint 是闭集 `{kind}` 对象——契约校验函数拒绝任何额外字段，因此没有任何会话内容能搭乘推送通道。
- 事件详情只在点按后经 E2EE 隧道获取。
- 设备撤销经现成撤销 owner 同步失效所存推送 token；不存在第二撤销路径。

分发必须如实披露：隐私政策与 Google Play Data Safety 表单声明收集设备推送 token 与事件种类元数据，并声明会话内容在桌面与手机之间保持端到端加密。

## 降级功能矩阵

装不了壳的老机用系统浏览器访问同一中继；桌面提供 chrome60 降级 bundle（`apps/web` `dist-legacy`，同一源码的第二构建目标）。手机页特性探测是选择的唯一 owner；不做 UA 嗅探，没有第二套 UI。

| 能力 | 现代浏览器 / 原生壳 | chrome60 老机浏览器 |
|---|---|---|
| 会话列表 / 续聊 / 实时状态 / 审批（web UI 单源） | ✓ | ✓ 经 `dist-legacy`（SystemJS + polyfill） |
| 配对 / 撤销 / E2EE 隧道 | ✓ | ✓ 同一协议 |
| Service Worker 资产缓存 | ✓（GeckoView 与 Firefox 同引擎；WKWebView 生命周期随 app） | ✓（chrome40+） |
| 相机扫码 | ✓（原生权限授予；ZXing WASM 兜底） | ✓（getUserMedia；ZXing WASM 兜底） |
| 推送三事件 | 壳：原生通道（FCM / APNs / Push Kit）；不使用 Web Push | 后台无推送；页面在线时经隧道 socket 收事件 |
| 预览 worker 面（top-level await） | ✓ | 从 `dist-legacy` 排除 |

polyfill 清单经实机验收收敛；构建期 chrome60 target 与[降级产物门](../apps/web/scripts/verify-legacy-bundle.ts)拒绝语法漂移。

## 资产根选择

契约拥有探测与选择规则（[asset-root 导出](bridge-contract/README.zh.md)）：ES2022 语法探针与 dynamic import 探针双通过才走 modern bundle，否则由 legacy 根 `/mobile/legacy/` 服务该设备。消费方手机页把探测结论随配对状态缓存，内核升级后重探。
