# Agent Test Kit — GitHub 宣传文案（中英文素材）

本文档提供可直接粘贴的 GitHub 文案，全部用产品介绍的口吻写：仓库信息、话题标签、发布说明、发布公告和短社媒文案。英文版见 [launch-copy.md](./launch-copy.md)。

## 仓库信息

| 字段 | 建议文案 |
|---|---|
| 仓库名 | `agent-test-kit` |
| 一句话简介（EN） | A semantic, reusable, incremental test management framework for the AI age: business-level tests, reusable modules, change-based selection, and closed-loop proof. |
| 一句话简介（ZH） | 面向 AI 时代的语义化、可复用、增量化的测试管理框架：用业务语义写测试、沉淀可复用模块、按改动精准选测，并用闭环证明结果真实可用。 |
| 口号 | **面向 AI 时代的语义化、可复用、增量化的测试管理框架。** / **A semantic, reusable, incremental test management framework for the AI age.** |
| GitHub 话题标签 | `agentic-testing`, `test-governance`, `test-automation`, `impact-analysis`, `semantic-testing`, `reusable-tests`, `e2e-testing`, `ai-agents`, `developer-tools`, `typescript`, `cli` |
| 许可证 | MIT |
| 状态 | `0.1.0-alpha`，接口可能调整 |

## 宣传素材

| 素材 | 路径 | 用途 |
|---|---|---|
| 主视觉（EN） | [`../assets/hero-en.png`](../assets/hero-en.png) | 仓库社交预览图 / 英文 README 头图 |
| 主视觉（ZH） | [`../assets/hero-zh.png`](../assets/hero-zh.png) | 中文 README / 中文公告 |
| 架构图 | [`../assets/architecture.png`](../assets/architecture.png) | “它是怎么工作的”章节 |
| 五步闭环图 | [`../assets/closed-loop.png`](../assets/closed-loop.png) | 五步验收说明 |
| 真实输出 | [`../assets/terminal-demo.png`](../assets/terminal-demo.png) | 真实运行结果 / 发布说明 |

## 核心卖点

1. **语义化：测试用业务语义表达。** 登录、打开工作区、发送消息、关闭弹窗写成有业务名字、有参数、有说明的语义测试模块，页面定位用固定元素标识，不把点击选择器写死在用例里。
2. **可复用：模块、场景、适配器写一次到处用。** 工具自动生成模块清单 `FLOWS-CATALOG.md`，新测试先查清单再复用；统一模板生成新场景，适配器与配置可跨场景、跨环境复用。
3. **增量化：改了什么，就只测什么。** 一份影响面映射覆盖代码路径、配置文件、插件动态装配和业务场景；执行前先告诉你这次会跑哪些测试，没被映射覆盖的代码或场景会直接报错。
4. **闭环验证：通过必须经得起核对。** 每条业务场景走完准备、操作、当场核对、重启后再核对、恢复与清理五步；既看页面，也查后台数据和重启后的状态，页面报错、失败请求和服务端错误都判失败。
5. **面向 AI 时代的工作流与默认配置。** 给 AI 助手统一工作规范并自动检查防退化；默认使用 ego-lite 浏览器、Linux 系统资源限制、DSH 参考适配器和本地模拟 AI 服务，每一项都能替换。

## GitHub Release：v0.1.0-alpha

**标题：** `v0.1.0-alpha — 面向 AI 时代的语义化、可复用、增量化测试管理框架`

**正文：**

> **0.1 预览版。** Agent Test Kit 已在我们的参考项目中验证可用，距离成熟的通用标准还有差距。
>
> ### 框架目标
>
> **面向 AI 时代的语义化、可复用、增量化的测试管理框架。**
>
> ### 它解决的三个测试痛点
>
> - **一次性脚本越堆越多、没有复用：** 把常用操作沉淀成共享业务步骤，自动生成步骤清单，新场景用统一模板。
> - **按改动选测试漏掉动态装配：** 一份影响面映射覆盖配置、插件装配和业务场景；没有覆盖到的代码或场景会在规则检查里报错。
> - **点了按钮就算通过、没有真正验证：** 五步闭环同时检查页面和后台，拒绝运行时错误，并在刷新或重启后再核对一遍。
>
> ### 本次包含
>
> - **常用命令：** `init`、`new-journey`、`gen-catalog`、`lint`、`affected`
> - **按改动选测试：** 覆盖代码路径、配置文件、升级规则、页面回放和完整业务场景
> - **共享业务步骤：** `tests/flows/*.flow.ts` 与自动生成的 `FLOWS-CATALOG.md`
> - **五步业务场景：** 准备、操作、当场核对、重启后再核对、恢复与清理
> - **浏览器驱动 + 应用适配器：** 默认 ego-lite；提供 DSH 参考适配器
> - **本地模拟 AI 服务：** 对话轮次稳定可重复，不需要真实密钥
>
> ### 本次验证结果
>
> - 框架单测 8 个文件、34 个用例全部通过
> - 7/7 条参考业务场景在隔离测试服务上通过，包括一个真实插件开关在重启后保持状态
> - 自动检查覆盖框架单测、包构建、受改动影响的单元测试，以及带条件的浏览器回放任务
> - 独立打包产物包含构建后的 JavaScript、类型声明、命令行入口、模板、AI 助手说明、图片和文档
>
> ### 已知限制
>
> - 还没有第二个真实项目接入并验证
> - 托管 CI 上的完整浏览器回放任务还在稳定中，第一次完整运行暴露了旧浏览器测试里已有的失败
> - 页面场景默认使用 Windows/WSL 上的 ego-lite 浏览器驱动；Linux 资源限制作用于 Linux/WSL 一侧
> - 预览版之间可能有接口调整
>
> ### 尝鲜方式
>
> ```bash
> pnpm --dir tools/agent-test-kit test
> pnpm --dir tools/agent-test-kit run build
> node tools/agent-test-kit/bin/test-kit.mjs init --dir ../my-app
> ```
>
> 三大测试痛点、五步闭环和默认配置的替换方式见 [README](../README.zh.md)。

## 发布公告

我们做 **Agent Test Kit**，是因为用 AI 编程助手做开发时，反复撞上三个测试问题：

1. **每做一个任务就多一个临时验证脚本。** 登录、导航、关闭弹窗在每个脚本里重复写一遍，没有共享的业务步骤库。
2. **按改动选测试要么太粗，要么只能全量跑。** 改了配置文件或插件装配，只看代码引用关系发现不了，结果要么漏测，要么一改一行代码就等整套测试。
3. **测试点了按钮、退出码是 0，却什么都证明不了。** 没检查后台有没有保存、刷新或重启后状态还在不在，也没检查页面报错。

Agent Test Kit 用一套工作流同时解决这三个问题：

- **常用操作写一次，做成可复用的语义测试模块。** 登录、创建工作区、发消息、关闭弹窗沉淀成有名字、有说明的语义模块；工具自动生成可检索的模块清单，新场景从统一的五步模板生成。
- **从真实改动决定测什么。** 一份影响面映射覆盖代码路径、配置文件、插件装配和业务场景；`test-kit affected --plan` 先展示这次要跑哪些单元测试、页面回放和业务场景；没有覆盖到的代码或场景会在规则检查里报错。
- **让“通过”真正有含义。** 每条业务场景都必须走完准备、操作、当场核对、重启后再核对、恢复与清理五步；既核对页面和后台真实数据，也拒绝页面报错、失败请求和意外服务端错误，刷新或重启后再核对一次。

我们的参考项目已经有 7/7 条业务场景在隔离测试服务上通过，自动检查也覆盖了框架单测、受改动影响的单元测试和带条件的浏览器回放任务。当前仍是 **0.1 预览版**：核心流程可用并经过验证，外部项目接入、浏览器回放稳定性和接口稳定性还在打磨。

**改完代码，知道该测什么；测试写得让人看懂；通过时是真的通过。**

## 短社媒文案

| 渠道 | 文案 |
|---|---|
| GitHub / X（EN） | Tired of writing a new verification script for every task and waiting for the whole suite after a one-line change? Agent Test Kit turns common operations into reusable business steps, picks tests from the actual change, and checks page + backend + restart state. `0.1 preview` is open for feedback. |
| LinkedIn（EN） | We open-sourced the 0.1 preview of Agent Test Kit. It fixes three everyday testing problems: one-off scripts with no reuse, change-based test selection that misses config and plugin wiring, and click tests that pass without proving backend or restart persistence. It ships simple commands, shared business steps with a catalog, a five-step acceptance loop, and sensible defaults (including a default browser driver, Linux resource limits, and a reference adapter). |
| GitHub / X（ZH） | 每次验证从零写脚本？改一行代码等整套测试？点了按钮没报错就算过？Agent Test Kit 把常用操作变成可复用步骤，按改动精准挑测试，并用五步闭环核对页面、后台和重启后的状态。0.1 预览版开放试用。 |
| LinkedIn（ZH） | 我们开源了 Agent Test Kit 的 0.1 预览版。它针对三个日常测试痛点：一次性脚本没有复用、按改动选测试漏掉配置和插件装配、只点页面不验证后台和重启后状态。提供共享业务步骤与步骤清单、五步验收闭环、按改动挑测试，以及一套可直接替换的默认配置（默认浏览器驱动、Linux 资源限制、参考适配器）。 |

## 文案口径护栏

| 可以说 | 不要说 |
|---|---|
| “解决三个测试痛点：脚本不复用、按改动选测太粗、点了不算通过” | “又一个 E2E 运行器” |
| “0.1 预览版，已在参考项目中验证可用” | “生产就绪”或“已在海量业务验证” |
| “7/7 条参考业务场景在隔离测试服务上全绿” | “任何应用拿来就能跑通” |
| “默认配置可以替换” | “零配置” |
| “共享一套业务步骤库” | “Playwright 即插即用替代品” |
| “外部接入、回放稳定性和接口稳定性仍在打磨” | “行业标准 / 大厂验证过” |