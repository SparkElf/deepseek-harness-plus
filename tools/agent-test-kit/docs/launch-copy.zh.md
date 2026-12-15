# Agent Test Kit — GitHub 宣传文案（中英对照素材）

本文档提供可直接粘贴的 GitHub 文案：仓库信息、topics、Release Notes、发布公告和短社媒文案。英文版见 [launch-copy.md](./launch-copy.md)。

## 仓库信息

| 字段 | 建议文案 |
|---|---|
| 仓库名 | `agent-test-kit` |
| 一句话简介（EN） | Closed-loop test governance for AI-built apps: impact routing, semantic flows, persistence-proof journeys, and agent-ready evidence. |
| 一句话简介（ZH） | 面向 AI 应用的闭环测试治理框架：按影响面选测、语义 flows、持久化闭环旅程、Agent 可读证据。 |
| 口号 | **不是点一下就算过，而是完整闭环的可验证证明。** / **Not a click test. A closed-loop proof.** |
| GitHub topics | `agentic-testing`, `test-governance`, `test-automation`, `impact-analysis`, `e2e-testing`, `ai-agents`, `developer-tools`, `typescript`, `cli` |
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

1. **AI 生成的代码需要证明，不只是点一下。** 每条旅程同时验证实时界面、后端读回、零运行时错误、刷新/重启持久化、恢复路径与清理。
2. **路由变更，而不是每次都跑全量。** 影响面路由覆盖配置文件、动态插件装配、escalation glob、replay spec 与 journey 映射，这些是静态 import 图看不到的。
3. **复用语义 flows，不复制粘贴选择器。** flows 以 `data-testid` 为锚点，catalog 与 AST lint 让它们保持新鲜、可发现。
4. **给 AI 功能做确定性测试。** 无密钥 mock Messages API 与 replay 路径，把真实模型的不稳定从闭环测试里拿掉。
5. **强默认最佳实践，保留替换入口。** ego-lite、Linux cgroup 资源预算和 DSH 参考适配器是推荐默认，每一项都有明确的覆盖方式。

## GitHub Release：v0.1.0-alpha

**标题：** `v0.1.0-alpha — 面向 AI 应用的闭环测试治理框架`

**正文：**

> **Alpha 版本。** Agent Test Kit 已在我们的参考集成中验证可用，但 API 仍处于 1.0 之前，外部项目接入仍在验证中。
>
> ### 本次包含
>
> - **CLI 内核：** `init`、`new-journey`、`gen-catalog`、`lint`、`affected`
> - **影响面路由：** 路径/域/子标签映射，支持 escalation glob、static leaf、replay spec 与 journey 选择
> - **闭环旅程：** 五阶段 —— setup、act、assert live、persistence、recovery + cleanup
> - **载体 + 适配器模型：** 强默认 ego-lite；提供 DSH 参考适配器
> - **确定性：** 无密钥 mock LLM + replay 证据
> - **打包：** 独立 `dist/*.js` + `*.d.ts`、双模式 `bin`、templates 与 Agent skill 随包
>
> ### 本次验证结果
>
> - 框架单测 8 个文件 / 34 个用例全部通过
> - 7/7 条参考闭环旅程在隔离源目标（`:3091`）通过，包含真实插件 bundle 开关及重启持久化
> - PR CI 接入框架单测、包构建、affected plan、affected unit 选测和门控 replay job
> - `npm pack --dry-run` 包含 30 个文件（dist、bin、templates、skills）
>
> ### 已知限制
>
> - 尚未完成首个外部项目的真实接入
> - hosted runner 上完整 build + Chromium + replay 重路径尚未被命中 replay 的 PR 实际触发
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
> 架构、五阶段旅程契约与覆盖入口见 [README](../README.zh.md)。

## 发布公告

我们做 **Agent Test Kit**，是因为 AI Coding Agent 写代码的速度已经快过人工验收：一条“点一下按钮然后退出码为 0”的测试，可能漏掉真正的失败——后端写入失败、刷新后状态丢失，或者运行时错误被悄悄忽略。

Agent Test Kit 把验收测试变成一条闭环：

- **按影响面执行**：一次变更精准选中对应域与分层——unit、replay、闭环 journeys——覆盖静态 import 图看不到的配置、动态装配和 escalation 路径。
- **语义 flows**：以 `data-testid` 为锚点的可复用交互下沉到 flows，并自动生成 catalog。
- **五阶段闭环契约**：setup → act → assert live（界面 + 后端 + 零运行时错误）→ persistence（reload/restart）→ recovery + cleanup。
- **Agent 友好的证据**：每次失败给出失败阶段、诊断、artifacts 与下一步提示；mock LLM 路径让 AI 应用对话轮次确定、无需 API Key。
- **强默认最佳实践**：ego-lite 作为默认 UI 载体、Linux cgroup 资源预算、完整的 DSH 参考适配器——同时保留显式替换入口。

我们的参考集成已经有 7/7 条闭环旅程在隔离 `:3091` 目标上全绿，CI 也接入了框架单测、affected unit 选测和门控 replay job。

当前是 **0.1 alpha**：核心闭环可用并经过验证，但外部接入、hosted replay 完整路径和 API 稳定性仍在打磨。如果你也在用 Coding Agent、希望测试真正证明行为，欢迎关注仓库并反馈第一批接入阻塞点。

**不是点一下就算过，而是完整闭环的可验证证明。**

## 短社媒文案

| 渠道 | 文案 |
|---|---|
| GitHub / X（EN） | AI agents write code fast; tests should prove it works. Agent Test Kit routes changes, drives real UI flows, verifies backend + persistence, keeps evidence. `0.1 alpha` is open for feedback. |
| LinkedIn（EN） | We just open-sourced the alpha of Agent Test Kit — a CLI framework for closed-loop testing of AI-built apps: impact-routed CI, semantic flows, five-phase journeys, mock-LLM determinism, and evidence-first failures. ego-lite + cgroup + reference adapter are opinionated defaults; replaceable seams included. |
| GitHub / X（ZH） | AI 写代码越来越快，测试不能只停留在“点一下没报错”。Agent Test Kit 把影响面选测、语义 flows、五步闭环旅程、Mock LLM 和证据归档串起来，0.1 alpha 开放试用。 |
| LinkedIn（ZH） | 我们开源了 Agent Test Kit 的 0.1 alpha：一套面向 AI 应用与 Coding Agent 的闭环测试治理框架。按变更选测、同时验证界面/后端/持久化、失败输出阶段诊断和证据；默认内置 ego-lite、cgroup 资源预算与 DSH 参考适配器，同时保留替换入口。 |

## 文案口径护栏

| 可以说 | 不要说 |
|---|---|
| “0.1 alpha，已在参考集成中验证可用” | “生产就绪”或“已在海量业务验证” |
| “7/7 条参考闭环在隔离 :3091 全绿” | “任何应用拿来就能跑通” |
| “强默认 + 明确覆盖入口” | “零配置” |
| “默认围绕 ego-lite 载体构建” | “Playwright 即插即用替代品” |
| “按影响面路由 unit/replay/journeys” | “替代你现有所有测试工具” |
| “外部接入仍在验证” | “行业标准 / 大厂验证过” |