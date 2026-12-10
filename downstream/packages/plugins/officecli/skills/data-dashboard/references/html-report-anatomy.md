# HTML 数据报告解剖（已验证样例提炼）

来源样例：`/root/projects/reports/a-share-weekly-insight-20261204.html`（本机已验证，offline 自包含形态，ECharts inline）。本文是版式与模式参考，**不是模板**——按数据自由排版，要素齐备即可。

## 1. 品牌 token（直接复用）

```css
:root{--brand:#2563EB;--deep:#1D4ED8;--light:#EFF4FF;--ink:#1F2937;--mut:#4B5563;--bg:#F5F7FB;--card:#fff;--line:#E6EBF2;--up:#16A34A;--down:#DC2626;--purple:#7C3AED;}
*{box-sizing:border-box;margin:0;padding:0;}
body{font-family:"Microsoft YaHei","微软雅黑","Segoe UI",sans-serif;background:var(--bg);color:var(--ink);line-height:1.7;}
.num,td.num,.big,.kpi .v{font-variant-numeric:tabular-nums;}
```

## 2. 页面骨架（自上而下）

```
header（sticky，毛玻璃）: logo 渐变方块 + h1 + 锚点 nav（走势/归因/明细/风险）+ 期次 chip
main（max-width:1180px 居中）
  .hero（grid 1.4fr:1fr）
    .lead  渐变卡（135deg deep→brand→purple）: eyebrow 小标 + .big 核心数字(52px)+涨跌 span + 一句话论点
    .kpis  2×2 KPI 卡: .l 标签(12px mut) / .v 数值(22px bold) / .d 涨跌(pos/neg)
  .bento（grid 2fr:1fr）: .panel 图表面板（h3 标题 + .sub 口径副标题 + .chart 容器 300px）
  .bento3（grid 1fr:1fr:1fr）: 三个对照面板
  h2.sec#insight（左侧 6px brand 竖条）+ .ins 洞察卡组（2 列）
  h2.sec#detail + 明细表（th brand 底白字、斑马纹、数字右对齐、走势列 sparkline）
  h2.sec#risk + .risk 风险卡组（3 列，h4 红色标题 + .bar 进度条 + 参照数字）
  footer: 数据来源 · 口径/单位 · 样本限制 · 免责声明 · 生成日期
```

关键样式：

```css
.panel{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px 20px;}
.hero .lead{background:linear-gradient(135deg,var(--deep),var(--brand) 60%,var(--purple));color:#fff;border-radius:18px;padding:30px 32px;}
.ins .card{border-left:5px solid var(--brand);} .ins .card.warn{border-left-color:var(--down);}
.ins .chip{display:inline-block;margin-top:8px;font-size:11px;background:var(--light);color:var(--deep);border-radius:999px;padding:2px 10px;}
.bar{height:8px;border-radius:999px;background:var(--line);overflow:hidden;}
.bar i{display:block;height:100%;background:linear-gradient(90deg,var(--brand),var(--purple));}
@media(max-width:900px){.hero,.bento,.bento3,.ins,.risk{grid-template-columns:1fr;}}
```

光晕升级（纯 CSS，按需）：conic-gradient + `@property --angle` 旋转流光边框、radial-gradient aurora 背景光斑、shimmer 扫光。默认渐变 hero 已够，不要为光效引库。

## 3. 归因证据 chip

每条洞察 = 编号标题 + 论证段落 + `<span class="chip">证据：…</span>`。证据必须是可复核的数字或来源（如「周五量/周四量 = 1.22×」「相对强弱差 7.79pct」），外部资料给链接；推断性结论标注「推断」。警示类洞察用 `.card.warn`。

## 4. 明细 sparkline（内联 SVG，0 依赖）

仅时序行有意义。90×26 viewBox，min-max 归一化到 y∈[2,24]（首尾留白），x 等分：

```
y_i = 2 + (max - v_i) / (max - min) * 22      （max==min 时取中线 13）
x_i = i / (n - 1) * 90
```

```html
<svg width="90" height="26" viewBox="0 0 90 26"><polyline points="0,2 22.5,10.4 45,4.7 67.5,6.1 90,24" fill="none" stroke="#DC2626" stroke-width="2" stroke-linecap="round"/></svg>
```

stroke 用涨跌语义色（周涨 `--up` / 周跌 `--down`）；无时序数据的行放 `<span class="muted">—</span>`。

## 5. ECharts 模式

```js
const charts=[];
function mk(id,opt){const el=document.getElementById(id);if(!el)return;const c=echarts.init(el);c.setOption(opt);charts.push(c);}
const axis={axisLine:{lineStyle:{color:'#E6EBF2'}},axisLabel:{color:'#4B5563'},splitLine:{lineStyle:{color:'#EFF4FF'}}};
// 每图：tooltip trigger axis/item + 明确 series.name + 语义色 itemStyle；柱图 borderRadius、markLine 均值线按需
window.addEventListener('resize',()=>charts.forEach(c=>c.resize()));
```

- 系列色板：`['#2563EB','#7C3AED','#DC2626']`，单图≤3 系列。
- 归一化对照走势：基期=100，yAxis min/max 收窄到数据范围附近。
- 涨跌条形：正值 `#16A34A`、负值 `#DC2626`，label formatter 补 `+` 号。
- 构成用 doughnut（radius ['52%','74%']），不用 pie。

## 6. reveal 入场（IntersectionObserver）

```css
.reveal{opacity:0;transform:translateY(14px);transition:all .6s ease;}
.reveal.on{opacity:1;transform:none;}
```

```js
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('on');io.unobserve(e.target);}}),{threshold:.12});
document.querySelectorAll('.reveal').forEach(el=>io.observe(el));
```

GSAP/ScrollTrigger 仅在多段复杂编排时按需引入（vendor 标记见 SKILL.md §4）。

## 7. footer 方法局限（不可省）

一行说清：数据来源与标的代码 · 基期/口径/单位 · 样本限制（如「仅 5 交易日样本、个股未复权」）· 结论边界（如「技术面/量价结构分析，不构成投资建议」）· 品牌与生成日期。
