# Agent Test Kit

[English](README.md) | 中文

<p align="center">
  <img src="./assets/hero-zh.png" alt="Agent Test Kit — 增量、语义化、可复用测试治理框架" width="100%" />
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="#quickstart">快速开始</a> ·
  <a href="#how-it-works">工作原理</a> ·
  <a href="#opinionated-defaults">默认配置</a> ·
  <a href="#alpha-maturity">Alpha 状态</a>
</p>

<p align="center">
  <img alt="状态：alpha" src="https://img.shields.io/badge/status-0.1%20alpha-7c3aed" />
  <img alt="Node 24+" src="https://img.shields.io/badge/node-24%2B-0f172a" />
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-0f766e" />
  <img alt="默认载体：ego-lite" src="https://img.shields.io/badge/carrier-ego--lite-0369a1" />
</p>

**增量测试 · 语义化测试 · 可复用测试 —— 面向 AI 应用的测试治理框架。**

AI Coding Agent 交付功能的速度，已经快过人工逐项验收的速度。只点一下按钮不算测试通过：按钮可能点得动，后端写入却失败了；页面能刷新，状态却丢了；失败后只有终端滚屏，没有可追溯证据。

Agent Test Kit 同时解决三件事：

1. **增量测试** —— 每次变更只路由到可能受影响的域、子标签和分层，覆盖静态 import 图看不到的配置、动态装配与 escalation 路径。
2. **语义化测试** —— 用业务语义 `flows` 描述用户意图（以 `data-testid` 为锚点），再按阶段组合成 journey，而不是在用例里写裸 DOM 点击链。
3. **可复用测试** —— 一套 flow 库、catalog、adapter 和影响面映射被多条 journey、多个车道和多个 profile 复用；新场景从同一模板脚手架生成。
4. **闭环验证** —— 同时验证实时界面、后端读回、零运行时错误、刷新/重启持久化、恢复路径与清理。

它**有意保持强默认**：UI 默认用 ego-lite，Linux 上用 cgroup 做资源围栏，DSH 作为参考适配器；同时保留替换入口，方便不同技术栈的团队接入。

---

## 三大核心支柱

**增量 · 语义化 · 可复用。** Agent Test Kit 的其他能力都服务于一件事：让这三个属性在 AI 构建的软件上真正成立。

| 支柱 | 含义 | 带来什么 |
|---|---|---|
| **增量测试** | 变更通过 `tests/impact-domains.yaml` 路由到准确的域、子标签和分层（`unit` / `replay` / `journeys`），覆盖配置、escalation glob、replay spec 与 journey 映射。 | 只跑变更可能影响的内容；未映射模块和旅程会被 lint 拦截，路由表不会静默漂移。 |
| **语义化测试** | 测试表达业务意图：可复用 flows（`loginWithCredentials`、`selectOrCreateWorkspace` 等）通过 `data-testid` 锚点驱动界面，journey 将 flows 组合成明确阶段。 | 测试可读、抗 UI 重构；失败直接指向失败阶段，而不是某条选择器。 |
| **可复用测试** | 一套 flow 库服务所有 journey、车道与 profile；`FLOWS-CATALOG.md` 从 flows 自动生成；adapter、分层和 escalation 只声明一次。 | 新场景由现有部件组合，而不是长出第二套测试栈。 |

### 建立在支柱之上的保障

| 保障 | 机制 |
|---|---|
| 闭环真实性 | 五阶段旅程契约：`setup` → `act` → `assertLive`（界面 + 后端）→ `persistenceCheck`（reload/restart）→ recovery + cleanup；`act(ui)` 不持有 adapter 写权限。 |
| 零静默运行时错误 | `armEgoRuntimeCapture` 捕获 pageerror、console.error、失败请求和意外 5xx。 |
| AI 应用确定性 | 无密钥 mock Messages API + replay/黄金证据路径。 |
| Agent 友好治理 | AST lint + 影响面漂移检查 + catalog 新鲜度 + 通用 `test-governance` skill 工作流。 |
| 本地运行安全 | ego-lite 默认载体、Linux cgroup 资源预算、重任务串行槽位；每一层都保留替换入口。 |

> **它不只是浏览器封装。** 核心模型是“**journey 即契约**”：增量路由决定跑什么，语义 flows 决定怎么做，可复用 journey 组合出证明，载体与适配器保持实现可替换。

---

## 架构

<p align="center">
  <img src="./assets/architecture.png" alt="架构图 — 一次变更、一次路由决策、三层执行" width="100%" />
</p>

- **影响面路由（Impact Router）**：把变更文件映射到域/子标签，分层选出 `unit` / `replay` / `journeys`，同时报告未映射模块，防止映射表悄悄腐烂。
- **Flows**：语义交互层，以 `data-testid` 为锚点、可复用、带类型；`FLOWS-CATALOG.md` 由代码自动生成。
- **Journeys**：五阶段闭环契约，每一步都必须有可验证结果。
- **Adapters**：暴露后端读回、鉴权、预置/清理和重启钩子。
- **Carriers**：负责驱动 UI。参考默认是 **ego-lite**；核心提供窄接口 `UiFlowSession`（`byTestId`、`locator`、`evaluate`、`keyboardPress`、运行时错误捕获）。
- **Evidence**：记录失败阶段诊断与 artifacts，让 Agent 或工程师不用盲猜、盲重跑。

---

## 闭环旅程契约

<p align="center">
  <img src="./assets/closed-loop.png" alt="五步闭环旅程契约" width="100%" />
</p>

| 阶段 | 必须证明什么 | 失败提示 |
|---|---|---|
| **01 Setup** | 预置数据、鉴权、适配器前置条件就绪 | 检查 adapter 的 env/seed/auth，不硬编码既有状态 |
| **02 Act** | 只通过 `UiFlowSession` 和 flows 驱动界面 | 把脆弱 DOM 操作下沉到 `tests/flows/*.flow.ts` |
| **03 Assert Live** | 可见 UI 与后端状态一致；零运行时错误 / 5xx | 核对实时 UI 与后端读回是否一致 |
| **04 Persistence** | reload 或重启载体，等待就绪后再次验证 UI + 后端 | 修复持久化写入或启动恢复逻辑，禁止用 sleep 掩盖 |
| **05 Recovery + Cleanup** | 执行负向/恢复路径并恢复数据 | 清理必须放在 `finally`，失败时也执行 |

失败信息结构化输出：

```text
FAILED PHASE: persistenceCheck
DIAGNOSTICS: state did not survive carrier restart
ARTIFACTS: screenshot / log / trace paths
NEXT HINT: verify backend persistence and startup hydration
```

---

## 真实运行，真实证据

<p align="center">
  <img src="./assets/terminal-demo.png" alt="真实基线输出 — 7/7 条闭环通过，keyless mock LLM 响应 4 次" width="86%" />
</p>

在 DSH 参考集成中，7 条闭环旅程在隔离源目标 `:3091` 上全部通过，包括真实插件 bundle 开关与重启持久化、工作区/会话生命周期、设置开关持久化，以及带无密钥 mock LLM 的会话导出（共响应 4 次）：

| 旅程 | 证明了什么 |
|---|---|
| `auth.persistent-token-restart` | launch-token 鉴权签发的持久 cookie 在载体重启后仍有效 |
| `workspace-chat.lifecycle` | 工作区分组、会话创建、界面布局与持久化 |
| `sidebar-right.docking-persistence` | 右侧栏 docking/fullscreen 布局在重启后保持 |
| `session-export.lifecycle` | 导出对话框默认项/字段校验、brief 导出与取消路径 |
| `settings.proactive-and-resident` | 主动代理开关重启后保持，且只保留一个常驻目标 |
| `skills-plaza.browse-and-toggle` | 技能中心健康检查 + 真实插件 bundle 开关重启后保持 |
| `knowledge.nav-and-smoke` | 知识库导航与 API 支撑的页面正常渲染 |

> 参考运行结果是真实的；但项目整体仍是 **alpha**。已固化与仍在打磨的内容见 [Alpha 成熟度](#alpha-maturity)。

---

<a id="how-it-works"></a>

## 工作原理

### 1. 声明影响面路由

`tests/impact-domains.yaml` 是“这次改动到底要跑什么”的单一事实源：

```yaml
escalation:
  - tests/test-kit.config.ts
  - tools/agent-test-kit/**
domains:
  chat:
    paths:
      - src/chat/**
      - tests/flows/chat.flow.ts
    tiers: [unit, replay, journeys]
    journeys:
      - session-export.lifecycle
```

路由覆盖静态 import 图看不到的变更：配置文件、动态插件装配、bundle 以及 escalation glob。它还会报告 **未映射模块** 和 **未映射旅程**，让映射表不会静默失效。

### 2. 写语义 flows，而不是点击链

```ts
// tests/flows/auth.flow.ts
export async function loginWithCredentials(ui: UiFlowSession, creds: LoginCredentials) {
  await ui.goto('/login')
  await ui.byTestId('auth-username-input').fill(creds.username)
  await ui.byTestId('auth-password-input').fill(creds.password)
  await ui.byTestId('auth-submit-btn').click()
  await ui.byTestId('app-shell').waitFor?.({ state: 'visible', timeout: 10000 })
}
```

在组件里补稳定的 `data-testid` 锚点，保持 flow 小而可复用，然后重新生成 `FLOWS-CATALOG.md`。

### 3. 生成闭环旅程

```bash
test-kit new-journey --domain auth --id auth.login-persistence --tier both
```

生成的旅程自带 `setup`、`act`、`assertLive`、`persistenceCheck`、`negativeOrRecovery`、`cleanup` 全套阶段。

### 4. 让 CI 只跑该跑的层

- **PR CI**：框架单测 + 包构建 + `affected --plan` + 受影响的 `unit` 用例。
- **Replay**：门控 job —— 只有影响计划确实选中 replay spec 时，才构建 `apps/web`、安装 Chromium 并运行。
- **Journeys**：闭环旅程逐条执行，证据按旅程归档。

---

<a id="quickstart"></a>

## 快速开始

> **Alpha 打包说明：** `@dsh/agent-test-kit` 正在准备首次开源发布；在正式发布到 npm 之前，请从仓库内直接运行（或本地构建后 `npm pack`）。

### 在本仓库内运行

```bash
# 1. Run framework unit tests and build the packable CLI + types
pnpm --dir tools/agent-test-kit test
pnpm --dir tools/agent-test-kit run build

# 2. Scaffold a project with flows, journey, impact map, catalog, CI snippets
node tools/agent-test-kit/bin/test-kit.mjs init --dir ../my-app

# 3. Verify governance
node tools/agent-test-kit/bin/test-kit.mjs lint --config ./tests/test-kit.config.ts
node tools/agent-test-kit/bin/test-kit.mjs gen-catalog --check --config ./tests/test-kit.config.ts
node tools/agent-test-kit/bin/test-kit.mjs affected --plan --config ./tests/test-kit.config.ts
```

### 计划中的安装方式（npm 发布后）

```bash
pnpm add -D @dsh/agent-test-kit
pnpm exec test-kit init
pnpm exec test-kit affected --plan
```

### 验证包本身

```bash
pnpm --dir tools/agent-test-kit run build
node tools/agent-test-kit/dist/core/cli.js --help
npm pack --dry-run --json   # run inside tools/agent-test-kit; confirms dist/bin/templates/skills ship
```

---

## 命令

| 命令 | 作用 |
|---|---|
| `test-kit init` | 生成 `tests/` 配置、影响面映射、示例 flow、journey（含 index 与 ego runner）、catalog、CI 片段和通用治理技能 |
| `test-kit new-journey` | 生成符合五步契约的旅程骨架 |
| `test-kit gen-catalog` | 生成或 `--check` 检查 `tests/FLOWS-CATALOG.md`，并提取 `data-testid` hints |
| `test-kit lint` | AST 规则、catalog 新鲜度、影响面漂移、载体/Playwright 禁令 |
| `test-kit affected --plan` | 只打印影响计划，不执行测试 |
| `test-kit affected` | 执行受影响分层；支持 `--tier`、`--skip-carrier`、`--json`、`--base`、`--changed` |

### `affected --plan` 输出示例

```text
Changed files (6): packages/client/ui-conversation/src/..., tests/flows/chat.flow.ts
Escalated: yes (tests/flows/_shared.ts)
Matched domains: auth, chat, knowledge, settings, sidebar, skills-plugins, workspace
Selected tiers: unit, replay, journeys
Selected journeys:
  - session-export.lifecycle (both)
  - workspace-chat.lifecycle (both)
```

---

<a id="opinionated-defaults"></a>

## 最佳实践默认配置

默认配置不是“顺手带的”，而是把我们验证过的最佳实践固化下来：

| 默认项 | 为什么这么选 | 覆盖入口 |
|---|---|---|
| **ego-lite 载体** | 真实 CDP 事件 + 运行时错误捕获；单一载体保持旅程一致 | 用 `EGO_BROWSER_EXE` 改可执行文件路径；用自定义 runner/adapter 换其他载体 |
| **DSH 参考适配器** | 一个完整的真实适配器（launch-token 鉴权、Typert RPC 读回、磁盘回退、重启），可直接照抄改造 | 把 `tests/adapters/dsh.adapter.ts` 换成你的应用 adapter |
| **cgroup 资源预算**（Linux） | 内核级约束整个进程树的内存/swap/CPU，单个失控任务不会冻结整台机器 | `serial-heavy.sh` 分档 `--light`/`--medium`/`--heavy`；没有 cgroup v2 的宿主可设 `DSH_DISABLE_CGROUP=1` 直跑 |
| **无密钥 mock LLM** | 给 AI 应用确定性的对话轮次，不依赖真实 API Key，也不受模型随机性影响 | 替换 mock 端点，或使用项目自有 fixture |
| **严格载体策略** | `enforceCarrier: 'ego'` + `disablePlaywright: true`，防止第二套测试栈慢慢混进来 | 项目确有需要时显式修改配置 |

为什么既有 Vitest/Node 的参数，还要 cgroup？`maxWorkers`、`--max-old-space-size` 是工具层的合作式限制，主要覆盖 JS 堆；cgroup 约束的是整个 scope，包括 native 工具和子进程。详见 [为什么需要资源围栏](./docs/resource-fence.md)。

---

<a id="alpha-maturity"></a>

## Alpha 成熟度

**状态：0.1 alpha —— 内部可用、已有真实验证，但还不是成熟的通用标准。**

### 现在已经具备

- 通用 CLI 内核：`init`、`new-journey`、`gen-catalog`、`lint`、`affected`。
- 影响面路由：覆盖 escalation glob、动态装配路径、replay spec 和 journey 映射。
- 多 profile journey runner + 无密钥 mock LLM + 7 条全绿参考闭环旅程。
- 证据沉淀（阶段诊断、截图/日志 artifacts）和结构化失败提示。
- 独立包构建：`dist/*.js`、`dist/*.d.ts`、双模式 `bin`、`templates/` 与 `skills/` 随包；已验证 `npm pack --dry-run`。
- PR CI 包含框架单测、包构建、affected plan、affected unit 用例和门控 replay job。

### 仍在打磨

- 首个外部项目验证（除 DSH 参考集成外的第二个真实接入方）。
- hosted runner 上完整 build + Chromium + replay 路径的实跑观察（门控路径已验证，重路径等待第一个命中 replay 的 PR）。
- 更多文档与示例（外部适配器指南、最小示例应用）。
- API 稳定性：1.0 之前不承诺稳定，alpha 版本之间可能有破坏性调整。
- 为不使用默认栈的团队提供更可选的载体/资源包装抽象。

### 适合谁

- 使用 Coding Agent、希望测试真正证明行为而不只是操作 DOM 的团队。
- 偏好**强默认最佳实践**（ego-lite + cgroup + 参考适配器）的团队。
- 能读懂 TypeScript 配置并能为自己的应用编写 adapter 的平台工程师。

### 暂时不适合谁

- 期待完整测试管理后台/多租户看板的团队。
- 想要零配置即插即用 Playwright 替代品的团队。
- 今天就需要稳定 1.0 API 承诺的团队。

---

## 仓库地图

- [`core/`](./core) —— 通用内核（journeys、影响面路由、catalog、lint、init、CLI）。
- [`templates/run-ego-journey.mjs`](./templates/run-ego-journey.mjs) —— `init` 生成的 ego-lite runner 模板。
- [`skills/test-governance.generic.md`](./skills/test-governance.generic.md) —— 给 Agent 的受治理测试工作流说明。
- [`tests/`](./tests) —— 框架单测（8 个文件 34 个用例）。
- [`docs/launch-copy.zh.md`](./docs/launch-copy.md) —— GitHub About/topics/Release/宣传文案（中英双语）。
- 宿主仓库内：[DSH 参考适配器](../../tests/adapters/dsh.adapter.ts)、[DSH 配置](../../tests/test-kit.config.ts)、[影响面映射](../../tests/impact-domains.yaml)、[7 条旅程](../../tests/journeys)、[flows](../../tests/flows)。

## 贡献与反馈

当前是 alpha 阶段：带最小复现的 issue 比功能许愿更有价值。如果你在自己的项目里试用了它，欢迎反馈：(1) 你使用的 adapter/载体；(2) 执行 `init` 时最先卡住的两个地方；(3) 你最希望这套框架帮你更容易写出的那条 journey。

## 许可证

MIT © 2026 DeepSeek