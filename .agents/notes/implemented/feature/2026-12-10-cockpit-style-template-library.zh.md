# Agent Note：驾驶舱风格模板库与文档声明式主题

Status: implemented

[English](2026-12-10-cockpit-style-template-library.md) | 中文

## 问题

artifact-app 查看器把一种深色视觉写死在三处：注入每个渲染文档的宿主主题重置（`:root{color-scheme:dark}` 加 `#060a14` 底色）、侧栏查看器的运行时配置载荷（`theme: 'dark'`）、分享壳的配置与 CSS。浅色底驾驶舱——政务办公投屏与领导驾驶舱的主流风格——无法忠实渲染：注入的重置会盖掉它的 body 背景，运行时还会把 `data-artifact-theme="dark"` 盖在任何静态声明之上。

插件也没有自己的视觉起点。业务模板存放在 DataOps 后端、需要工作区凭证；一个点名视觉风格（科技蓝黑 / 淡雅白底 / 红金 / 国风科技融合）而非业务主题的生成请求无从选择，而调研过的开源大屏库无法整套照搬（许可未声明、会员素材、地图合规）。

## 决策

插件在 `templates/<style>/` 内置四套自包含风格骨架（`index.html` + `manifest.json`）：`tech-blue`（深色，默认）、`elegant-white`（浅色）、`red-gold`（深色）、`fusion`（浅色，宣纸白 + 墨青 + 数据光效）。四套共享逐字节一致的布局栅格（页头 + 4 KPI 卡 + 中列跨两行的三列两行栅格 + 页脚）与演示脚本；只有 CSS token 层与装饰不同。一条测试钉住四份文件的栅格与脚本一致性。

驾驶舱文档用 `<meta name="artifact-app-theme" content="dark|light">` 声明主题；静态 `<html data-artifact-theme>` 属性是兜底。`cockpitDocumentTheme()` 先读 meta、再读属性、两者皆无时为 dark。`injectCockpitRuntime()` 接受可选 `theme`，缺省解析文档声明，在两套主题重置中选择；深色重置与先前写死的字节一致，未声明文档渲染不变。渲染路由、分享渲染路由、分享壳配置/CSS、侧栏查看器配置载荷都跟随文档主题。查看器在发送时从同源 iframe 文档读取声明；运行时按 token 幂等接受配置，而注入的运行时脚本位于 head 中 meta 之后，因此首条被接受的配置总携带正确主题。

选择入口：`GET /dsh-artifact-app/styles` 列出 manifest（本地文件，不调 DataOps），`GET /dsh-artifact-app/render/style/<id>` 让骨架走同一套合同校验与注入，`artifact_style_list` / `artifact_style_get` 把库暴露给模型，侧栏 tab 新增「风格模板」分区（预览 + 以 `style` 引用种类添加到对话），制作技能把视觉场景映射到风格，用户未点名时用 `defaultStyle`（Config，默认 `tech-blue`）。配置点名了包内不存在的风格时，`resolveDefaultStyle` 在 styles 路由与列表工具处大声失败。

许可门禁：`manifest.license` 必填且非空；`readCockpitStyleManifest` 拒绝缺失许可的 manifest。内置素材全部自绘（CSS / 内联 SVG，MIT）；只参考公开调研谱系的配色与布局范式，不复制任何第三方代码，不内置地图——manifest 与 README 声明地图必须用合规源（天地图 / 民政部 geojson）并标注审图号。风格 id 是先校验后读盘的 slug；风格 id 不是 DataOps `template_id`，不得当作后者传递。

## 考虑过的替代方案

把风格发布为 DataOps 后端模板可以复用现有模板列表/渲染链路，但静态包内容却要后端部署与凭证，且调研的风格谱系是与业务模板正交的视觉轴。内置让库随插件版本化、无 DataOps 也可读。

照搬开源大屏模板（MTrun Apache-2.0、CQUT MIT）交付更快，但 vendored DataV/ECharts 素材自带许可与维护面，党建红示例 2021 年起停更。自绘骨架只参考配色/布局范式，许可故事只有一行 MIT。

渲染 URL 上的 theme 查询参数能让查看器不读文档就选主题，但会分裂权威：同一份存储 HTML 因调用者不同而渲染不同，导出/分享链路也要铺同一套参数。文档声明让唯一权威随 HTML 字节走。

改 DataOps 运行时让它尊重静态主题属性被否决：运行时归后端所有，宿主已经控制它消费的配置载荷。

## 后果

存量驾驶舱渲染逐字节不变（深色重置未动，未声明文档解析为 dark）。浅色驾驶舱获得忠实的重置、壳与运行时属性；分享壳的 copilot 浮层仍用深色兜底别名 token，是此处未动的既有限制。包把 `templates/` 列入 npm files，库随安装后的插件走；四份文件约增 64 KB。栅格一致性测试让风格间布局漂移成为测试失败而非视觉惊吓。库是带静态演示数据的起点骨架：生成必须把演示块替换为真实取数并按制作硬规则 10 挂块血缘属性，技能如此写明。

## 相关

风格谱系、许可结论与地图合规风险来自 2026-12-10 政务驾驶舱开源调研（操作者工作区的 `reports/gov-cockpit-oss-research.md`，非仓库文件）。
