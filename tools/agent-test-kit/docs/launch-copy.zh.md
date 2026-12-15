# Agent Test Kit — GitHub 宣传文案（中英对照素材）

本文档提供可直接粘贴的 GitHub 文案：仓库信息、topics、Release Notes、发布公告和短社媒文案。英文版见 [launch-copy.md](./launch-copy.md)。

## 仓库信息

| 字段 | 建议文案 |
|---|---|
| 仓库名 | `agent-test-kit` |
| 一句话简介（EN） | Incremental, semantic, reusable test governance for AI-built apps: change-aware test selection, `data-testid` flows, and closed-loop journeys. |
| 一句话简介（ZH） | 面向 AI 应用的增量、语义化、可复用测试治理框架：按变更选测、语义 flows、可复用 journey 与闭环证据。 |
| 口号 | **增量、语义化、可复用 —— 不是点一下就算过，而是完整闭环的可验证证明。** / **Incremental. Semantic. Reusable. Not a click test — a closed-loop proof.** |
| GitHub topics | `agentic-testing`, `test-governance`, `test-automation`, `impact-analysis`, `semantic-testing`, `reusable-tests`, `e2e-testing`, `ai-agents`, `developer-tools`, `typescript`, `cli` |
| 许可证 | MIT |
| 状态 | `0.1.0-alpha` —— API 可能变动 |

## 宣传素材

| 素材 | 路径 | 用途 |
|---|---|---|
| 主视觉（EN） | [`../assets/hero-en.png`](../assets/hero-en.png) | 仓库社交预览图 / README 头图 |
| 主视觉（ZH） | [`../assets/hero-zh.png`](../assets/hero-zh.png) | 中文 README / 中文公告 |
| 架构图 | [`../assets/architecture.png`](../assets/architecture.png) | “工作原理”章节 |
| 闭环图 | [`../assets/closed-loop.png`](../assets/closed-loop.png) | 五阶段旅程契约 |
| 真实输出 | [`../assets/terminal-demo.png`](../assets/terminal-demo.png) | 证据点 / Release Notes |

## 核心卖点

1. **增量测试 —— 只跑变更真正影响的内容。** `test:affected` 通过 `impact-domains.yaml` 把 diff 路由到准确的域、子标签和分层（`unit` / `replay` / `journeys`），覆盖配置、动态装配、escalation glob、replay spec 与 journey 映射；未映射模块和旅程会被 lint 拦截，路由表不会静默漂移。
2. **语义化测试 —— 描述用户意图，而不是写 DOM 点击链。** 可复用 flows 通过 `data-testid` 锚点操作界面（`loginWithCredentials`、`selectOrCreateWorkspace` 等）；journey 把 flows 组合成明确阶段：setup → act → assert live → persistence → recovery + cleanup。
3. **可复用测试 —— 一套 flow 库，服务多种场景。** `FLOWS-CATALOG.md` 由 flows 自动生成；同一套 flows、adapter、分层与 escalation 映射服务所有 journey、车道和 profile；`init` / `new-journey` 用同一套模板生成项目骨架。
4. **闭环验证 —— 让三大支柱可信的护栏。** `assertLive` 同时检查界面与后端读回；`persistenceCheck` reload/重启后再验证；运行时捕获对 pageerror / console.error / 失败请求 / 意外 5xx 红灯；失败输出阶段、诊断、artifacts 和下一步提示。
5. **强默认最佳实践。** ego-lite 作为默认 UI 载体、Linux cgroup 资源预算、无密钥 mock LLM、DSH 参考适配器——同时提供环境变量/配置/adapter 覆盖入口。

## GitHub Release：v0.1.0-alpha

**标题：** `v0.1.0-alpha — 面向 AI 应用的增量、语义化、可复用测试治理框架`

**正文：**

> **Alpha 版本。** Agent Test Kit 已在我们的参考集成中验证可用，但 API 仍处于 1.0 之前，外部项目接入仍在验证中。
>
> ### 三大核心支柱
>
> - **增量测试：** 跨 unit / replay / journeys 的按变更路由，附带漂移 lint。
> - **语义化测试：** 基于 `data-testid` 的可复用 flows + 五阶段闭环 journey。
> - **可复用测试：** 自动生成的 flow catalog、单一 adapter/影响面映射、模板脚手架 journey。
>
> ### 本次包含
>
> - **CLI 内核：** `init`、`new-journey`、`gen-catalog`、`lint`、`affected`
> - **影响面路由：** 路径/域/子标签映射，支持 escalation glob、static leaf、replay spec 与 journey 选择
> - **闭环旅程：** 五阶段 —— setup、act、assert live、persistence、recovery + cleanup
> - **载体 + 适配器模型：** 强默认 ego-lite；提供 DSH 参考适配器
> - **确定性：** 无密钥 mock LLM + replay 证据
> - **打包：** 独立 `dist/*.js` + `*.d.ts`、双模式 `bin`、templates、Agent skill、assets 与 docs 随包
>
> ### 本次验证结果
>
> - 框架单测 8 个文件 / 34 个用例全部通过
> - 7/7 条参考闭环旅程在隔离源目标（`:3091`）通过，包含真实插件 bundle 开关及重启持久化
> - PR CI 接入框架单测、包构建、affected plan、affected unit 选测和门控 replay job
> - `npm pack --dry-run` 包含构建产物、bin、templates、skills、assets 与 docs
>
> ### 已知限制
>
> - 尚未完成首个外部项目的真实接入
> - hosted runner 上 build + replay 首跑暴露了上游 e2e 存量基线失败，replay 仍在稳定中
> - UI 旅程默认使用 Windows/WSL 的 ego-lite 载体；cgroup 预算约束 Linux/WSL 侧
> - alpha 版本之间 API 可能变化
>
> ### 尝鲜方式
>
> ```bash
> pnpm --dir tools/agent-test-kit test
> pnpm --dir tools/agent-test-kit run build
> node tools/agent-test-kit/bin/test-kit.mjs init --dir ../my-app
> ```
>
> 架构、三大支柱、五阶段旅程契约与覆盖入口见 [README](../README.zh.md)。

## 发布公告

我们做 **Agent Test Kit**，核心是三个在 AI 构建的代码库里反复缺失的东西：**增量测试、语义化测试、可复用测试**，再用一套闭环契约保证它们不流于形式。

- **增量测试**：一次变更通过单一影响面映射精准路由到可能受影响的域、子标签和分层——unit、replay、闭环 journeys——覆盖静态 import 图看不到的配置、动态插件装配、escalation 路径与 replay spec。未映射的模块和旅程会被 lint 拦截，映射表不会静默腐烂。
- **语义化测试**：测试用业务语义描述用户意图，复用 `data-testid` 锚点的 flows，而不是写裸 DOM 点击链。journey 把 flows 组合成明确阶段——setup → act → assert live → persistence → recovery + cleanup——并且只通过语义层驱动界面。
- **可复用测试**：一套 flow 库服务所有 journey、车道与 profile。`FLOWS-CATALOG.md` 由 flows 生成，adapter 与分层只声明一次，`init` / `new-journey` 用同一套模板生成新场景。
- **闭环验证**：三大支柱外面的护栏。`assertLive` 同时检查实时界面与后端读回；`persistenceCheck` reload/重启后再次验证；运行时捕获对 pageerror、console.error、失败请求和意外 5xx 红灯；失败直接给出失败阶段、诊断、artifacts 和下一步提示。
- **Agent 友好工作流**：通用 `test-governance` skill 要求 Agent 写测试前先查影响面、加交互前先读 flow catalog、绝不用 sleep 掩盖持久化失败。

我们的参考集成已经有 7/7 条闭环旅程在隔离 `:3091` 目标上全绿，CI 也接入了框架单测、affected unit 选测和门控 replay job。当前是 **0.1 alpha**：核心闭环可用并经过验证，但外部接入、replay 稳定性和 API 稳定性仍在打磨。

**增量、语义化、可复用 —— 不是点一下就算过，而是完整闭环的可验证证明。**

## 短社媒文案

| 渠道 | 文案 |
|---|---|
| GitHub / X（EN） | Incremental tests, semantic flows, reusable journeys. Agent Test Kit routes a change to only the tests it affects, drives UI through `data-testid` flows, and proves backend + persistence in a closed loop. `0.1 alpha` is open for feedback. |
| LinkedIn（EN） | We just open-sourced the alpha of Agent Test Kit — a test governance framework built on three pillars: **incremental** change-aware test selection, **semantic** reusable flows/journeys, and **reusable** catalog + adapter + impact map. Closed-loop UI + backend + persistence + runtime-error checks keep them honest. ego-lite, cgroup budgets, and a DSH reference adapter are opinionated defaults with override seams. |
| GitHub / X（ZH） | 增量测试、语义化测试、可复用测试。Agent Test Kit 按变更只跑受影响的测试，用 `data-testid` 语义 flows 驱动 UI，并在闭环里验证后端、持久化与零运行时错误。0.1 alpha 开放试用。 |
| LinkedIn（ZH） | 我们开源了 Agent Test Kit 的 0.1 alpha：围绕三个支柱——**增量测试**（按变更路由 unit/replay/journeys）、**语义化测试**（业务 flows + 五阶段闭环 journey）、**可复用测试**（flow catalog + adapter + 单一影响面映射）。默认内置 ego-lite、cgroup 资源预算与 DSH 参考适配器，同时保留覆盖入口。 |

## 文案口径护栏

| 可以说 | 不要说 |
|---|---|
| “三大支柱：增量测试、语义化测试、可复用测试” | “又一个 E2E 运行器” |
| “0.1 alpha，已在参考集成中验证可用” | “生产就绪”或“已在海量业务验证” |
| “7/7 条参考闭环在隔离 :3091 全绿” | “任何应用拿来就能跑通” |
| “强默认 + 明确覆盖入口” | “零配置” |
| “默认围绕 ego-lite 载体构建” | “Playwright 即插即用替代品” |
| “外部接入与 replay 稳定性仍在验证” | “行业标准 / 大厂验证过” |