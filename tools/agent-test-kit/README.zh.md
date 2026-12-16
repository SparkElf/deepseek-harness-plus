# Agent Test Kit

[English](README.md) | 中文

<p align="center">
  <img src="./assets/hero-zh.png" alt="Agent Test Kit — 可复用业务流 · 增量化测试 · 真实模拟用户闭环操作" width="100%" />
</p>

**面向 AI 时代的语义化、可复用、增量化测试管理框架。**

Agent Test Kit（`@dsh/agent-test-kit`）将 AI 编写的零散验证脚本沉淀为可治理、可复利的工程测试资产，并通过自动化 Lint 规则与 CI 门禁确保持续演进。

---

## 为什么 AI 编写的端到端测试难以持续维护

当 AI 编程助手临时生成验证脚本时，研发团队往往会迅速陷入三类困境：

- **一次性脚本泛滥：** 每个任务都会新增一个 `*-verify.mjs`，从头重写登录、页面跳转和弹窗定位逻辑。只要调整一个按钮，几十个脚本同时失效。
- **测试范围盲选：** 静态依赖图无法感知配置文件、插件挂载和运行时注入，导致每次提交要么遗漏回归风险，要么被迫在 CI 中全量运行测试。
- **“假绿”通过：** 脚本在界面上点完一轮便以退出码 `0` 结束，却对控制台报错、网络请求失败或刷新页面后状态丢失视而不见。

---

## 三大核心能力

### 1. 可复用业务流（`tests/flows/*.flow.ts`）
将业务动作（如 `login`、`createWorkspace`、`togglePlugin`）封装为基于 `data-testid` 锚定的参数化语义函数，彻底替代分散在各处的脆弱点击链。
- `test-kit gen-catalog` 自动生成并校验 `FLOWS-CATALOG.md`，让人和 AI Agent 在编写新测试前先检索复用已有积木。
- 当界面结构变化时，只需修复**单个**业务流模块，所有引用它的测试场景即可同步恢复。

### 2. 增量化测试（`tests/impact-domains.yaml`）
建立源码目录、配置文件与动态插件注册到单元测试、浏览器回放及业务验收链路的精确影响映射。
- `test-kit affected --plan` 根据当前代码变更计算最小受影响测试集，并在执行前输出每条用例的触发依据。
- `test-kit lint` 在代码合入 `master` 前自动拦截未映射的变更区域与一次性验证脚本。

### 3. 真实模拟用户闭环操作
每条验收链路均在真实浏览器中依次走通五个严格阶段，并在失败时自动留存步骤级诊断信息、控制台/网络日志与现场截图：

| 阶段 | 核心验证门禁 | 失败排查定位 |
|---|---|---|
| **01 准备（Prepare）** | 初始化测试数据、鉴权会话与运行环境 | 检查 Adapter 环境初始化、数据预置或登录步骤 |
| **02 执行（Act）** | 仅通过共享语义业务流在真实浏览器中模拟用户操作（剥离底层写操作句柄） | 排查泄漏到 `tests/flows/*.flow.ts` 之外的脆弱选择器或裸点击 |
| **03 实时核验（Check Live）** | 校验实时 UI 与后端状态一致，且无控制台、网络请求或服务端报错 | 排查界面渲染偏差或未捕获的接口/运行时异常 |
| **04 重启核验（Check After Restart）** | 刷新页面或重启应用，验证状态与会话持久化 | 检查存储持久化、会话 Cookie 或启动水合逻辑（避免写死 `sleep`） |
| **05 恢复与清理（Recover & Clean Up）** | 验证异常恢复路径，并在失败后完整清理测试产物 | 检查 Teardown 钩子与幂等清理逻辑 |

---

## 快速开始

> **0.1 预览版说明：** 在 1.0 npm 正式版 API 收敛期间，你可以直接从本仓库构建并运行 `@dsh/agent-test-kit`。

### 从本仓库运行

```bash
# 1. Run framework unit tests and build the CLI + type declarations
pnpm --dir tools/agent-test-kit test
pnpm --dir tools/agent-test-kit run build

# 2. Scaffold flows, journey template, impact map, catalog, and CI hooks into a target app
node tools/agent-test-kit/bin/test-kit.mjs init --dir ../my-app

# 3. Run governance checks and preview change-based incremental test selection
node tools/agent-test-kit/bin/test-kit.mjs lint --config ./tests/test-kit.config.ts
node tools/agent-test-kit/bin/test-kit.mjs gen-catalog --check --config ./tests/test-kit.config.ts
node tools/agent-test-kit/bin/test-kit.mjs affected --plan --config ./tests/test-kit.config.ts
```

### 规划中的 npm 工作流

```bash
pnpm add -D @dsh/agent-test-kit
pnpm exec test-kit init
pnpm exec test-kit new-journey <journey-name>
pnpm exec test-kit affected --plan
```

---

## Core / Adapter 解耦架构

Agent Test Kit 将与业务无关的核心引擎 `core/` 与项目适配器（`tests/test-kit.config.ts` 和 `tests/adapters/<app>.adapter.ts`）解耦，团队无需重写现有技术栈即可接入测试治理：

| 架构层 | 默认策略 | 自定义方式 |
|---|---|---|
| **浏览器驱动** | 默认使用 `ego-lite` 单一驱动捕获浏览器事件与运行时错误 | 设置 `EGO_BROWSER_EXE` 或接入自定义 Runner / Adapter |
| **应用适配器** | 标准化鉴权、后端状态校验与应用重启生命周期接口 | 按需实现 `tests/adapters/<app>.adapter.ts` |
| **资源限额** | Linux 内存、Swap 与 CPU 档位限制（`light` / `medium` / `heavy`） | 选择预设档位，或在不支持的宿主机上关闭限制 |
| **模拟 AI 服务** | CI 环境下提供确定性、无需外部 API Key 的模拟对话响应 | 在测试配置中指向自定义的 Mock 或 Fixture 服务 |
| **驱动统一规范** | 防止多套冲突的测试框架重新混入代码库 | 如有特殊需求，可在 `test-kit.config.ts` 中显式覆盖 |

---

## 目录结构与开源协议

- [core/](./core) — 核心引擎、影响域路由、目录生成器、Linter 与 CLI。
- [templates/](./templates) — 标准五阶段真实模拟用户浏览器验收执行模板。
- [skills/](./skills) — 面向 AI 编程助手的工作流 Skill（`test-governance.generic.md`），自动约束业务流复用与影响域映射。
- [tests/](./tests) — 框架单元测试套件。

MIT © 2026 DeepSeek
