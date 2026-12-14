# RFC v3.1: Unified test governance and closed-loop framework design (Core/Adapter split × ego-lite sole carrier)

English | [中文](dsh-unified-test-framework-rfc.zh.md)

- Date: 2026-12-14 (Asia/Shanghai).
- Task: tree=tree-7e981fc903f7622c / task=unified-test-framework-rfc.
- Status: **final v3.1**. v3 went through multi-agent review and cross-verification against the repository's actual gates and configuration; v3.1 revises it to the ego-lite sole carrier per the user's order. Phases 0–3 implement per §5, one PR per phase.
- Method: monorepo source reading (deepseek-harness-plus, master) + ego lite v2.2.1 CLI and embedded-Node empirical probes (evidence archived under /root/.dsh/evidence/test-kit-framework/).
- Wording authority: this file; implementation detail is owned by tools/agent-test-kit/core/ source and tests/test-kit.config.ts.

## Revision record (v3 → v3.1)

User order (verbatim): 「按要求全面禁用 Playwright、强制统一使用 ego-lite」 ("Fully disable Playwright as required and mandate unified use of ego-lite"). v3 used Playwright Test as the headless CI substrate and kept a pwPage escape hatch, which conflicts with that order; v3.1 revises as follows:

1. **The framework's sole carrier is ego-lite**: tools/agent-test-kit neither depends on nor imports `@playwright/test` / `playwright` / `playwright-core`; CarrierSession is single-carrier ego with the native escape hatch = egoPage/cdp (pwPage/browserPage removed); defineJourney tier semantics become `'ci-ego' | 'real-carrier' | 'both'`.
2. **ego headless/Linux empirical facts (v2.2.1)**: the full `ego-browser --help` and `help nodejs` expose no headless flag or topic; the embedded Node probe of `help("taskSpace")` returns the signature `taskSpace(nameOrId,{profileId?})` whose only option is profileId; the guide is marked (windows) and states "It is not Playwright" and "Do not import Playwright or launch another browser"; install references cover macOS/Windows only. **Conclusion: no headless mode and no Linux carrier; do not pretend otherwise.**
3. **CI carrier decision**: the ci-ego lane = a Windows self-hosted ego runner (this Windows 11 host can serve; runner registration is an infrastructure change requiring user approval, registered as a pending task). Until registration, the closed-loop layer = the local :3091 ego gate (serial-heavy lock held), and GitHub ubuntu CI runs only the unit/replay tiers plus `affected --plan`.
4. **AST gate red line**: tools/, tests/flows/, and tests/journeys/ forbid importing `@playwright/test` / `playwright-core` (zero exceptions, including `import type`); the verify-verify-kit-usage corpus extends to tools/agent-test-kit/.
5. **Narrow exemptions stay untouched**: the base repo's tests/{plus-web,bot-scope-web,bot-self-profile-web} CI-only Playwright gates (forbidden to run locally) + the record-browser-gif / online-exam / online-course special-case exemptions (recorded in house AGENTS).
6. **Runtime-error capture made real**: a real ego Page has no Playwright-style event emitter; core/ego-runtime-capture.ts arms Runtime/Log/Network via `page.cdp` + `page.events()` (read-and-clear CDP buffer), after `egoAutomated.disable` unhides console events, mapping pageerror / console.error / http-5xx / requestfailed; the handle is injected through createEgoSession's runtimeErrorSource, and the engine flushes before draining at each phase boundary.

## 1. Core architecture principle: portable kernel + project adapter

### 1.1 Repository placement and workspace-gate avoidance (empirically corrected)

Verified against [pnpm-workspace.yaml](../../pnpm-workspace.yaml), [verify-package-dependencies.ts](../../scripts/verify-package-dependencies.ts), [verify-product-use.ts](../../scripts/verify-product-use.ts), and [vitest.config.ts](../../vitest.config.ts), every `packages/*/*` directory in the repository is mandatorily governed by these gates:

- verify-package-dependencies (required in PR CI `Checks`) scans `packages/*/*/package.json` to enforce Client/Host export faces and publish-dependency rules;
- verify-product-use allows test-support packages only under `packages/test-support/`;
- vitest.config.ts requires **100% per-file coverage** on `packages/*/*/src/**/*.{ts,tsx}`.

The unified framework kernel therefore does not go into `packages/support/agent-test-kit`; the correct placement follows the repository's existing private top-level tool packages `benchmarks/` and `website/`:

- **Kernel location**: `tools/agent-test-kit/` (a top-level private tool package, package.json marked `"private": true`, mounted into pnpm-workspace.yaml, fully independent of `packages/*/*` and the npm publish/coverage gates). `core/` carries zero project hardcoding: the defineJourney contract engine, the single-carrier CarrierSession thin adapter, ego-runtime-capture, the impact-domains incremental router, gen-catalog, the new-journey scaffold, the init cold-starter, configurable AST gates, and the generic test-governance Skill.
- **DSH repository-specific adapter location**: `tests/test-kit.config.ts` + `tests/adapters/dsh.adapter.ts` (wiring `:3091/:3080`, verify-kit, `/root/.dsh/evidence/`, apps/web/tests/scaffold.ts replay, scripts/change-scope.ts, serial-heavy.sh).
- **TypeScript compile-face isolation**: `tools/agent-test-kit/`, `tests/flows/`, and `tests/journeys/` use a standalone tsconfig.json (pure Node + DOM types, zero Playwright types or runtime dependencies) and must not import `@deepseek-ai/dsh-client-*` or Cordis Host `Context` merged types directly; all DSH interaction crosses HTTP/CLI/file boundaries through dsh.adapter.ts, continuing the isolation principle of [apps/web/tests/README.md](../../apps/web/tests/README.md).

### 1.2 Overall architecture flow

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

## 2. Portable kernel design (tools/agent-test-kit/core/ — the cross-project migratable part)

### 2.1 Project adapter contract: test-kit.config.ts and AppAdapter

All environment, carrier, backend-state read, and authentication differences converge into the configuration interface; the kernel contains no `dsh`, `cordis`, or `/root/.dsh/` strings:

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

### 2.2 Ultra-thin CarrierSession (single ego carrier + native escape hatch)

Based on empirical facts from `ego-browser.exe skill` (v2.2.1) (Playwright `connectOverCDP()` cannot take it over directly; the core Page API is compatible with a Playwright subset and supports `loc=css:` and `loc=role:button[name='...']`):

- **No lowest-common-denominator black-box wrapper**: CarrierSession unifies only `goto`, `reload`, `clearOriginStorage`, `byTestId` (translated to `loc=css:[data-testid="..."]`), `setViewportSize` (CDP `Emulation.setDeviceMetricsOverride` when ego lacks the method), `drainRuntimeErrors`, and screenshot evidence.
- **The native escape hatch = session.egoPage** (the ego Page/cdp handle); by convention, once a tests/flows/*.flow.ts uses the escape hatch it must branch on `session.carrier` or explicitly document the carrier restriction.
- **Runtime decoupling guard**: the defineJourney registrar is fully decoupled from the `@playwright/test` runtime; loading closed-loop files on the ego side never indirectly imports `@playwright/test` (proven by portability.spec static assertions + an import-closure scan); the execution path (journey/carrier-session/ego-runtime-capture/types and the DSH execution config) imports only node builtins and relative modules — ego loads WSL files over UNC where pnpm symlinked packages do not resolve, so bare package dependencies stay on the WSL/CI gate path.

### 2.3 defineJourney() closed-loop contract and anti-faking isolation

No heavyweight home-grown Runner; the closed-loop execution layer is a thin execution loop inside core (setup→act→assertLive→persistenceCheck→negativeOrRecovery→cleanup), with ego as the sole carrier:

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

### 2.4 Runtime-error capture (ego-runtime-capture)

A real ego Page has no `.on()` event emitter; `page.events()` reads and clears the CDP events buffered for the page. `armEgoRuntimeCapture(page)` first calls `egoAutomated.disable` (lifting the page session's CDP hiding of console events), then Runtime/Log/Network.enable, polls the buffer, and maps: Runtime.exceptionThrown→pageerror, Runtime.consoleAPICalled(error)→console.error, non-network Log.entryAdded(error)→console.error, Network.responseReceived≥500→http-5xx, and non-canceled Network.loadingFailed→requestfailed. The capture handle is injected via `createEgoSession(page,{runtimeErrorSource})`; the engine awaits `flushRuntimeErrors()` before draining at every phase boundary, and allowed5xxPatterns filter at the session merge layer. Projects may explicitly exempt attributed third-party runtime noise through allowedRuntimeErrorPatterns (e.g. the message-channel-closed artifact that browser-extension chrome.runtime.onMessage async listeners emit during navigation), matched against message or url; the app's own pageerror/console.error still fail.

### 2.5 Generic incremental routing and layered anti-drift gates

- **Single source of truth tests/impact-domains.yaml**: supports escalation (root-configuration hits escalate to the full set), paths globs, journeys subtags (e.g. `chat.abort`), and each project's custom tiers mapping.
- **Pragmatic anti-drift gates (optimized for 125+ existing packages)**: tests/journeys/*.journey.ts, downstream/packages/plugins/*, packages/bundle/*, and high-coupling/UI domains (governedRoots) must be explicitly assigned to a concrete domain or unmappedExempt; pure utility/static leaf packages (packages/util/*, vendor/*, packages/test-support/*, etc.) are declared through staticLeafPatterns to ride the vitest related static graph, avoiding hand-written boilerplate for hundreds of static base packages.
- **Drift checks**: unmappedModules / unmappedJourneys / impact-unknown-journey / impact-unknown-tier all fail loudly; FLOWS-CATALOG.md freshness is guarded by gen-catalog --check.

### 2.6 New-project cold start and the unified CLI

- `test-kit init`: one-shot generation of tests/test-kit.config.ts, tests/flows/, tests/journeys/, the tests/impact-domains.yaml skeleton, lefthook/CI gate templates, and a project Skill placeholder in a new project.
- `test-kit affected [--plan] [--json] [--include-carrier] [--skip-carrier] [--tier] [--changed] [--base]`: computes and executes affected tests; --plan transparently prints changedFiles, matchedDomains, and selectedTests (with nonMutationReason annotations).
- `test-kit new-journey --domain <d> --id <name> [--tier]`: generates the standard five-step closed-loop template; agents must not hand-write from a blank page.
- `test-kit gen-catalog`: scans the JSDoc and signatures of tests/flows/*.flow.ts and generates tests/FLOWS-CATALOG.md.
- `test-kit lint`: runs the generic + project-extended AST gates, catalog freshness checks, and impact-domains.yaml coverage completeness checks.

## 3. Agent interaction design and the two-layer Skill system

1. **Generic layer test-governance (distributed with agent-test-kit, skills/test-governance.generic.md)**: the check-before-write SOP (before writing tests, run `test-kit affected --plan` and read tests/FLOWS-CATALOG.md); sink primitives before closed loops (when an interaction is missing, add the frontend data-testid and the flows export first; raw click chains inside cases are forbidden); the empty-project cold-start SOP (when FLOWS-CATALOG.md and impact-domains.yaml are empty, scan governedRoots to build the initial domain mapping and sink the first flows from 1–2 core main paths); structured failure-diagnosis consumption (locate the root cause via FAILED PHASE / DIAGNOSTICS / ARTIFACTS / NEXT HINT; a persistenceCheck failure points directly at state not persisted, and masking it with waitForTimeout is forbidden).
2. **Project supplement layer (DSH local convergence, .agents/skills/test-governance/SKILL.md as the sole authority)**: converges the conflicting statements in the [AGENTS.md](../../AGENTS.md) testing section, [docs/testing.md](../testing.md), verification, and architecture-planning item 23 into one authoritative test standard; the supplement layer declares only DSH's own startup ports, account injection, dsh-llm-replay, and carrier exceptions (the three CI-only suites + special-case exemptions).

## 4. deepseek-harness-plus repository-specific adapter details

| Specific pain point | Repository adapter implementation |
|---|---|
| **Dynamic-assembly test gaps** | tests/impact-domains.yaml explicitly covers dynamic loading paths such as packages/bundle/plus/cordis.patch.yml and packages/host/authentication-token; gitDiffProvider reuses [scripts/change-scope.ts](../../scripts/change-scope.ts) |
| **Existing asset integration** | tiers.replay wires directly into [apps/web/tests/scaffold.ts](../../apps/web/tests/scaffold.ts) (keyless dsh-llm-replay) without rewriting it; test:affected schedules it by domain |
| **Real-machine carrier and resource lock** | tests/adapters/dsh.adapter.ts wraps [verify-kit](../../scripts/deploy/verify-kit/README.md) (:3091 boot carrier / :3080 live carrier) and read-only backend probes (Typert Gateway RPC + JSONL/runtime disk fallback); journeys-tier scheduling acquires the [serial-heavy.sh](../../scripts/deploy/serial-heavy.sh) --heavy lock |
| **Legacy script stop-bleeding** | lintRules adds repository red lines: rejecting new tests/ *-verify.mjs / run-*.mjs / *.sh, hardcoded /root/projects/*, localhost:3080/3091/3000/19999, or plaintext credentials; wired into [lefthook.yml](../../lefthook.yml) pre-commit and [ci.yml](../../.github/workflows/ci.yml) Checks |
| **PR acceptance linkage** | updates [.github/pull_request_template.md](../../.github/pull_request_template.md) and the dsh-pr-description Skill to require a `pnpm run test:affected --plan` summary |

## 5. Phased implementation route (prove it in this repo first, extractable as a package at any time)

| Phase | Core deliverables | Acceptance gates |
|---|---|---|
| **Phase 0: stop the bleeding, converge standards, inventory legacy** | Converge the 4 conflicting documents into the sole test-governance; inventory legacy tests/*-verify.mjs to fix the keep/rewrite core-path list; extend [verify-verify-kit-usage.ts](../../scripts/verify-verify-kit-usage.ts) into lefthook pre-commit + ci.yml Checks | New bare scripts are blocked immediately at pre-commit and PR CI (negative-control proven); repository test rules are unique and unambiguous |
| **Phase 1: Core/Adapter scaffolding + dual-lane Spike** | Build core + ego-runtime-capture under tools/agent-test-kit/ (not packages/*/*) with tests/adapters/dsh.adapter.ts and tests/test-kit.config.ts; split flows.mjs into the first tests/flows/*.flow.ts and ship FLOWS-CATALOG.md; run one minimal auth dual-lane Spike | verify-package-dependencies, verify-product-use, and test:coverage stay green without conflict; proven zero indirect @playwright/test dependency on the ego side; the same auth semantic flow runs in the ci-ego lane (local stand-in until registration) and on the :3091 ego real machine |
| **Phase 2: defineJourney() + core closed loops landed** | Implement act(ui) permission isolation and structured failure diagnostics; land 5–8 core closed loops via test-kit new-journey (login & token restart, session & tool refresh recovery, workspace add/remove/switch, settings across restart, skill/plugin toggling) | Inject the two negative controls — "delete persistenceCheck" and "fake UI success not persisted" — and both are accurately caught red by the framework |
| **Phase 3: incremental routing + anti-drift gates + legacy debt zeroed** | Ship tests/impact-domains.yaml (unit + replay + journeys), pnpm run test:affected --plan, and the layered anti-drift gates; clean expired *-3091-verify.mjs and dead paths | Changing authentication-token or cordis.patch.yml makes --plan hit the corresponding layers precisely; expired loose scripts zeroed (living legacy acceptance scripts stay gate-governed and disclosed); core/ proven free of DSH hardcoding |

Implementation disclosure: registering the Windows self-hosted ego runner for the ci-ego lane is an infrastructure change requiring user approval (pending task); until registration, the Phase 1 Spike's ci-ego lane runs as a local stand-in on the Windows ego carrier, sharing the same ego service with the real-carrier lane through a different scheduling entry — disclosed honestly, without pretending a Linux headless ego exists. The 5 living legacy root scripts (box-retry / box-verify / dev3000-verify / env-ssh-acceptance×2) are referenced by verify-kit documentation and Agent Notes; they stay and remain governed by the syntax-aware verify-verify-kit-usage gate; Phase 3's zeroing targets the expired 3091/3080 dead scripts.
