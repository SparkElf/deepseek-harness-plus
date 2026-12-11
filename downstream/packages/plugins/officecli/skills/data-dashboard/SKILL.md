---
name: data-dashboard
summary: 数据报告的可选 HTML 单页导出（默认询问，偏好开启自动附加）
description: "Optional HTML export of a genui data report: one self-contained-or-CDN single-file HTML page, freely composed by the AI from the data (bento grid + gradient glow + interactive ECharts + attribution evidence chips + detail sparklines + risk cards + method & limits footer). NOT a default output of data analysis and NOT a resident dashboard skill. Use ONLY when (a) the user explicitly asks for an HTML report/page — trigger on: 'HTML 报告', 'HTML 看板', 'HTML 数据看板', '单页报告', '网页版报告', 'html report', 'html dashboard', 'export report as html', 'beautiful html page' — or (b) the host data-report preference prompt directs it: setting 「默认启用 HTML 数据看板汇报」 OFF (default) = end data-analysis answers with one short offer question and generate only after the user agrees; ON = attach the HTML report automatically alongside the in-chat answer. Assets come from a pinned tri-state supply (personal CDN / team proxy / offline inline) via scripts/resolve-assets.mjs; never bundle big libraries into the skill. 万相品牌：主色 #2563EB、中文微软雅黑、白底为主、蓝色只做高亮。"
---

# Data Dashboard · 可选 HTML 导出（genui 报告的导出形态）

数据类任务的**主汇报永远是对话内的 genui 回答**；本技能只负责它的可选导出形态——一份 AI 按数据自由排版的单页 HTML 图文并茂报告。不是固定 slide 模板，不是常驻看板技能，默认不触发。

## 1. 触发与交互（先读这段）

| 偏好状态 | 行为 |
|---|---|
| 用户显式要求 HTML 报告 | 直接生成，无需询问 |
| 「默认启用 HTML 数据看板汇报」= 关（默认） | 数据类任务回答**末尾附一句简短询问**（是否生成 HTML 美观单页报告）；用户同意后才调用本技能。纯文档/编码/闲聊任务不问 |
| 「默认启用 HTML 数据看板汇报」= 开 | 数据类任务在 genui 汇报之外**自动附加** HTML 单文件报告并给出路径，不再询问 |

- 偏好开关在 设置 → Office 报告；host 会把当前偏好注入会话提示词，以注入文本为准。
- 询问只问一次、一句话；用户拒绝或跳过即止，不追问、不擅自生成。
- HTML 报告是**补充**，绝不替代对话内回答；对话内结论与 HTML 内容必须同源同数。

## 2. 工作流

1. **先完成数据分析与 genui 汇报**（结论、图表、归因都在对话内成立）。
2. 按上表决定生成与否。生成时**按数据自由排版**：数据形态决定版式（时序→走势 bento；对照→条形/雷达；构成→环图；明细→表格+sparkline），不套固定模板。
3. 写 HTML 源文件（如 `reports/<name>.html`），第三方库一律用 **vendor 标记占位**（§4），不手写 CDN 地址、不内联大库。
4. 跑资产生成器解析三态供给：
   ```bash
   node <本技能目录>/scripts/resolve-assets.mjs reports/<name>.html --mode auto
   # 团队内网：--mode team --team-origin http://<门户origin>
   # 离线/分享：--mode offline（可加 --team-origin 优先走内网源）
   # 保留源文件另存：--out reports/<name>.final.html
   ```
   `<本技能目录>` 即技能 catalog 给出的 resourceBase 目录（`officecli load_skill data-dashboard` 返回本文件，同目录含 `scripts/` 与 `references/`）。
5. **QA 门禁**（§5）全过才算完成。
6. 交付：`present` HTML 文件 + 回答中给出路径；一句话说明形态（在线引用/自包含）与数据口径。

## 3. HTML 形态要求（自由排版，但这些要素必须有）

参考解剖：`references/html-report-anatomy.md`（从已验证样例提炼的版式、token、sparkline/ECharts/reveal 模式）。本机已验证样例：`/root/projects/reports/a-share-weekly-insight-20261204.html`。

- **单页单文件**：一个 `.html` 交付物；CSS 内联 `<style>`；业务 JS 内联 `<script>`；第三方库按 §4 三态供给。
- **bento 网格**：hero（渐变 lead 卡 + KPI 卡组）→ 不等宽 bento 图表面板（2fr:1fr / 1fr:1fr:1fr）→ 洞察 → 明细 → 风险 → footer；`max-width` 居中，≤900px 折单列。
- **渐变光晕默认纯 CSS**：`linear-gradient` hero、conic/`@property` 旋转流光、aurora 光晕、shimmer 按需；0 依赖。群集/流体光效才按需引 three（§4），自写 boids/shader 优先。
- **ECharts 交互图表**：tooltip/legend/resize 必须可用；每图有标题+副标题（口径/单位）；系列≤3、单一主色+一个强调色；涨跌语义色 绿 `#16A34A` / 红 `#DC2626`。
- **归因证据**：每条洞察卡带证据 chip（`证据：…` 给出可复核的数字/来源）；引用外部资料给链接；无证据的推断标注「推断」。
- **明细 sparkline**：明细表每行内联 SVG polyline（90×26 viewBox，min-max 归一化），仅时序数据有意义；截面数据不画 sparkline。
- **风险与观察点**：风险卡组 + 进度条（`.bar>i` 宽度=程度），每条给参照数字。
- **方法局限 footer**：数据来源、口径/单位、样本限制、免责声明、生成日期；这是报告可信度的一部分，不可省。
- **万相品牌 token**：`--brand:#2563EB; --deep:#1D4ED8; --light:#EFF4FF; --ink:#1F2937; --mut:#4B5563; --bg:#F5F7FB; --card:#fff; --line:#E6EBF2; --up:#16A34A; --down:#DC2626; --purple:#7C3AED`；中文「微软雅黑」、数字 `tabular-nums`；白底为主，蓝色只做高亮/强调，禁止彩虹配色与大面积蓝底。
- **动效克制**：`.reveal` + IntersectionObserver 入场即可；GSAP 仅在复杂编排时按需引入。Reveal.js/slide 形态只是可选演讲模式，不是默认。
- 数字与对话内回答**同源同数**：HTML 里每个 KPI/图表数据都来自同一份分析结果，禁止另算一套。

## 4. 资产三态供给（pinned，技能不 bundling 大库）

库清单（各一类一个，版本 pin 死在生成器里）：

| 库 | 版本 | 用途 | vendor 标记 |
|---|---|---|---|
| ECharts full | 5.5.0 | 交互图表 | `<script data-vendor="echarts"></script>` |
| marked | 12.0.2 | markdown 渲染（按需） | `<script data-vendor="marked"></script>` |
| KaTeX | 0.16.10 | 公式（按需） | `<script data-vendor="katex"></script>` + `<link data-vendor="katex-css" rel="stylesheet">` |
| GSAP + ScrollTrigger | 3.12.5 | 复杂动效（按需） | `<script data-vendor="gsap"></script>` + `<script data-vendor="gsap-scrolltrigger"></script>` |
| three.js | 0.165.0 | 3D/群集/流体（按需，ESM） | `<script type="importmap" data-vendor="three-importmap"></script>`，业务代码 `<script type="module">` 里 `import * as THREE from 'three'` |

三态（生成器 `--mode`）：

| 态 | 资产源 | 报告形态 |
|---|---|---|
| `personal`（个人版·在线） | jsdelivr pinned URL | 引 URL，文件 ~50KB |
| `team`（团队版·内网） | 万相静态代理 `/static/vendor/<lib>@<ver>/<file>`，manifest 供 SRI | 引代理 URL + `integrity`，~50KB |
| `offline`（离线/内网离线/分享） | 生成时从对应源 fetch 后 inline（KaTeX woff2 字体转 data URL；three 走 importmap data URL） | 自包含单文件 |
| `auto`（默认） | 给了 `--team-origin` 且 manifest 探测成功→team；否则→personal | 同上 |

规则：
- **只写标记，不写地址**：源文件里第三方库一律 `data-vendor` 占位，地址/SRI/inline 全部由生成器落盘；重复运行幂等。
- 团队 manifest 合同：`GET <origin>/api/static/vendor/manifest`（schemaVersion=1，libs→files→{bytes,sha256,integrity}）；探测 200 且所需库齐全才用团队源。
- 按需引库：没有公式不引 KaTeX，没有复杂动效不引 GSAP，没有 3D 不引 three；光效默认纯 CSS。
- 离线态 fetch 失败即报错退出，**不产出残缺报告**；无网环境先在有网环境生成 offline 版再带入。
- 生成器输出 JSON 摘要（mode/resolved/warnings/bytes），把它当作资产门禁证据保留。

## 5. QA 门禁（REQUIRED — 全过才交付）

**假设报告有问题，你的任务是找出来。** 用 ego-browser 打开产物实测（浏览器任务默认 ego-browser，先读该技能）：

1. **渲染门禁**：页面打开无 console error / pageerror；每个 ECharts 容器有可见图形（截图确认，不是「初始化了」）；sparkline 表格行行有走势；reveal 入场后内容可见。
2. **资产门禁**：按生成器摘要核对——personal/team 态每个标记都解析成 URL（team 态带 integrity）；offline 态断网打开仍完整渲染（自包含，无外部请求）。
3. **数据门禁**：抽查 ≥3 个 KPI/图表数值与对话内回答一致；证据 chip 的数字可复核；footer 口径/来源/局限齐全。
4. **品牌门禁**：白底为主、主色 #2563EB、中文微软雅黑、无彩虹配色、无大面积蓝底；≤900px 视口折单列不破版。
5. **交互门禁**：tooltip/legend/锚点导航可用；窗口 resize 图表自适应。

任何一条失败：修源文件→重跑生成器→重测。截图存 gitignored `docs/evidence/.local/`。

## 6. 交付

- `present` 最终 HTML（offline 态交付自包含版；在线态交付引用版并说明需要网络/内网）。
- 回答里给文件路径 + 一句话形态说明；不重复粘贴报告全文。
- 用户只要对话内回答时，不产出文件。
