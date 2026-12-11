# 既有 CI 中的真实 Map 验收

[English](README.md) | 中文

既有 Linux host 矩阵运行 `scripts/e2e.mjs --smoke --map --install tarball --tarball … --tarball-sha256 …`。它复用已验证的包、钉住的 DSH host 及该 host 的 Playwright。不引入新 job、服务、权限、凭据、模型订阅或浏览器依赖。

此模式刻意拒绝本地执行、非 Linux GitHub runner、root、live-model 模式、未验证安装，以及 `--sidechat` 组合。不要绕过浏览器、socket 或沙箱拒绝。既有 Gallery、Sidechat 与 text-newline 测试保持独立且不变。

## 浏览器约束

使用已安装的官方 Chrome，`chromiumSandbox: true`。无 GPU 的 runner 使用 Chromium 支持的 ANGLE/SwiftShader OpenGL ES 驱动：`--use-gl=angle --use-angle=swiftshader`。这不是不安全的 WebGL 回退。不允许 `--no-sandbox`、`--disable-gpu`、`--disable-web-security`、`--enable-unsafe-swiftshader`、CSP 绕过或系统安全变更。运行中的浏览器命令行会被检查禁止标志。浏览器或驱动失败使 job 失败；没有替代通道或不安全重试。

参考：
- https://chromium.googlesource.com/chromium/src/+/HEAD/docs/gpu/swiftshader.md
- https://playwright.dev/docs/api/class-browsertype#browser-type-launch-option-chromium-sandbox

## 一次成功 CI 运行确立什么

- 真实 WebGL 上下文与合成路由像素，由真实 blob worker 佐证。80×32 中央截图裁剪排除同蓝 DOM 标记，因此仅标记无法让损坏的 GeoJSON worker 通过。
- 键盘列表 → 标记、标记 → 列表、清除、缩放几何、重置、普通滚轮非缩放行为，以及无隐式动作的本地选择。
- 仅 rc.3：经官方 API 与 ReplayAdapter 的真实隔离会话；恰好一个初始 prompt，导航期间零额外调用，然后一个显式 submit 携带 `fields.destination = "east"`，一个新输入请求，以及第二个真实 assistant 确认。rc.1 明确获得 DOM-fence 视觉/交互覆盖，而非 host 动作路由 credit。
- 从精确已验证 tarball 提取的公开 `./embed` 源与引擎资产。fixture 使用公开 props/context/snapshot API，绝不用内部 store 或 Map 实例。流式 ID、移除、主题/样式变更、worker 清理与窄触摸上下文经真实 UI 检查。
- 真实 UI 触发的公开 HTML 导出，从保存文件在首次导航前离线、然后重新加载的新浏览器上下文打开。原始 CSP 保持完整；不允许 HTTP(S) 或 WebSocket 依赖。导出选择被恢复；本地控件工作；模型 submit 保持禁用。此文件导航在 CI 上，绝非云 CUA/文件绕过。
- 负 fixture 添加 `worker-src 'none'` 而不改产品 CSP。Worker 拒绝必须产生诚实可用的列表回退并保留显式 submit 行为；预期 CSP 证据单独记录。

## 证据与限制

`.e2e-artifacts/map/map-browser-results.json` 记录身份、阶段、渲染器、像素测量、动作判定、脱敏网络/CSP/错误与清理。命名 PNG 显示 host、embed、touch、offline 与 blocked-worker 状态。失败尽可能保留 `map-failure.png`；启动/外层失败写 `map-runner-error.json`。归档只含合成 JSON/PNG 与合成导出 HTML，不含 profile、host 日志、token 或原始会话审计。

本地纯契约测试与 fixture 编译不是浏览器验收。在新 CI 步骤真正成功运行之前，真实浏览器验收待定。软件 GPU 通过不确立物理 GPU/设备覆盖、所有第三方 host 样式，或每个 worker 崩溃/恢复路径。
