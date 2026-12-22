---
name: artifact-app-authoring
summary: 制作数据驾驶舱/大屏看板并发布
description: 根据数据资源制作驾驶舱 / 大屏 / 看板，或修改已有驾驶舱时使用。包含业务模板与风格模板选择（默认 tech-blue）、data-slot 填写、块血缘属性、问一问开关、artifactApp 运行时约束、托管外部 BI 纯全幅忠实嵌入（artifact-app-hosted）、HTML 文件预览和发布前用户确认；没有用户明确同意不得发布。
metadata:
  permissions:
    - artifact-app:create
---

# 驾驶舱（Artifact App）制作

用户要把一个数据资源做成驾驶舱、大屏或看板时用本技能。你只写「内容区」：模板负责布局、视觉和运行时，插件 host 负责注入 ECharts、SDK、CSP 和 token。

## 一、什么时候用

- 根据资源做驾驶舱 / 大屏 / 看板 / 经营盘
- **制作带地理地图 / 2D·3D 地图展示的驾驶舱：先加载 `cockpit-generator` 技能完成地图与视觉主体，再按本技能完成模板内容与发布合同**
- 把这个资源做成可视化
- 更新这个驾驶舱 / 加一个图表 / 改一个指标
- 用某个模板做一个驾驶舱

不适用：纯问数取数（用 `dataops-query`）；只是要一张静态图（用图表工具）。

## 二、硬规则

1. **先选模板，不要从零写 HTML。** 先 `artifact_template_list`，按业务场景选一个；再 `artifact_template_get` 拿骨架和 `data-slot` 契约。用户指定视觉风格（科技蓝黑/淡雅白底/红金/国风科技融合）或没有合适的业务模板时，改用本地风格模板库：`artifact_style_list` → `artifact_style_get`（用户没指定风格时用默认 tech-blue），见「二·补 2」。托管外部 BI 驾驶舱除外——不选模板、不写自有布局，见硬规则 12。
2. **只填 `data-slot`。** 不改 `window.artifactApp` 运行时，不删 required markers，不改模板的布局与 CSS 变量。
3. **HTML 写到固定目录**：`/workspace/artifact-apps/<slug>.html`，文件头必须有
   `<meta name="artifact-app" content="cockpit">`，
   建议同时写 `<meta name="artifact-app-template" content="<templateId>@<version>">`。
4. **取数统一走运行时**：
   - 表：`artifactApp.query({ sources, sql, maxRows })`，`sources` 必须是 `[{ resourceRef, alias }]`（不是字符串数组）；
   - 已登记 API：`artifactApp.callApi({ operationRef, args })`；
   - 自定义请求：`artifactApp.fetch('/api/...')`。
   HTML 里不写 token，不手写 `Authorization`。
5. **轮询统一用 `artifactApp.every(intervalMs, fn)`**，不要自己写 `setInterval` / `setTimeout`。
6. **图表用 `artifactApp.chart(el, option)`**；使用全局 `echarts`，不要引 CDN。
7. **状态用 `artifactApp.ui.loading/empty/error/noPermission`**；403 用 `artifactApp.requestAccess(resourceRef)`。
8. **格式化用 `artifactApp.format.number/percent/currency/date`**；配置从 `artifactApp.config` 读；启动时调 `artifactApp.ready()`。
9. **发布必须用户明确确认。** 先让用户看到预览，问「确认发布吗？」；只有用户明确说「发布 / 确认」后才调用 `cockpit_publish`。
10. **指标块必须附血缘（硬要求）。** 每个语义块（KPI、图表容器、表格、榜单）挂 `data-provenance='{"resourceRef":"…","sql":"…","aggKey":"…","asOf":"…"}'`：baked 静态块回填当次 `execute_sql` 的 {resourceRef, sql, 聚合口径 aggKey, asOf}；query 块同写，并给 `artifactApp.query` 传 `key`（运行时把真实 sources/sql/asOf 记入 `window.__provenance[key]` 兜底，块上可加 `data-query-key` 指向它）。多源块在 data-provenance 里写全 `sources:[{resourceRef,alias}]`；可选 `label`（块显示名，浮窗 chips 文案用）。sql 必须与实际取数 SQL 逐字一致（空白可差）。
11. **「问一问」开关。** 只有用户明确要驾驶舱「能问 / 能追问」时，才在 HTML head 写 `<meta name="artifact-app-ai-copilot" content="true">`；默认不写。开启后 hover 语义块浮现「问一问」浮窗，追问以块声明的 SQL 为种子改参重跑；缺 data-provenance 的块不可问。
12. **托管外部 BI 驾驶舱必须忠实呈现外部系统原生 UI：不得添加任何自有侧栏、顶栏、底栏、快捷入口、卡片、品牌条或状态条；嵌入即全幅，视觉与直连外部系统一致。**（用户明令原句，逐字执行）
    - 适用：用户要把一个**已有外部系统**（外部 BI / 大屏 / 平台，如同源代理 `/bi-proxy/`、`/aj-proxy/` 背后的系统）托管进驾驶舱。这不是「做可视化」，是「开一扇忠实的窗」：正文只有一个占满视口的 iframe 指向外部系统，不复刻它的导航、仪表板清单或任何页面元素。
    - head 必须写 `<meta name="artifact-app-hosted" content="true">`。宿主见到该标记后：分享入口页与渲染一律纯嵌入——无品牌顶栏、无「只读分享」badge、不注入主题/SDK/ECharts、不挂 copilot；工作区内渲染同样原样透传。
    - 同时写 `<meta name="artifact-app-ai-copilot" content="false">`：托管默认关「问一问」。
    - 禁止把外部系统的域/仪表板清单做成自有快捷卡片、侧栏入口或导航 tab；用户另要入口时**另立驾驶舱**，不混进托管正文。
    - **验收判据**：share 页截图（匿名/登录视角）与直连外部 BI 的截图对照，除浏览器自身 UI 外**无任何附加元素**；iframe 占满视口，无左栏/顶栏/底栏留白。不满足即未完成，不得交付。
    - 最小模板（整份正文，照抄改 title 与 src）：

      ```html
      <!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta name="artifact-app" content="cockpit">
      <meta name="artifact-app-hosted" content="true">
      <meta name="artifact-app-ai-copilot" content="false">
      <title>外部平台名</title>
      <style>html,body{margin:0;padding:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style>
      </head><body><iframe src="/bi-proxy/" allow="fullscreen" title="外部平台名"></iframe></body></html>
      ```

## 二·补、组件参考库（component_search / component_read）

- **先判断模板能否覆盖。** 如果模板里已经把这个图表、地图或交互控件实现得很好，直接在模板实现上改数据/文案/样式，**没有必要**再查组件库。
- 只有当「模板中没有该组件、或模板里的实现达不到需求，且你自己不确定怎么写」时，才调用 `component_search`（按 tags/能力/关键词）检索，再用 `component_read` 读参考实现。
- 还没选模板时不要查组件库——先 `artifact_template_list` 看模板库。
- 组件是**参考代码**，不是可实例化模板：不要把组件 id 当 `template_id` 传给 `cockpit_publish` / `cockpit_preview`。
- 改造模板已有组件时，优先在模板实现上改，不要整段替换。

## 二·补 2、风格模板库（artifact_style_list / artifact_style_get）

插件内置四套**自包含单文件 HTML 风格骨架**，共享同一套布局栅格（页头 + 4 KPI 卡 + 三列两行栅格 + 页脚），只有配色/字体/圆角 token 与装饰层不同。素材全部自绘（MIT），不内置地图。

| 风格 id | 名称 | 主题 | 适用场景 |
| --- | --- | --- | --- |
| `tech-blue` | 科技蓝黑（默认） | 深色 | 城运 / 应急 / 公安态势 |
| `elegant-white` | 淡雅白底 | 浅色 | 领导驾驶舱 / 日常办公投屏 |
| `red-gold` | 红金主题 | 深色 | 党建 / 组织 / 宣传 |
| `fusion` | 国风科技融合 | 浅色 | 文旅 / 城市形象（宣纸白 + 墨青 + 数据光效） |

- **怎么选**：用户点名视觉风格 → 按上表映射；没点名 → 默认 `tech-blue`（部署可用 `defaultStyle` 配置改默认）。业务模板（DataOps）优先覆盖业务口径；风格骨架解决「长什么样」。
- **怎么填**：`artifact_style_get` 返回完整 HTML。替换 `data-slot` 区域与 DEMO 静态数据为 `artifactApp.query` / `callApi` 真实取数；每个语义块按硬规则 10 挂真实血缘属性。保留共享栅格、token 层与 `artifactApp` 契约标记；head 的 `artifact-app-theme` meta 与 `artifact-app-style` meta 不要删——宿主按它注入对应深/浅主题重置。
- **边界**：风格 id 不是 DataOps `template_id`，不要把 `tech-blue` 等传给 `cockpit_publish` 的 `template_id`；发布时 `template_id` 只填真实业务模板（可不填）。
- **地图**：风格骨架不内置地图。需要地图时用合规源（天地图/民政部 geojson）并标注审图号，涉国界线须符合规范；不得内嵌未过审的地图素材。

## 三、禁止

- 直接 `fetch('/api/...')`、手写 `Authorization`、读取或打印 token。
- 用 `setInterval` / `setTimeout` 做轮询。
- 访问 `window.parent`、`localStorage`、`sessionStorage`、`document.cookie`、`indexedDB`。
- 外链 `script` / `img` / `font` / CDN / `@import url(http...)`。
- 把 token、内网 IP、数据库名写进 HTML。
- 删除或改写 `window.artifactApp`、`data-slot` 标记、模板的 required markers。
- 写 `/workspace/artifact-apps/` 之外的文件。
- 调 auth、用户 / 角色 / 部门管理、工作区生命周期接口。
- 未经用户确认调 `cockpit_publish` / `cockpit_delete` / `cockpit_grant` / `cockpit_share`。

## 四、流程

1. **确认资源与口径**：复用 `dataops-query` 的选表策略；`describe_resource` 看字段，`execute_sql` 聚合确认口径；不要拉明细全量。
2. **选模板**：`artifact_template_list` → 按场景选一个 → `artifact_template_get`；用户指定视觉风格或无合适业务模板时走风格库：`artifact_style_list` → `artifact_style_get`（默认 tech-blue）。
3. **写 HTML**：在模板上填 `data-slot` 内容（KPI、图表容器、表格、榜单）、查询调用与 ECharts option。
4. **写文件**：写到 `/workspace/artifact-apps/<slug>.html`，带 `artifact-app` 标记。
5. **预览**：从文件树打开这个 HTML。插件文件查看器会自动建/复用草稿并渲染真实数据；不要另调预览工具（没有 `cockpit_preview`）。
6. **改**：用户提修改就直接改同一个 HTML 文件，重新打开/刷新预览。
7. **改刷新频率 / 保持连接**：用户说「每分钟刷一次」→ `cockpit_update` 改 `refresh_interval_seconds`；说「打开后保持连接」→ `keep_connection=true`。默认保持连接是 false，不要主动打开。
8. **发布**：用户确认后 `cockpit_publish({ html_path, name?, description?, catalog?, template_id?, template_version?, artifact_id? })`。不带 `artifact_id` 是新建发布；带 `artifact_id` 是发新版本。
9. **分享**：用户明确指定主体后才 `cockpit_grant`；用户明确要外链时才 `cockpit_share`（create/list/update/revoke，
   打开需登录万相、只读、可设有效期/次数/吊销），绝不自动分享；删除必须先让用户确认，`cockpit_delete` 会再走一次插件审批。

## 五、HTML 合同

- 基于 `artifact_template_get` 返回的骨架写；只填 slot，不改运行时。
- 首屏 skeleton；每块数据独立处理 loading / 空 / 无权限 / 失败，不要因为一个接口失败整页白屏。
- 无权限的图表用骨架模板的「暂无权限 + 申请权限」，按钮调 `artifactApp.requestAccess(resourceRef)`；不在共享前做预检。
- 401 由运行时处理：自动向父页面要新 token 重试一次；仍 401 显示「登录已过期」，可用 `artifactApp.on('token:expired', fn)` 感知。
- 适配窄栏：`width:100%`、`height:100%`、CSS Grid、`clamp()` 字号。
- 中文标签；金额/百分比带单位和千分位。
- 不在 HTML 源码里出现 token、内网 IP、数据库名。
- 每个语义块带 data-provenance（见硬规则 10）；「问一问」开启时 head 带 aiCopilot meta（见硬规则 11）。
- 托管外部 BI（硬规则 12）：正文豁免 SDK 契约标记（window.artifactApp / ready() / data-slot），只有全幅 iframe 与三个 meta；不得注入任何自有视觉元素。

## 六、取数示例

```js
artifactApp.ready();

artifactApp.every(artifactApp.config.refreshIntervalSeconds * 1000, async () => {
  artifactApp.ui.loading(document.getElementById('trend'), '加载中…');
  try {
    const payload = await artifactApp.query({
      sources: [{ resourceRef: 'urn:dataops:resource:123', alias: 'sales' }],
      sql: 'SELECT month, SUM(amount) AS amount FROM sales GROUP BY month ORDER BY month',
      maxRows: 500,
      key: 'trend'
    });
    artifactApp.chart(document.getElementById('trend'), {
      xAxis: { type: 'category', data: payload.rows.map(row => row[0]) },
      yAxis: { type: 'value' },
      series: [{ type: 'line', data: payload.rows.map(row => row[1]) }]
    });
  } catch (error) {
    artifactApp.ui.error(document.getElementById('trend'), '取数失败：' + error.message);
  }
});
```

对应的图表容器块挂血缘（sql 与上面逐字一致）：

```html
<div id="trend" data-slot="charts" data-query-key="trend"
     data-provenance='{"resourceRef":"urn:dataops:resource:123","sql":"SELECT month, SUM(amount) AS amount FROM sales GROUP BY month ORDER BY month","aggKey":"amount","asOf":"2026-12-08T05:00:00Z","label":"月度销售额"}'></div>
```

## 七、模板清单怎么选

- 警务：警情态势 / 案件侦办 / 治安巡防 / 重点人员场所管控。
- 商业：经营大屏 / 通行运营 / 投资与项目 / 销售经营。
- 没有现成业务主题：`blank`。
- 视觉风格轴（与业务模板正交）：科技蓝黑 `tech-blue` / 淡雅白底 `elegant-white` / 红金 `red-gold` / 国风科技融合 `fusion`；用户没指定用默认 `tech-blue`。

按「用户打开这个驾驶舱想问的问题」选，不按图表类型选。

## 八、模板包：目录化 + 素材托管

从 v0.1.x 起，驾驶舱模板可以直接以**目录包**形式发布，素材不再必须内联进 HTML。

### 目录结构

```
<template-id>/
├── template.json     # { id, name, description?, catalog?, slots[], question?, theme? }
├── template.html     # 内联 CSS；素材用 asset://<逻辑名> 引用
└── assets/           # 可选
    ├── logo.png
    └── nanning.geojson
```

- **逻辑名 = 文件名去掉后缀**：`assets/logo.png` → `asset://logo`；
- 支持的类型：`.png .jpg .jpeg .webp .svg .json .geojson .woff2 .css .js .html`；
- 单文件 ≤ 32 MB，整包解压后 ≤ 100 MB，文件数 ≤ 200；
- **不要**在包里放 `node_modules`、隐藏文件或可执行文件。

### 为什么优先用素材而不是 base64

| 方式 | 体积 | 缓存 | 适用 |
| --- | --- | --- | --- |
| base64 内联 | 每份驾驶舱都背全部图片 | 无 | 单文件分发（离线发出去） |
| `asset://` + assets/ | HTML 只有几十 KB | `immutable` 长缓存、多应用共享 | 平台内正常浏览 |

**默认用 `asset://`**；只有明确要「导出一个能离线打开的 HTML」时才依赖导出时的内联。

### 发布流程

1. 在 workspace 里建好 `<template-id>/` 目录（template.json + template.html + assets/）；
2. 调工具 `artifact_template_publish({ directory: '<template-id>' })`；
3. 服务端会：解 zip → 校验（路径穿越/体积/后缀/SVG 脚本）→ 素材按内容寻址落盘 → 建模板版本；
4. 之后用 `artifact_app_create` / `artifact_app_publish` 引用该 `template_id` 建应用。

### 素材解析顺序（渲染时）

```
应用版本 own  →  模板 assets/（按 templateId）  →  shared
```

- 应用想换一张图，把同名素材挂到应用版本即可覆盖，其他继续沿用模板的；
- 模板升级不会自动改变已建应用（应用版本冻结模板版本号），要同步得显式调
  `artifact_app_upgrade_template`。

### 导出

| 模式 | 产物 | 用途 |
| --- | --- | --- |
| `inline` | 单 HTML（素材 + runtime + ECharts 全内联） | 邮件/网盘/离线 |
| `external` | zip（index.html + assets/） | 部署到静态服务器 |
