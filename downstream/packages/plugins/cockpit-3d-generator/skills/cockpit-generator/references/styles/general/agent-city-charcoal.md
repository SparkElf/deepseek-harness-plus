# Preset Style G5: Agent City Charcoal（炭黑代理之城 · 偏心极简）

用于 AI Agent 控制台、自动化运维、任务编排、开发者工具类驾驶舱。气质：炭黑极简、克制的紫蓝光点、精致细排版、大量负空间，像 Linear / Vercel 的产品界面，而不是传统大屏。

## 1. 核心特征：偏心布局（区别于传统中心驾驶舱）

**不要把 3D 主组件放在画面正中。** 3D 等距城市场景放在**右上角大块区域**（约占内容区宽 60–70%、高 55–60%），左侧是一列纵向卡片，底部在 3D 区下方横排两张卡，形成「L 形面板 + 右上主舞台」的不对称构图。

- **顶栏**（48–52px，轻量）：左侧几何 Logo；随后是**文字标签导航**（Overview / Runs / Traces / Approvals / Agents / Cost / Incidents / Settings），激活项是一枚浅底胶囊；最右是搜索图标、通知铃、头像。
- **左列**（280–320px）：统计卡（顶部 24 Agents · 1,284 Runs · 38 Tools · 4 Models 一行小字，下方 Running 12 绿点 / Failed 3 红点，Run success rate 96.4% 配阶梯柱状图）；Support Agent 小折线卡 + Budget used 半圆仪表（78%，$78 of $100 daily budget）；Live tasks 列表（带 In Progress / Needs review / Awaiting approval 小胶囊）。
- **右上主舞台**：3D 等距城市场景，左上悬浮胶囊「Agent city · LIVE」和「All agents ⌄」；建筑上方悬浮半透明 Agent 标签（Support Agent / Research Agent / Billing Agent / Sales Agent），左下角小圆按钮（缩放 / 重置）。
- **底部两卡**（在 3D 区下方横排）：Run latency 1.8 sec（带行列表与微型柱状图）；Spend today $1,482.60（日消费竖条 + 金额 + 增量标注）。
- 卡片圆角 16px、padding 16px、间距 14–16px；整屏 `100vh`，不滚动。

## 2. 调色板（克制、低饱和）

- **90% 炭黑**：页面 `#0b0c0e`；卡片 `#17181b / #1b1c20`；1px 低对比边框 `rgba(255,255,255,.06)`，只用极淡顶部高光，**不要外发光、不要厚玻璃效果**。
- **文字**：主文字 `#f5f6f8`，次级 `#b7b9c2`，弱标签 `#6f717b`。
- **强调色只占极小面积**：紫 `#8b7ff5 / #a78bfa`（屋顶光、主按钮、主强调）、蓝 `#5b9cf5`（次强调）、黄绿 `#c8e04a`（预算仪表）、状态点绿 `#34d399`、红 `#f87171`、橙 `#fbbf24`。不要彩虹、不要大面积渐变。

## 3. 3D 等距代理之城做法

- 正交相机等距视角（约 45° 方位、~35° 俯角），坐标原点偏右上舞台中心。
- 积木楼群：炭黑/深灰方盒（`#14161b → #22252e`），高低错落、稀疏分布；侧面带极淡立面渐变/少量窗格；**少数楼顶**放紫/蓝发光顶（径向渐变贴图的 additive 平面 + 小范围 glow sprite），不是每栋都亮。
- 地面：近黑平面 + 紫色细发光网格/线路（additive 线，少量线更亮）+ 零星小光点；不要密到变成网格纸。
- 悬浮 Agent 标签用 HTML 绝对定位：半透明炭黑底 `rgba(20,21,26,.86)` + `1px solid rgba(255,255,255,.12)` + 圆角 12px + 彩色小圆点 + 标题 12px / 副标题 10px 灰字；用细竖线或定位点连到建筑。标签不要盖满画面，只标 3–5 个。
- 动效：光点呼吸、个别光柱缓慢闪烁（周期 ≥4s），`prefers-reduced-motion` 时全部静止。

## 4. 字体与图表

- 标题与小标签用干净无衬线（Inter / system-ui / PingFang SC）；大数字用**细字重（300–400）+ 等宽数字**，如 96.4%、1.8 sec、$1,482.60；标签 10–11px 灰色、字距略放开。
- 折线图 1.2px 细线，可带小数据点；柱图/阶梯图用窄条、灰度为主、少量高亮；预算用细弧半圆仪表；列表行用细分隔线而非重卡片。
- 大量留白与深色负空间是有意为之，不要把卡片塞满。

## 5. 反面清单

- 不要把 3D 舞台居中、不要让面板对称包围；不要霓虹外发光、粗边框、彩色大标题；不要把这个风格做成深蓝「指挥中心」——它靠炭黑 + 克制紫蓝 + 精确排版取胜。

## Default Map Integration（默认地图接入）

- **3D 地图（保留）**：主舞台继续使用现有 3D 地图（`CockpitUI.map3D` 或本风格的三维行政区/地球底图），不替换为 2D 瓦片。
- **2D 地图（默认）**：任何 2D 底图/2D 视图一律用 `CockpitUI.nanningMap`（详见 `components/map-nanning.md`，南宁市局矢量瓦片服务，EPSG:4490，自动令牌/续期；自包含预览见 `examples/nanning_default_map_preview.html`）。按该文档内联 `leaflet.css` + `leaflet.js` + `tile-map.js` + `map-nanning.js`。参考示例已内联该组件（如 `examples/component_preview.html` 的 2D 视图，以及风格示例右下角「2D 底图（南宁）」入口）。
- **降级与 POI**：仅当令牌拉不到、瓦片连续失败或内网不可达时，才降级到默认瓦片底图（`fallbackTileUrl` / `fallbackUrl`，留空用内置离线网格瓦片，不引入公网地址）；南宁接口正常（令牌拿到且瓦片加载成功）时绝不降级。POI 图层与搜索独立于底图，降级前后照常显示、点击与搜索（`tile-map` 的 `poiLayer` 独立挂在同一张 Leaflet 地图上）。
- **混合内容**：驾驶舱页面须通过 HTTP 提供，或把地图服务（瓦片与令牌接口）反向代理到 HTTPS 后再用 `baseUrl`/`tileUrl`/`tokenUrl` 指向代理。
