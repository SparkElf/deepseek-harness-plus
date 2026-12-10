# Agent Note: 浏览器版本引擎阈值表与登录页提示

Status: implemented

[English](2026-12-10-browser-version-engine-table.md) | 中文

## Problem

浏览器版本阈值只识别 Chromium 系 UA（Chrome 150），且只有工作区横幅与 DataOps 浏览器桥接页消费它。Firefox/Safari 用户，以及 DataOps 登录页的每个访客——老浏览器最先到达的界面——得不到任何升级指引；空白或损坏的工作区成了第一症状。单一 Chromium 数字也无法表达各厂商版本号节奏不同的「现行引擎」。

## Decision

一张引擎阈值表把每个可识别引擎定在其 Chrome 150 同期发布版本：chromium 150（Chrome 150 stable，2026-06-30）、gecko 152（Firefox 152.0，2026-06-16）、webkit 26（Apple 自 2025-09 起按年命名）。`detectBrowserVersion(ua)` 按 Edg → Chrome/Chromium/HeadlessChrome → Firefox/GeckoView → Version+Safari 顺序解析，识别不出引擎返回 null，因此绝不拦截。DataOps 前端表（SparkElf/dataops 仓 `frontend/src/modules/account/browserVersion.ts`）为权威；本插件在 `src/client/browser-version.ts` 持同值复制件并以模块注释互链，因为两仓无共享包，改阈值必须同批落两仓。

DataOps 登录页与桥接页以可关闭的警告弹窗呈现该表，其下载动作打开三选一弹窗：ego lite（官方 rolling 安装器，Chromium 系默认）、Firefox（官方下载页，Gecko/WebKit 系默认，也是装不了 ego lite 机器——老 Windows、ARM、权限受限——的兼容兜底）、内网离线 Chrome 包（实核 `Browser-Latest-Windows-x64.zip` 为 Chrome 159 而非 ego lite；同源 nginx 直下，始终可见，纯内网机器唯一可下选项）。选择由用户手动完成，不做安装失败或网络探测。本插件横幅共用同一事实，保留自己的桥接安装包动作，只为 Chromium 渲染。GeckoView 独立周版本（2026-12-04 为 162.0.20261204170453，引擎 = Firefox 162）高于 gecko 阈值，安卓薄壳不弹；老机走 `docs/design/mobile-p0-webview.md` §3.3 的 chrome60 降级 bundle，其用特性探测而非 UA 嗅探。

## Alternatives considered

为阈值表发共享 npm 包可得单一物理源，但为两个常量发包会把 DataOps 前端发布链耦合到插件发布链，并为一张表增加依赖；同批复制加注释互链让两仓保持独立。低于阈值硬拦截被否决：提示只是建议、可关闭，未知引擎保持不拦，内嵌 WebView 与奇异 UA 永不误报。特性探测替代 UA 解析符合移动降级 bundle 的 owner 规则，但提示的职责是点名用户的浏览器及其升级通道，这只有 UA 能提供。

## Consequences

表的两个物理复制件存在，必须同批修改两仓；互链注释与本 Note 指明权威侧。低于阈值的 Firefox/Safari 从「什么都看不到」变为看到指引，登录页新增一个弹窗挂载点，对现行浏览器不渲染任何内容。横幅保持原有几何与 overlay 席位，仅动作行与正文随引擎变化。插件的 `chromiumMajor` 导出随其唯一消费方更新而移除；`MIN_BROWSER_MAJOR` 保留为引擎表 chromium 项。

## Testing

`tests/browser-version.test.ts` 针对纯函数模块 `src/client/browser-version.ts` 覆盖 UA 矩阵：Chrome 149/150、Edge token 优先、Chromium/HeadlessChrome、ego lite 实读纯 Chrome/158 UA、Firefox 151/152/133、GeckoView 162、Safari 25/26/17.4，以及空/未知/无 Version token 的 WebView 返回 null。DataOps 前端在 `tests/unit/browser-version.test.ts` 镜像同一矩阵，覆盖下载选择映射与弹窗默认选中，其登录弹窗经 ego-browser 在真实门户上以 CDP UA 覆盖验证。
