# Agent Note: better-sidebar HTML 预览是 opaque 内联 blob，而非同源 route 帧

Status: implemented

[English](2026-12-14-better-sidebar-html-preview-opaque-blob.md) | 中文

## Problem

`@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.1` 为让沙箱 HTML 预览渲染出来，给预览 iframe 与 `/sidebar/html` 路由的 `Content-Security-Policy: sandbox` 指令都授予了 `allow-same-origin`。`allow-scripts` 加 `allow-same-origin` 让被预览文档运行在界面源里，被预览页面因此可调用会话级接口——与上游 [#1217](https://github.com/omdsh-dev/DSH-better-sidebar/issues/1217) 同一类口子。上游原版预览则保持帧 opaque，宿主 fence 因此拒绝帧的相对子资源请求（css/js/img 答 403，页面无样式、脚本不执行）：上游 [#1317](https://github.com/omdsh-dev/DSH-better-sidebar/issues/1317)，open、P2。

## Decision

`HtmlPreviewFrame` 在预览沙箱开启或页面是普通 web 源时都内联（`const inline = sandboxed || !isDesktopShell(baseUrl)`）。可信顶层帧同源取文档与本地资源——过得了 fence——再承载为内联 `blob:`。沙箱 iframe 带 `HTML_IFRAME_SANDBOX = 'allow-scripts allow-popups allow-downloads allow-modals'`（opaque，无 `allow-same-origin`、无 `allow-top-navigation`）；路由 CSP 撤回 `allow-same-origin`，顶层直开或弹窗仍 opaque。单一 `HTML_IFRAME_SANDBOX` 常量取代 sparkelf.1 的 `HTML_IFRAME_SANDBOX`/`HTML_BLOB_SANDBOX` 一对——两者此前仅差 `allow-same-origin`。

不启用沙箱的 web 逃生门也内联：GUI 创建的 blob 继承 GUI 源，故不启用沙箱的 web 预览保留完整权限，而无需路由上的 `allow-same-origin`。不启用沙箱的桌面壳仍走 route-src 帧（`dsh-app:` 接受它）。取文档失败回退 route-src。首次打开沙箱询问、默认渲染预览、「预览/编辑」源码切换均不变。

上游尚未采纳此修：`dsh-better-sidebar@0.35.1`（2026-12-13 发布）仍把内联门控在桌面壳（`const inline = sandboxed && isDesktopShell(baseUrl)`），仍声明「no `allow-same-origin` is ever added」，[#1317](https://github.com/omdsh-dev/DSH-better-sidebar/issues/1317) 仍 open。fork 先于上游携带此修；issue 建议的一行 `inline = sandboxed` 在此扩为 `sandboxed || !isDesktopShell`，使从路由 CSP 撤回 `allow-same-origin` 不会破坏不启用沙箱的 web 路径（CSP `sandbox` 指令即便没有 iframe 属性也强制 opaque）。

## Alternatives considered

**保留 `allow-same-origin`（sparkelf.1）。** 否决：能渲染相对资源，但让每个被预览页面运行在界面源、可访问会话接口；隔离损失即 [#1217](https://github.com/omdsh-dev/DSH-better-sidebar/issues/1217) 类。

**字面 `inline = sandboxed`（issue 建议）且路由 CSP 不动。** 否决：从路由 CSP 撤回 `allow-same-origin` 却让不启用沙箱的 web 预览留在 route-src，会强制该帧 opaque（CSP `sandbox` 指令与 iframe 属性无关），破坏完整权限逃生门。把不启用沙箱的 web 预览内联成继承 GUI 源的 blob 可保留它。

## Consequences

被预览文档不再运行在界面源：从 iframe 与路由 CSP 同时撤回 `allow-same-origin` 关闭会话接口访问口子（#1217 类），而内联可信取数保持相对资源渲染（修 #1317 无样式/脚本 403）。代价是 fork 先于上游携带此修——`dsh-better-sidebar@0.35.1` 仍把内联门控在桌面壳——故未来上游同步须调和 `sandboxed || !isDesktopShell` 内联规则与单一 `HTML_IFRAME_SANDBOX` 常量，而非回退上游一对常量；不启用沙箱的 web 逃生门现依赖 GUI 源 blob 继承，取文档失败回退 route-src。

## Verification

`tests/html-preview-frame.spec.tsx` 钉 web 沙箱＝opaque blob、web 不启用＝无 sandbox 属性 blob、桌面不启用＝route-src、取文档失败回退；`tests/sandbox-views.spec.tsx` 在编辑器预览与 Changes 渲染面钉精确 sandbox token（无 `allow-same-origin`/`allow-top-navigation`）；`tests/file-stream-route.spec.ts` 钉路由 CSP 不含 `allow-same-origin`。升级 guide `docs/upgrade-guide/v0.3.0-rc.1/better-sidebar-html-preview-opaque-blob/` 向 profile 消费方说明安全模型变更。
