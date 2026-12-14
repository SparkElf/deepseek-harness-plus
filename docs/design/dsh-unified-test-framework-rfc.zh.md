# RFC v3.1：统一测试治理与闭环框架设计（Core/Adapter 解耦 × ego-lite 唯一载体版）

[English](dsh-unified-test-framework-rfc.md) | 中文

- 日期：2026-12-14（Asia/Shanghai）。
- 任务：tree=tree-7e981fc903f7622c / task=unified-test-framework-rfc。
- 状态：**定稿 v3.1**。v3 经多 Agent 评审并对仓内实际门禁与配置完成交叉核验；v3.1 按用户令修订为 ego-lite 唯一载体。Phase 0–3 按 §5 分阶段实施，每阶段单 PR。
- 方法：monorepo 实读（deepseek-harness-plus，master）＋ ego lite v2.2.1 CLI 与内嵌 Node 实证（证据归档 /root/.dsh/evidence/test-kit-framework/）。
- 口径权威：本文件；实施细节以 tools/agent-test-kit/core/ 源码与 tests/test-kit.config.ts 为准。

## 修订记录（v3 → v3.1）

用户令（原话）：「按要求全面禁用 Playwright、强制统一使用 ego-lite」。v3 原文以 Playwright Test 作无头 CI 底层并保留 pwPage 逃生口，与该令冲突；v3.1 修订如下：

1. **框架唯一载体＝ego-lite**：tools/agent-test-kit 不依赖、不 import `@playwright/test` / `playwright` / `playwright-core`；CarrierSession 单载体 ego，原生逃生口＝egoPage/cdp（删 pwPage/browserPage）；defineJourney tier 语义改为 `'ci-ego' | 'real-carrier' | 'both'`。
2. **ego headless/Linux 实证（v2.2.1）**：`ego-browser --help` 全量与 `help nodejs` 无 headless 旗标/主题；内嵌 Node 实测 `help("taskSpace")` 签名 `taskSpace(nameOrId,{profileId?})`，唯一选项 profileId；guide 标注 (windows)，明载「It is not Playwright」「Do not import Playwright or launch another browser」；install 参考仅 macOS/Windows。**结论：无 headless、无 Linux 载体，不假装有。**
3. **CI 载体决策**：ci-ego 车道＝Windows self-hosted ego runner（本机 Windows 11 可承载；runner 注册属基础设施变更，需用户批准，登记 pending task）。注册前闭环层＝本地 :3091 ego 门禁（serial-heavy 持锁），GitHub ubuntu CI 只跑 unit/replay 层与 `affected --plan`。
4. **AST 门禁红线**：tools/、tests/flows/、tests/journeys/ 禁 import `@playwright/test` / `playwright-core`（零例外，含 `import type`）；verify-verify-kit-usage 语料扩至 tools/agent-test-kit/。
5. **窄豁免保留不动**：base 仓 tests/{plus-web,bot-scope-web,bot-self-profile-web} CI-only Playwright 门禁（本地禁跑）＋ record-browser-gif / online-exam / online-course 专项豁免（house AGENTS 明载）。
6. **运行时错误捕获补实**：真 ego Page 无 Playwright 式事件发射器；core/ego-runtime-capture.ts 以 `page.cdp` ＋ `page.events()`（读清 CDP 缓冲）臂挂 Runtime/Log/Network（先 `egoAutomated.disable` 解除 console 隐藏），映射 pageerror / console.error / http-5xx / requestfailed，经 createEgoSession 的 runtimeErrorSource 注入，引擎相位边界先 flush 后 drain。

## 1. 核心架构原则：通用内核 + 项目适配

### 1.1 仓库落点与工作区门禁避坑（实证修正）

经核验 [pnpm-workspace.yaml](../../pnpm-workspace.yaml)、[verify-package-dependencies.ts](../../scripts/verify-package-dependencies.ts)、[verify-product-use.ts](../../scripts/verify-product-use.ts) 与 [vitest.config.ts](../../vitest.config.ts)，仓库内 `packages/*/*` 目录全部强制受以下门禁管控：

- verify-package-dependencies（PR CI `Checks` 必跑）扫描 `packages/*/*/package.json` 校验 Client/Host 导出面与发布依赖规则；
- verify-product-use 仅允许测试支持包落在 `packages/test-support/`；
- vitest.config.ts 对 `packages/*/*/src/**/*.{ts,tsx}` 要求单文件 **100% 覆写率**。

因此统一框架内核不放 `packages/support/agent-test-kit`；正确落点比照仓内现有私有顶层工具包 `benchmarks/` 与 `website/`：

- **内核位置**：`tools/agent-test-kit/`（顶层私有工具包，package.json 标记 `"private": true`，挂入 pnpm-workspace.yaml，完全独立于 `packages/*/*` 与 npm 发布/覆写率门禁）。`core/` 零项目硬编码：defineJourney 契约引擎、CarrierSession 单载体薄适配、ego-runtime-capture、impact-domains 增量路由器、gen-catalog、new-journey 脚手架、init 冷启动器、可配置 AST 门禁，以及通用版 test-governance Skill。
- **DSH 本仓专属适配位置**：`tests/test-kit.config.ts` ＋ `tests/adapters/dsh.adapter.ts`（对接 `:3091/:3080`、verify-kit、`/root/.dsh/evidence/`、apps/web/tests/scaffold.ts 回放、scripts/change-scope.ts、serial-heavy.sh）。
- **TypeScript 编译面隔离**：`tools/agent-test-kit/` 与 `tests/flows/`、`tests/journeys/` 使用独立 tsconfig.json（纯 Node＋DOM 类型，零 Playwright 类型或运行时依赖），禁止直接 import `@deepseek-ai/dsh-client-*` 或 Cordis Host `Context` 合并类型；与 DSH 的交互全部经 HTTP/CLI/文件边界走 dsh.adapter.ts，延续 [apps/web/tests/README.md](../../apps/web/tests/README.zh.md) 的隔离原则。

### 1.2 整体架构流向

```mermaid
flowchart TD
    Config["项目配置: tests/test-kit.config.ts + AppAdapter"] --> Router["Core 增量路由器: test-kit affected"]
    Diff["变更采集: 内置 git diff 或 change-scope.ts"] --> Router
    DomainYaml["tests/impact-domains.yaml (单一事实源 + 分层防漂移门禁)"] --> Router

    Router -->|"unit / replay (可配置命令)"| CustomTiers["本仓: Vitest 单测 + dsh-llm-replay / 其他项目: Jest/Pytest"]
    Router -->|"journeys 层"| Engine["Core: defineJourney() 薄契约包装"]

    Engine -->|"ci-ego 车道"| CiEgo["Windows self-hosted ego runner (注册前本地门禁代跑)"]
    Engine -->|"real-carrier 车道"| EgoKit["ego-browser :3091 隔离靶机 (本仓复用 verify-kit)"]

    Engine -->|"act(ui) 物理剥离写权限"| Flows["tests/flows/*.flow.ts (语义复用 + data-testid)"]
    Flows --> Session["Core: CarrierSession (单载体 ego + egoPage/cdp 逃生口)"]
    Session --> Capture["Core: ego-runtime-capture (page.cdp + page.events 缓冲)"]

    Agent["Agent 交互面: 两层 Skill + FLOWS-CATALOG.md + init + 结构化诊断"] -.->|"先查再写"| Flows
    AstGate["Core+项目 AST 门禁 (pre-commit + CI)"] -.->|"拦裸脚本 / Playwright / 未映射域 / 目录过期"| Flows
```

## 2. 通用内核设计（tools/agent-test-kit/core/ — 跨项目可迁移部分）

### 2.1 项目适配契约 test-kit.config.ts 与 AppAdapter

所有环境、载体、后端状态读取与鉴权差异全部收敛到配置接口，内核不出现任何 `dsh`、`cordis` 或 `/root/.dsh/` 字样：

```ts ignore-check
export interface AppAdapter<TEnv = unknown> {
  resolveEnv?(options?: { carrier?: 'ego'; journeyId?: string }): Promise<TEnv> | TEnv
  restartApp?(env: TEnv, ui?: UiFlowSession): Promise<void>
  waitForReady?(ui: UiFlowSession, env: TEnv): Promise<void>
  seedState?(env: TEnv): Promise<void>
  cleanupState?(env: TEnv): Promise<void>
  /** 供 assertLive / persistenceCheck 调用的独立只读后端探针（API / DB / 本地文件） */
  readBackendState<T>(query: string, env: TEnv): Promise<T>
  authenticate?(ui: UiFlowSession, role: string, env?: TEnv): Promise<void>
}

export interface TestKitConfig<TEnv = unknown> {
  baseUrl: string
  evidenceDir: string                        // 本仓为 /root/.dsh/evidence/journeys
  governedRoots?: readonly string[]          // 必须显式归属 Domain 的高风险源码根
  staticLeafPatterns?: readonly string[]     // 纯工具/静态包走静态依赖图，免样板
  unmappedExempt?: readonly string[]
  gitDiffProvider?: () => Promise<readonly string[]>
  tiers: Readonly<Record<string, TierRunnerConfig>>  // 本仓: unit / replay / journeys
  lintRules?: readonly CustomAstRule[]
  enforceCarrier?: 'ego'
  disablePlaywright?: boolean
  adapter: AppAdapter<TEnv>
}
```

### 2.2 极薄 CarrierSession（单载体 ego + 原生逃生口）

基于 `ego-browser.exe skill`（v2.2.1）的实测事实（不可直接 Playwright `connectOverCDP()` 接管；核心 Page API 兼容 Playwright 子集，支持 `loc=css:`、`loc=role:button[name='...']`）：

- **不做最小公分母黑盒封装**：CarrierSession 只统一 `goto`、`reload`、`clearOriginStorage`、`byTestId`（转 `loc=css:[data-testid="..."]`）、`setViewportSize`（ego 无此方法时走 CDP `Emulation.setDeviceMetricsOverride`）、`drainRuntimeErrors` 与截图取证。
- **原生逃生口＝session.egoPage**（ego Page/cdp 句柄）；约定 tests/flows/*.flow.ts 一旦使用逃生口，必须按 `session.carrier` 分支实现或显式标注载体限制。
- **运行时解耦守卫**：defineJourney 注册器与 `@playwright/test` 运行时彻底解耦，ego 侧加载闭环文件绝不间接 import `@playwright/test`（portability.spec 静态断言＋import 闭包扫描实证）；执行链（journey/carrier-session/ego-runtime-capture/types 与 DSH 执行配置）只 import node 内建与相对模块——ego 经 UNC 加载 WSL 文件时无法解析 pnpm 符号链接包，裸包依赖一律留在 WSL/CI 侧门禁路径。

### 2.3 defineJourney() 闭环契约与防造假隔离

不自造重 Runner；闭环执行层是 core 内薄执行循环（setup→act→assertLive→persistenceCheck→negativeOrRecovery→cleanup），载体唯一 ego：

```ts ignore-check
export type JourneyTier = 'ci-ego' | 'real-carrier' | 'both'

export interface JourneyDefinition<TState = void> {
  id: string                              // 如 "auth.persistent-token-restart"
  domain: string
  title: string
  tier: JourneyTier                       // ci-ego=CI ego 车道; real-carrier=本地真机; both=双车道
  tags?: readonly string[]
  mutatesState?: boolean                  // 默认 true
  nonMutationReason?: string              // mutatesState === false 时必填（≥8 字符）

  setup(env: SetupContext): Promise<TState>
  /** 【防造假隔离】入参仅含 UiFlowSession 与 state，冻结代理剥离 adapter 写权限与 fs 句柄 */
  act(ui: UiFlowSession, state: TState): Promise<void>
  /** 自动校验 0 pageerror / 0 console.error / 0 未预期 5xx / 0 requestfailed */
  assertLive(ctx: ReadVerifyContext, state: TState): Promise<void>
  /** mutatesState !== false 时强校验非空；内部须同时断言 UI 状态 + readBackendState 持久化 */
  persistenceCheck?: {
    mode: 'reload' | 'restart-carrier'
    waitForReady?(ui: UiFlowSession, state: TState): Promise<void>
    assertAfterRecovery(ctx: ReadVerifyContext, state: TState): Promise<void>
  }
  negativeOrRecovery?: (ctx: ReadVerifyContext, state: TState) => Promise<void>
  cleanup(env: SetupContext, state: TState): Promise<void>
}
```

### 2.4 运行时错误捕获（ego-runtime-capture）

真 ego Page 无 `.on()` 事件发射器；`page.events()` 读清本页缓冲的 CDP 事件。`armEgoRuntimeCapture(page)` 先 `egoAutomated.disable`（解除 page session 对 console 的 CDP 隐藏），再 Runtime/Log/Network.enable，泵询缓冲并映射：Runtime.exceptionThrown→pageerror、Runtime.consoleAPICalled(error)→console.error、非 network 源 Log.entryAdded(error)→console.error、Network.responseReceived≥500→http-5xx、非 canceled Network.loadingFailed→requestfailed。捕获句柄经 `createEgoSession(page,{runtimeErrorSource})` 注入；引擎在每个相位边界先 `await flushRuntimeErrors()` 再 drain，allowed5xxPatterns 在 session 合并层过滤。项目可经 allowedRuntimeErrorPatterns 显式豁免已归因的第三方运行时噪声（如浏览器扩展 chrome.runtime.onMessage 异步监听器在导航时产生的 message-channel 关闭伪影），匹配 message 或 url；应用自身的 pageerror/console.error 仍须红灯。

### 2.5 通用增量路由与分层防漂移门禁

- **单一事实源 tests/impact-domains.yaml**：支持 escalation（命中根配置升级全量）、paths glob、journeys 子标签（如 `chat.abort`），以及各项目自定义 tiers 映射。
- **实用化防漂移门禁（针对 125+ 存量包优化）**：tests/journeys/*.journey.ts、downstream/packages/plugins/*、packages/bundle/* 以及高耦合/UI 域（governedRoots）必须显式归属到具体 domain 或 unmappedExempt；纯工具/静态叶子包（packages/util/*、vendor/*、packages/test-support/* 等）经 staticLeafPatterns 显式声明走 vitest related 静态图，避免为上百个静态底层包手写海量样板配置。
- **漂移检查**：unmappedModules / unmappedJourneys / impact-unknown-journey / impact-unknown-tier 全量报错；FLOWS-CATALOG.md 新鲜度由 gen-catalog --check 守卫。

### 2.6 新项目冷启动能力与统一 CLI

- `test-kit init`：在新项目一键生成 tests/test-kit.config.ts、tests/flows/、tests/journeys/、tests/impact-domains.yaml 骨架、lefthook/CI 门禁模板与项目 Skill 占位。
- `test-kit affected [--plan] [--json] [--include-carrier] [--skip-carrier] [--tier] [--changed] [--base]`：计算并执行受影响测试；--plan 透明输出 changedFiles、matchedDomains、selectedTests（含 nonMutationReason 标注）。
- `test-kit new-journey --domain <d> --id <name> [--tier]`：生成五步闭环标准模板，禁止 Agent 白纸手写。
- `test-kit gen-catalog`：自动扫描 tests/flows/*.flow.ts 的 JSDoc 与签名，生成 tests/FLOWS-CATALOG.md。
- `test-kit lint`：执行通用＋项目扩展 AST 门禁、目录新鲜度校验，以及 impact-domains.yaml 覆盖完整性检查。

## 3. Agent 交互设计与两层 Skill 体系

1. **通用层 test-governance（随 agent-test-kit 分发，skills/test-governance.generic.md）**：先查再写 SOP（写测试前必先执行 `test-kit affected --plan` 并读取 tests/FLOWS-CATALOG.md）；先沉原语再写闭环（缺交互时先补前端 data-testid 与 flows 导出，禁止在用例里写裸点击链）；空项目冷启动 SOP（FLOWS-CATALOG.md 与 impact-domains.yaml 为空时，先扫描 governedRoots 建立初版域映射，从 1–2 条核心主链路沉淀首批 flows）；结构化失败诊断消费（按 FAILED PHASE / DIAGNOSTICS / ARTIFACTS / NEXT HINT 定位真因，persistenceCheck 失败直指状态未落盘，禁止加 waitForTimeout 掩盖）。
2. **项目补充层（DSH 本地收口，.agents/skills/test-governance/SKILL.md 唯一权威）**：收口 [AGENTS.md](../../AGENTS.md) 测试段、[docs/testing.md](../testing.zh.md)、verification 与 architecture-planning 第 23 条的冲突表述，只留唯一权威测试规范；项目补充层只声明 DSH 自己的启动端口、账号注入、dsh-llm-replay 与载体例外（CI-only 三套件＋专项豁免）。

## 4. deepseek-harness-plus 本仓专属适配明细

| 专属痛点 | 本仓 Adapter 落地实现 |
|---|---|
| **动态装配漏测** | tests/impact-domains.yaml 显式覆盖 packages/bundle/plus/cordis.patch.yml、packages/host/authentication-token 等动态装载路径；gitDiffProvider 复用 [scripts/change-scope.ts](../../scripts/change-scope.ts) |
| **已有资产接入** | tiers.replay 直接对接 [apps/web/tests/scaffold.ts](../../apps/web/tests/scaffold.ts)（dsh-llm-replay 无密钥回放），不推翻重写，由 test:affected 统一按域调度 |
| **真机载体与资源锁** | tests/adapters/dsh.adapter.ts 封装 [verify-kit](../../scripts/deploy/verify-kit/README.zh.md)（:3091 启动载体 / :3080 活载体）与只读后端探针（Typert Gateway RPC＋JSONL/runtime 磁盘回退）；journeys 层调度接入 [serial-heavy.sh](../../scripts/deploy/serial-heavy.sh) --heavy 持锁 |
| **存量脚本止血** | lintRules 追加本仓红线：拦截 tests/ 新增 *-verify.mjs / run-*.mjs / *.sh、硬编码 /root/projects/*、localhost:3080/3091/3000/19999 或明文凭据；接入 [lefthook.yml](../../lefthook.yml) pre-commit 与 [ci.yml](../../.github/workflows/ci.yml) Checks |
| **PR 验收联动** | 更新 [.github/pull_request_template.md](../../.github/pull_request_template.md) 与 dsh-pr-description Skill，要求贴出 `pnpm run test:affected --plan` 摘要 |

## 5. 分阶段实施路线（先本仓跑通，再随时可抽包）

| 阶段 | 核心产出 | 验收门槛 |
|---|---|---|
| **Phase 0：止血、清规范与存量盘点** | 收口 4 份冲突文档为唯一 test-governance；盘点存量 tests/*-verify.mjs 确定保留改写的核心链路清单；扩展 [verify-verify-kit-usage.ts](../../scripts/verify-verify-kit-usage.ts) 接入 lefthook pre-commit＋ci.yml Checks | 新增裸脚本在 pre-commit 与 PR CI 即刻拦截（负对照实证）；仓内测试规则唯一无歧义 |
| **Phase 1：Core/Adapter 建架＋双车道 Spike** | 在 tools/agent-test-kit/（非 packages/*/*）建立 core＋ego-runtime-capture 与 tests/adapters/dsh.adapter.ts、tests/test-kit.config.ts；拆分 flows.mjs 为首批 tests/flows/*.flow.ts 并上线 FLOWS-CATALOG.md；先跑通 1 条最小 auth 双车道 Spike | verify-package-dependencies、verify-product-use、test:coverage 全绿不冲突；证实 ego 侧零间接依赖 @playwright/test；同一段 auth 语义流在 ci-ego 车道（注册前本地代跑）与 :3091 ego 真机跑通 |
| **Phase 2：defineJourney()＋核心闭环落地** | 实现 act(ui) 权限隔离与结构化失败诊断；用 test-kit new-journey 落地 5–8 条核心闭环（登录与 Token 重启、会话与工具刷新恢复、工作区增删切换、设置跨重启、技能/插件切换） | 注入「删除 persistenceCheck」与「UI 假成功不落盘」两个负对照，均被框架准确红灯拦截 |
| **Phase 3：增量路由＋防漂移门禁＋旧债清零** | 上线 tests/impact-domains.yaml（含 unit＋replay＋journeys）、pnpm run test:affected --plan 与分级防漂移门禁；清理过期 *-3091-verify.mjs 与死路径 | 修改 authentication-token 或 cordis.patch.yml 时 --plan 精准命中对应分层；过期散装脚本清零（存活 legacy 验收脚本受门禁约束并披露）；验证 core/ 无 DSH 硬编码 |

实施披露：ci-ego 车道的 Windows self-hosted ego runner 注册属基础设施变更，需用户批准（pending task）；注册前 Phase 1 Spike 的 ci-ego 车道在本地 Windows ego 载体代跑，与 real-carrier 车道共用同一 ego 服务、不同调度入口，如实披露不假装有 Linux headless ego。存量 5 个存活 legacy 根脚本（box-retry / box-verify / dev3000-verify / env-ssh-acceptance×2）被 verify-kit 文档与 Agent Note 引用，保留并受 verify-verify-kit-usage 语法感知门禁约束；Phase 3 清零对象为过期 3091/3080 死脚本。
