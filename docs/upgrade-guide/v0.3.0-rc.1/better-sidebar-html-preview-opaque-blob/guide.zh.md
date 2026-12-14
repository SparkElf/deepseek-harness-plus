---
kind: upgrade-guide
description: "@sparkelf/dsh-better-sidebar 的 HTML 预览沙箱改为 opaque 内联 blob 并撤回 allow-same-origin，被预览页面不再能访问界面会话接口。"
---

# better-sidebar HTML 预览沙箱改为 opaque blob

[English](guide.md) | 中文

## 变更

本发布之前，`@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.1` 给沙箱 HTML 预览 iframe 与 `/sidebar/html` 路由的 `Content-Security-Policy: sandbox` 指令都授予了 `allow-same-origin`。沙箱预览因此运行在界面自身的源里：带上会话 cookie、可调用会话级接口；相对资源由 opaque 帧发起请求、被宿主 fence 拒绝（上游 [#1317](https://github.com/omdsh-dev/DSH-better-sidebar/issues/1317)）。

下一发布（`0.33.0-sparkelf.2`）把每个沙箱预览——浏览器与桌面壳——都承载为自包含的 `blob:` 文档：可信顶层帧同源取文档与本地资源，内联成 `data:` URL。iframe sandbox 为 `allow-scripts allow-popups allow-downloads allow-modals`（无 `allow-same-origin`、无 `allow-top-navigation`），路由 CSP 同步撤回 `allow-same-origin`。被预览页面不再能读取界面源及其会话接口；相对 css/js/img 经内联 blob 渲染。浏览器模式「不启用」沙箱的逃生门也改走 blob（继承界面源、保留完整权限）；桌面壳不启用沙箱仍走 route-src 帧。首次打开的沙箱询问、默认渲染预览、「预览/编辑」源码切换均不变。受影响的是挂载该插件的 profile；变更随插件版本下发，不是 profile 配置键。

## 迁移

1. 把挂载的插件更新到 `@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.2`（edition bundle pin 与 release manifest/plugin pins 同步移动）。
2. 无需改动 `cordis.yml`、设置或持久化数据。`htmlViewerNoSandbox` / `htmlViewerDefaultUnsafe` 设置含义不变。
3. 若某被预览 HTML 页面曾在沙箱内故意调用界面会话接口，该访问按设计被移除；此类可信工具请改在沙箱预览之外承载。
4. 在侧栏打开一个 `.html` 文件、选「启用沙箱」，确认页面带相对样式与脚本渲染，且预览 iframe 的 `src` 是 `blob:` URL、其 `sandbox` 属性不含 `allow-same-origin`。
