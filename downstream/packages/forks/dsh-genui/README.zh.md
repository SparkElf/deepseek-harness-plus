# GenUI for DeepSeek Harness

[English](README.md) | 中文

<div align="center">

<img src="./assets/genui-logo.svg" width="380" alt="GenUI for DeepSeek Harness">

<p align="center">
  <strong>为 DeepSeek Harness (DSH) 赋予原生交互式界面</strong><br>
  文字回答依旧完整，富交互组件即刻上线。
</p>

[![npm version](https://img.shields.io/npm/v/@sparkelf/dsh-genui.svg?style=flat-square&color=3B82F6)](https://www.npmjs.com/package/@sparkelf/dsh-genui)
[![DSH Compatibility](https://img.shields.io/badge/DSH-Web%20compatibility-10B981?style=flat-square)](.github/workflows/compatibility.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg?style=flat-square)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Topic: dsh-plugin](https://img.shields.io/badge/ecosystem-dsh--plugin-purple?style=flat-square)](https://github.com/topics/dsh-plugin)

<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <a href="https://omdsh-dev.github.io/dsh-genui/"><strong>🌐 在线产品站</strong></a> · 
  <a href="#-real-interface-showcase"><strong>🎬 界面演示</strong></a> ·
  <a href="#-quick-start"><strong>🚀 快速开始</strong></a> ·
  <a href="#-capability-matrix"><strong>🧩 核心特性</strong></a> ·
  <a href="./SKILL.md"><strong>📖 组件语法 (SKILL.md)</strong></a>
</p>

</div>

---

GenUI 将大模型的文本回答无缝升级为**安全、可交互的原生 DSH 界面**。

> [!IMPORTANT]
> 安装 GenUI 时请使用完整 npm 包名 **`@sparkelf/dsh-genui`**。安装步骤见[快速开始](#-quick-start)。

例如当你询问「这个月订单表现如何？」，模型给出的回答不再只是一串文字，而是边打字边在正文中展开一张**可排序的数据面板**、一段**内嵌音视频**、一个**可拖拽调参的函数图像**、一组**即时判卷的测验**，或是一个**常驻的会话工作区**——文本与 UI 和谐共存，浑然一体。

---

<a id="-real-interface-showcase"></a>
## 🎬 真实界面预览

> [!NOTE]
> **真实截图与录屏：** 以下界面素材均直接截取自 DSH 真实对话环境中的渲染结果，无任何概念样机或预渲染伪造。

### 40 秒完整体验

<div align="center">

https://github.com/user-attachments/assets/f5db33ec-7471-4d4a-a85b-79c9962ab4ef

<p align="center">
  <a href="./assets/demo.mp4"><img src="/root/.dsh/backups/evidence-archive-20261208/master-tree/downstream/packages/forks/dsh-genui/assets/demo-thumb.png" width="88%" alt="dsh-genui 完整演示录屏封面"></a>
  <br><em>（若 GitHub 视频播放器加载较慢，点击封面即可直接下载查看 <a href="./assets/demo.mp4">原始 MP4</a>；四幕测试提示词详见 <a href="./demo-prompts.md">demo-prompts.md</a>）</em>
</p>

</div>

### 回答中的三类典型输出

| 1. 监控面板：回答即仪表盘 | 2. 探索绘图：本地即时重绘 | 3. 结构排版：构建工作界面 |
| :--- | :--- | :--- |
| ![监控面板](./assets/showcase-panel.png) | ![函数图](./assets/showcase-plot.png) | ![排版与卡片](./assets/showcase.png) |
| **数据洞察：** 指标卡（Eyebrow）、可筛选可钻取的服务表、分组合计与 Spark/Ring 单元格直接内嵌在回答中。 | **即时交互：** `plot` 绘制数学曲线；拖动参数滑块在浏览器端实时重绘，零模型往返延迟。 | **层级工作区：** 标题引言、指标卡片、环形进度与章节分隔线，由模型声明式灵活编排。 |

---

## ✨ 对比：装之前 vs 装之后

| 场景 | 传统纯文本回答 | 安装 dsh-genui 之后 |
| :--- | :--- | :--- |
| **业务监控** | “本月收入 ¥128,430，环比 +12.4%，转化率稍有下滑……” | 一行文字分析 + 紧贴正文的**收入/订单/转化率指标卡**、**动态趋势图**与**进度条**。 |
| **数据筛选** | 必须再发送一段提问要求模型重新生成表格。 | 表格自带**本地点击排序**与**实时过滤框**，无需重新请求模型。 |
| **深入探索** | 想要调整参数看趋势，必须反复调用模型对话。 | 拖动参数滑块，函数曲线在前端**毫秒级重绘**，带播放动画演示。 |
| **后续操作** | 复制文本自己另找工具处理。 | 面板自带「刷新」「切换视图」按钮，点击通过 **Action 闭环**驱动模型执行下一步。 |

---

<a id="-quick-start"></a>
## 🚀 快速开始

### 1. 环境准备

安装前请确认满足以下条件：
- **DSH 兼容性**：安装包在真实 Web 回放会话中，针对从 `0.2.0-rc.1` 到 `0.3.0-rc.2` 的 25 个 npm 精确宿主版本完成验收。**例外：原版 `0.2.3-alpha.1` 不受支持**：它[在加载插件前就无法启动](https://github.com/deepseek-ai/deepseek-harness/discussions/14062)，请升级到 `0.2.3-alpha.2` 或更高版本。Web 矩阵使用 Node.js 24.22.3，不对原生 Desktop 构建做认证。
- **pnpm 处于 PATH 中**：`dsh plugin` 底层依赖 pnpm。如尚未安装，请执行 `corepack enable` 或 `npm i -g pnpm`，之后**重新打开终端**，确认 `pnpm -v` 可正常输出。

### 2. 一键安装与激活

在终端中执行以下命令（一键全自动拉取依赖）：

```sh
# Public npm package (works without an npm account)
dsh plugin --profile web add @sparkelf/dsh-genui
```

> [!TIP]
> **仅作为依赖引入？** 若仅作为 Node 项目依赖引入而不注入 DSH 宿主，执行 `npm install @sparkelf/dsh-genui` 即可。

### 3. 60 秒验证

1. 重启 DSH web 服务，并在浏览器中执行**硬刷新**（`Cmd + Shift + R` 或 `Ctrl + F5`）。
2. 在 DSH 中开启一个**新会话**，发送以下指令：
   ```text
   Use dsh-ui to draw a stats dashboard with a sortable service table.
   ```
3. **预期效果**：回答中的代码块将实时转变为精美的交互式仪表盘，而非原样文本。
4. **控制台激活检测**：打开浏览器开发者工具 Console，若看到输出 `[genui] client active; fence-channel=dom`，说明客户端已成功激活。

---

> [!WARNING]
> ### ⚠️ 安装避坑指南
>
> 1. **切勿使用 `link:` 安装刚 git clone 的目录**：
>    纯 `link:` 不会自动安装 Mermaid、Three.js、React 等对等依赖，导致前端渲染报错。日常使用请走 npm 安装；仅本地源码开发时才使用 link（见[开发者指南](#-developer-guide)）。
> 2. **从旧包名 `@omdsh-dev` 迁移**：
>    若在 v0.9.2 之前使用过 GitHub 源或旧组织名安装，请执行：
>    ```sh
>    dsh plugin --profile web remove @omdsh-dev/dsh-genui
>    dsh plugin --profile web add @sparkelf/dsh-genui
>    ```

---

<a id="-capability-matrix"></a>
## 🧩 核心能力全景

`dsh-genui` 的所有组件与交互受严格的白名单规范约束，兼顾丰富表现力与高安全性。完整字段定义见 [SKILL.md](./SKILL.md)。

```
dsh-genui Capabilities
├── 🌊 1. Streaming & Realtime Mounting
├── 🎨 2. 30+ Component Ecosystem
├── ⚡ 3. Local-First Responsiveness
├── 🔄 4. Bidirectional Action Event Loop
├── 📌 5. Persistent Session Workspace & Templates
└── 🛡️ 6. Sandboxing, Guards & Self-Healing
```

### 1. 🌊 边流边渲染 (Streaming UI)
- **回答即界面**：组件内嵌在回复正文中，跟随模型 Token 流式吐出，边生成边即时挂载，**无需等待整段回复输出完毕**。
- **零破坏降级**：若未安装或禁用插件，`dsh-ui` 围栏将退回为优雅的 Markdown 代码块，绝不破坏会话内容。

### 2. 🎨 30+ 丰富组件生态 (Components Matrix)
- **自由展示区（`visual`）**：模型可以直接在回答里排版票券、预览界面、绘制示意图或搭建小型交互工具。每个 visual 承载一段自包含 HTML 片段，内联 CSS、SVG 与可选 JavaScript。
  - 组件合集中的海报编辑器支持修改标题、切换配色与图案、调整线条密度并预览效果。[组件合集](https://omdsh-dev.github.io/dsh-genui/anthology.html) · [原型源码](src/client/examples/poster-studio.ts)
- **展示与排版**：包含指标卡（`stat`，支持 Hero 超大字号与微趋势线 Sparkline）、表格（`table`）、时间线（`timeline`）、代码对比（`diff`）、步骤条（`steps`）、文件树（`file-tree`，支持点击展开折叠）、提示卡（`callout`）、徽章（`badge`）等。
- **内容字号**：卡片字号会随宿主「设置 → 外观 → 内容字号」增大；宿主设置为 17px 或更小时保留各组件原有字号。独立导出的 HTML 保留原有字号。
- **高级表格**：
  - 点击表头**纯本地排序**（升序/降序/还原，支持千分位、百分比、货币及万/亿数值感知）；
  - 单元格支持 `bar` 进度条、`ring` 环形、`spark` 趋势线，带正负符号数值自动着色；
  - 一键支持数据导出（复制 Markdown / CSV）与即时文本过滤（Filter）。
- **ECharts 深度集成 (`echart`)**：
  - **预设简写模式**（`preset`）：支持 `bar`、`line`、`area`、`pie`、`scatter`、`radar`、`gauge`、`funnel`、`treemap`、`sankey`、`graph`、`heatmap`、`bigline`、`wordCloud` 等数十种图形，配色自动匹配 DSH 主题；
  - **完整配置模式**（`option`）：支持原生 ECharts 选项，轻松开启 DataZoom、VisualMap 等高级特性；
  - **按需异步加载**：ECharts 引擎（~1MB）独立打包，未调用图表组件的会话绝不加载多余代码。
- **数学函数绘图 (`plot`)**：
  - 支持多曲线绘制（line / area / scatter），公式支持三角函数、对数、幂运算等；
  - **动态参数滑块**：拖动滑块前端毫秒级重绘，锁定 Y 轴，支持自动动画循环演示。
- **Mermaid & 3D 场景**：支持流程图、序列图及轻量 3D 模型渲染，引擎按需异步加载。渲染完成的 Mermaid 图可点击打开原生对话框查看大图：滚轮缩放、拖拽平移、工具栏放大/缩小/重置，Esc、关闭按钮或点遮罩退出并把焦点放回图表。
- **原生画廊**：`carousel` 把既有卡片与表单组合成响应式、可键盘导航的横向轨道；`image-group` 在本地 lightbox 打开图片并恢复焦点。导航不调用模型动作。[示例与验证](docs/gallery.md)。
- **二维码**：`qrcode` 在客户端把文本或 URL 绘制成 SVG 二维码。带 `scan` 时会话主人查看内容并允许生成链接。持码人打开链接后需要确认发送，消息才会作为用户消息进入会话。链接默认十分钟内可用一次，仅在允许重复投递时使用 `once: false`。宿主经反向代理或局域网地址访问时配置 `publicOrigin`；`localhost` 地址无法被手机访问。
- **原生多媒体**：支持浏览器可直达的音频（`audio`）与视频（`video`）嵌入播放，包含封面图、比例自适应及播放控制。
- **数学公式集成**：基于 KaTeX，支持行内公式 `$...$`、块级公式 `$$...$$`，支持矩阵与多行推导。

### 3. ⚡ 本地优先即时交互 (Local-First Experience)
- **本地优先原则**：前端界面能够独立完成的操作（表格排序、过滤、内容展开/收起、标签切换、参数重绘、测验判题），**一律在浏览器本地即时完成**，绝不进行不必要的模型往返。
- **测验与本地判卷 (`quiz` / `submit`)**：
  - 单题测验点击即在本地判题、展示解析并支持重试；
  - 多题问卷/表单可通过 `submit` 统一交卷，支持 `groups` 必填项控制与进度感知。
- **状态持久化**：表单输入、单选多选与测验进度基于「会话 + 内容指纹」自动存入缓存（LRU 200 块），刷新页面或重开会话无缝恢复。

### 4. 🔄 闭环事件回传系统 (Action Event-Loop)
- **真实动作闭环**：当按钮或表单带上 `action` 字段时，用户的点击或提交会即时组装为结构化事件回传给大模型，触发下一轮智能分析。
- **诚实交互设计**：未声明 `action` 的按钮自动渲染为禁用态，杜绝“看起来可点但无反应”的假交互；点击有效按钮触发即刻给予视觉反馈。
- **智能防抖**：按钮与切换项单次手势单次发送，连续滑块拖动自动开启尾沿防抖，仅回传最终停顿值。

### 5. 📌 常驻会话工作台 (Session Panel & Templates)
- **常驻 Dock 面板**：支持通过 `/panel` 指令或 `panel: true` 将 UI 固化在输入框上方；支持鼠标拖拽边框调整高度；支持 `append: true` 增量追加标签页。
- **模板中心与成就系统**：
  - **模板中心**：点击 Dock 顶部的「模板」即可预览 11 类典型业务场景模板，一键插词唤起模型；
  - **探索成就**：内置 12 项探索趣味成就，本地计数记录使用足迹。

### 6. 🛡️ 安全沙箱与容错自愈 (Safety & Self-Healing)
- GenUI 对组件字段做校验。`visual` 的标记与脚本运行在与聊天隔离的沙箱文档中。GenUI 禁止索取密码与任何敏感凭据。
- **同回合轮内自修 (Fence Steer Repair)**：若模型生成的 `dsh-ui` 围栏存在格式缺陷，插件自动捕获错误并在**同一回合内**将精确节点诊断反馈给模型，触发自主纠正与重发（可配置 `fenceFeedback: false` 关闭）。
- **节点级自愈降级**：单个语法异常节点被静默舍弃，同级其他正常组件继续完好渲染，绝不因个别节点错误拖垮整屏界面；Mermaid 常见语法缺陷自动修复重试。

---

## 💻 快速示例

### 示例 1：核心业务指标看板

模型在正文中输出以下 `dsh-ui` 围栏（规范化 JSON）：

```dsh-ui
{
  "title": "Q3 2026 Executive Overview",
  "items": [
    {
      "type": "row",
      "items": [
        { "type": "stat", "label": "Total Revenue", "value": "¥128,430", "delta": "+12.4%", "spark": [40, 55, 60, 85, 120] },
        { "type": "stat", "label": "Completed Orders", "value": "1,024", "delta": "-3.1%", "spark": [90, 85, 80, 75, 70] },
        { "type": "progress", "label": "Quarterly Target", "value": 82, "variant": "ring" }
      ]
    }
  ]
}
```

### 示例 2：ECharts 丰富折线与柱状图

```dsh-ui
{
  "title": "Revenue Breakdown",
  "items": [
    {
      "type": "echart",
      "title": "Monthly Performance",
      "preset": "bar",
      "data": [
        { "label": "Jan", "value": 98 },
        { "label": "Feb", "value": 112 },
        { "label": "Mar", "value": 128 },
        { "label": "Apr", "value": 145 },
        { "label": "May", "value": 160 }
      ]
    }
  ]
}
```

> 更多高级组件（函数绘图、表格排序过滤、测验表单等）的完整协议规范，请参阅 [SKILL.md](./SKILL.md)。

---

## ⚙️ 架构与运行机制

```mermaid
sequenceDiagram
    autonumber
    actor User as User
    participant Host as DSH Host / LLM
    participant DOM as Conversation DOM
    participant GenUI as GenUI Client Renderer
    participant Assets as On-Demand Assets (ECharts/Three)

    User->>Host: Prompt (e.g. "Analyze recent order trends")
    Host-->>DOM: Streams Markdown prose & ```dsh-ui fence
    DOM->>GenUI: Detects fence and normalizes schema against whitelist
    alt Requires Heavy Engines
        GenUI->>Assets: Dynamically fetches engine bundles
        Assets-->>GenUI: Assets loaded
    end
    GenUI->>DOM: Mounts React component tree incrementally
    opt Client-Side Local Actions
        User->>GenUI: Sort table / Drag plot slider / Answer quiz
        GenUI-->>User: Instant sub-millisecond local update
    end
    opt Model Action Feedback
        User->>GenUI: Click interactive action button
        GenUI->>Host: Dispatches structured action payload
        Host-->>DOM: Model responds with next-step reasoning / updates panel
    end
```

### Artifact Exporting
Completed GenUI blocks can be exported on demand:
- **Standalone `.html`**: Inlines the lightweight renderer, CSS styles, KaTeX fonts, required chart engines, and the same-origin images it can read so the interactive UI can be viewed and tested offline in any browser.
- **`.genui.json`**: Retains the normalized specification and durable interaction states for storage and portability.

---

## 🧑‍💻 Developer Guide

### Local Development (Link Mode)

```sh
git clone https://github.com/omdsh-dev/dsh-genui.git
cd dsh-genui
pnpm install

# Build and link into your DSH web profile
dsh plugin --profile web add link:$PWD
```

### Useful Commands

```sh
pnpm run check           # Type checks + full unit test suite + build
pnpm run test            # Run Vitest unit tests
pnpm run check:host-api dsh-v0.2.1-rc.3  # Check the retained rc.3 host API
pnpm run check:host-api dsh-v0.2.1-rc.4  # Check the earlier rc.4 API
pnpm run check:host-api dsh-v0.2.1-rc.5  # Check the earlier rc.5 API, full suite and build
pnpm run check:host-api dsh-v0.2.2-rc.1  # Check the earlier 0.2.2 RC API, full suite and build
pnpm run check:host-api dsh-v0.2.2-rc.5  # Check the current RC API, full suite and build
pnpm run check:host-api dsh-v0.2.2-alpha.2  # Check the supported npm alpha API, full suite and build
node scripts/verify-pack.mjs --keep  # Verify and inspect npm tarball
```

### End-to-End (E2E) Testing

CI and the release workflow use `scripts/prepare-published-host.mjs` to install exact npm hosts `0.2.2-rc.5` and `0.2.2-alpha.2` for browser checks in fresh web profiles. Set `DSH_HOST_LAYOUT=registry` and `DSH_HOST_VERSION` to the exact version, and use the returned `DSH_ROOT` and `DSH_BIN`. The setup pins Cordis dependencies to each host's published manifest. Gallery, computed fields and Linux Map use official local replay. Source-host jobs stay pinned to official tags, with third-party sidebar integration checked on `0.2.1-rc.3`.

CI checks prompt assembly and a real Web conversation with the packed plugin on `0.2.3-alpha.3` and `0.2.3-alpha.4`, using Node.js `24.22.3`. The [exact-version matrix](scripts/compat-host-versions.json) installs one identical tarball on the 25 supported npm-released hosts from 0.2.0-rc.1 through 0.3.0-rc.2, opens a real deterministic Web conversation, verifies a table and a schedule, and checks a single round-trip action. The release job publishes that same tarball only after the matrix and existing deeper release checks pass. Web checks are not native Desktop or physical-device acceptance.

- **Visual E2E Smoke (No Model API Key Required)**:
  ```sh
  npx tsx scripts/e2e-visual.mts          # Boots headless Chrome, tests gallery rendering and asserts interactions
  ```
- **Real-Model Integration E2E**:
  ```sh
  export DSH_ROOT=/path/to/deepseek-harness-0.2.1-rc.3
  export DSH_BIN="$DSH_ROOT/apps/cli/lib/bin.js"
  DEEPSEEK_API_KEY=sk-... node scripts/e2e.mjs
  ```

### Advanced Profile Configurations

Starting with 0.20, usage reporting is **on by default**. The first owner page shows a notice, including after an upgrade. Turn it off there or under **Settings → GenUI → Send usage statistics to GenUI developers**. The same switch is available under **GenUI panel → Achievements**, including on hosts without plugin settings. Changes apply immediately. Existing explicit opt-outs and local-only choices are respected. GenUI sends daily counts, a random installation ID, OS family and plugin version for 90 days. It excludes chats, form values and files. Local counts are available for 30 days and can be exported or cleared. See the [data guide](docs/usage.md).

Since 0.21, daily categories also cover package origins and card outcomes. No paths, repository URLs, copied content or answers are sent.

To customize plugin behaviors, add configurations under `cordis.patch.yml` in your profile:

```yaml
- id: genui
  name: '@sparkelf/dsh-genui'
  config:
    renderUiTool: false   # Disable registering the render_ui tool card (fences and panel remain active)
    fenceFeedback: false  # Disable automatic same-turn steer correction on malformed fences
    fenceSection: full    # full (default), minimal, strict, or false
    skillMode: full       # full (default) or compact (common-component quick reference; read the full SKILL.md on demand)
    customPrompt: ''      # Optional extra prompt text (max 1200 chars), editable in the settings page
    promptMode: append    # append (default) adds customPrompt after the built-in section; override replaces it
```

On DSH 0.3+ the same fields are editable from **Settings → GenUI** (host `settings.section` + `configForms`): the page saves through the host's config editor, and all fields are volatile so changes apply without restarting DSH.

`fenceSection` controls both fence guidance detail and usage preference:

| Mode | Behavior |
| --- | --- |
| `full` (default) | Provides syntax and essential rules, and proactively uses components for comparisons along shared dimensions, numerical trends, process dependencies, and user interaction, without waiting for a reminder. |
| `minimal` | Keeps only the fence example and the requirement to load the GenUI skill; user instructions determine usage preference. |
| `strict` | Logic that can be shown graphically (flows, chains, architecture, state, comparisons/trade-offs, plans, troubleshooting, metric trends) MUST default to a `dsh-ui` fence, with a content-type → component map. Prose is reserved for true exceptions (one-line facts, small talk, explicit prose requests). No per-answer card or component quota. |
| `false` | Omits the `genui:fence` section. |

`skillMode` chooses the bundled `genui` skill body loaded through the skill loader. `full` (default) keeps the complete reference. `compact` loads [SKILL.compact.md](./SKILL.compact.md), a quick reference for common layouts, data displays, charts, forms and interaction rules; advanced/low-frequency components, `Computed`, and the full `visual`/`echart`/`mermaid` constraints direct the model to read the complete `SKILL.md` from the skill's `resourceBase` when needed. The compact file is 8,482 characters versus 46,208 for the full reference (both include frontmatter); the trade-off is one extra file read when a response needs the omitted details. `skillMode` does not change what fences can render, does not alter `genui:fence`, and does not rewrite a user-installed `genui` skill. Both values apply on the next skill read without restarting DSH 0.3+.

If Compact still loads the full guide, check your project and personal skill directories. A `genui` skill in either location takes precedence over the bundled one, including copies created by `scripts/install.sh`.

`customPrompt` (max 1200 characters) appends to the `genui:fence` section by default (`promptMode: append`) or replaces it (`promptMode: override`). When `fenceSection: false` the custom prompt is not injected. The combined GenUI fence + reference sections always stay within the 3400-character budget: text that would overflow in `append` mode is clipped to the remaining room, and the settings page shows a live counter plus the remaining capacity, blocking saves that exceed either limit.

Requirement words follow [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119): valid JSON, current fields, and explicit user language and presentation requirements are MUST rules. In `full`, using appropriate UI for comparisons, trends, dependencies, and interaction is SHOULD guidance; card wrappers are MAY. `full` sets no list-length trigger or component quota. Ordinary explanations and short lists default to prose. Modes guide behavior rather than guaranteeing a fixed usage rate.

Use fences for inline reply content, `render_ui` for a standalone UI in the tool result, and `panel:true` for the session panel that updates in place. Both fences and tools preserve interaction state; choose by placement. `card` is an optional container: avoiding unnecessary card wrappers does not mean avoiding GenUI.

For long comparisons, keep cells short and put explanations in the reply. Split independent topics into separate specs and validate each one. Keep linked controls and their submit button together. `validate_dsh_ui` accepts JSON text or an object in `spec`. If the provider rejects the outer arguments as `MALFORMED_RESPONSE`, the tool never runs and the turn may stop. Retry with a smaller spec.

Skill availability is resolved in the current agent's tool view, including preset-owned loaders. The visible tool must expose the Skill loader contract, and `genui` must allow model invocation. When the skill already includes current fields, no component reference is injected, even if the user has appended preferences.

If a local `genui` skill is out of date, the plugin reserves space for the configured fence and custom prompt first. It then adds missing or changed fields in `genui:reference`, switching to compact examples and validation guidance if the update exceeds the remaining space. Current system fields take precedence over older fields. The plugin leaves user skill files untouched and passes expressions such as `{{fieldId}}` in custom prompts through literally.

If a compatible loader or model-invocable GenUI skill is unavailable, a compact field reference is supplied for fence guidance or an available `render_ui` tool. `fenceSection: false` omits fence guidance; disabling both fence guidance and `render_ui` also omits the reference. Neither setting disables fence rendering or panels. The dsh-go `genui:native` section and tool definitions have independent guidance and token costs. Loading the full skill for an actual UI response still consumes context; this change removes the unconditional duplicate catalog rather than making that load free.

### Embedding into Other Applications

You can import `GenuiBlock`, `GenuiActionContext`, and `processGenuiSpec` from `@sparkelf/dsh-genui/embed` to embed the renderer into any React application supporting CSS Modules.

### dsh-go integration

The dsh-go integration uses the App’s existing native cards, inline choices and plugin panels; no App patch or replacement APK is needed. The complete web spec stays authoritative. Native panels support choices, switches, buttons, submissions, local grading, tabs, accordions, copy and confirmed HTTPS links. Validation can produce one JSON fence readable by both renderers. Panels currently require the local-engine dsh-go bridge; SSH and relay hosts retain native tool cards. Advanced graphics and free-text input remain explicit limitations. See [capabilities and verification](docs/dsh-go.md).

### Theming: non-opaque host canvases

Every surface resolves through one chain: `--dsl-g-surface` → `--dsh-genui-surface` → `--dsw-alias-bg-layer-2` → … → `#fff`. A skin that paints the page itself (wallpaper, glass / translucent look) can pin the surface once without touching the host's own tokens:

```css
:root { --dsh-genui-surface: rgba(255, 255, 255, 0.58); }
body[data-ds-dark-theme] { --dsh-genui-surface: rgba(32, 32, 34, 0.54); }
```

`callout` and toned `card` washes are painted *over* that surface, so they stay readable on any canvas. `card.flat` and `table` are surface-less by design (a printed block, a bare data grid) and would show a non-opaque page through — they fill only when a skin asks for it:

```css
:root {
  --dsh-genui-surface: rgba(255, 255, 255, 0.58);      /* cards, callouts, controls */
  --dsh-genui-surface-flat: var(--dsh-genui-surface);  /* card.flat */
  --dsh-genui-surface-table: var(--dsh-genui-surface); /* table */
}
```

Leaving the last two unset keeps today's look (transparent table, 2.5% printed flat card); pointing them at `var(--dsh-genui-surface)` gives all three one fill. Wrapping a table in a `card` fills it too, since the parent surface shows through (issue #398).

---

### Sidechat surfaces (optional)

GenUI can render settled `dsh-ui` fences on provider-declared sidechat surfaces. BetterSidebar uses its `registerSidechatSurfaceAdapter` capability; other providers can expose the optional `genuiSidechat` Cordis service. Each surface carries its owning thread identity and prompt callback, so actions and interaction state stay within that child thread. Streaming rows and unsupported or invalid fences keep their original Markdown.

See [the sidechat surface adapter contract](docs/sidechat-surfaces.md). BetterSidebar support requires a release containing [its provider implementation](https://github.com/omdsh-dev/DSH-better-sidebar/pull/1033); the released 0.28.0 does not expose `registerSidechatSurfaceAdapter`. The DSH native Side Chat provider must expose `genuiSidechat` to enable this integration.

## ❓ FAQ & Troubleshooting

<details>
<summary><strong>Q: Why are dsh-ui fences still showing up as raw code blocks?</strong></summary>

1. Open your browser Developer Tools (F12) and inspect the Console.
2. Search for the log `[genui] client active; fence-channel=dom`:
   - **If missing**: The client bundle was not activated by the host. Verify that `dsh plugin list` shows the plugin as active, restart DSH web, and hard refresh your browser;
   - **If present**: Check whether the code block language identifier is strictly `dsh-ui` and that its body contains valid JSON.
</details>

<details>
<summary><strong>Q: Error: "pnpm not found on PATH"?</strong></summary>

DSH plugin management calls `pnpm` under the hood. Run `corepack enable` or `npm i -g pnpm`, then **open a new terminal window** before running `dsh plugin add`.
</details>

<details>
<summary><strong>Q: npm install returns 404?</strong></summary>

The package is public and requires no login. Verify the package name via `npm view @sparkelf/dsh-genui version`. If a version was published very recently, allow a few moments for registry mirrors to synchronize.
</details>

<details>
<summary><strong>Q: 3D scene, Mermaid, or ECharts does not render?</strong></summary>

Heavier engines are lazy-loaded through plugin-provided static routes upon their first appearance. Hard refresh your browser (`Cmd + Shift + R`). If the issue persists, reinstall the package:
```sh
dsh plugin --profile web remove @sparkelf/dsh-genui
dsh plugin --profile web add @sparkelf/dsh-genui
```
</details>

<details>
<summary><strong>Q: 渲染 dsh-ui 时界面出现白屏？</strong></summary>

当前版本要求 DSH `^0.2.0-rc.1 <0.2.3-alpha.1 || ^0.2.1-alpha.1 <0.2.3-alpha.1 || ^0.2.2-alpha.2 <0.2.3-alpha.1 || ^0.2.3-alpha.2 || ^0.3.0-alpha.1 <0.4.0-0`。如运行在较老版本的 DSH 上可能存在 React 上下文兼容问题，请升级 DSH 宿主。
</details>

---

## 🗺️ 路线图评估 (Roadmap)

| 探索方向 | 评估结论 | 决策理由 |
| :--- | :---: | :--- |
| **增量 Diff Patch** | 暂不做 | 一条围栏仅消耗 200–800 Token，全量重发代价极小且极其稳定；Patch 差异协议的模型遵循成本与出错率反而偏高。 |
| **细粒度 Action 回传** | ✅ 已上线 | 按钮/表单离散手势立即回传；连续滑块拖动尾沿防抖，确保流畅度与模型上下文整洁。 |
| **跨会话深度状态继承** | 暂不做 | 新一轮对话由模型更新新 UI，状态重置是更合理的自然行为；流式输出期间状态已完整保留。 |
| **独立画廊与多语言抽取** | 暂不做 | 画廊素材已由 `demo-prompts`、`gallery.ts` 与 README 全面覆盖；核心内置文案仅数处，保持极简轻量。 |

---

## 🔗 链接与致谢

- [🎨 一起来美化 dsh-genui！征集组件设计、样式灵感和 PR](https://github.com/omdsh-dev/dsh-genui/discussions/510)
- [Linux.do 社区讨论](https://linux.do)
- 欢迎访问 [在线产品站](https://omdsh-dev.github.io/dsh-genui/) 体验更多特性

---

## 📄 开源许可

本项目遵循 [MIT License](LICENSE) 开源协议。

### 交互式地图

`map` 使用延迟加载的 MapLibre 标记和内联路线，并始终提供可键盘操作的地点列表。
地点选择只在本地更新，可通过既有字段机制持久化并由独立提交按钮发送地点 ID。
默认是无街道底图的离线坐标地图；外部样式仅由可信宿主配置，不接受模型 JSON URL。
详见 [地图契约与嵌入、导出说明](docs/map.md)。
