# Agent Note: 统一 Agent 测试治理框架与闭环链路

Status: implemented

[English](2026-12-14-unified-agent-test-kit.md) | 中文

## 问题

仓库在持续迭代中积累了三类典型测试痛点：

1. **一次性脚本蔓延且缺乏语义复用。** Agent 常在根目录编写 `tests/*-3091-verify.mjs`、`tests/run-*.mjs` 和 `.sh` 临时脚本，重复实现登录、导航与弹窗清理；同时 [AGENTS.md](../../../../AGENTS.md)、[test-governance](../../../../.agents/skills/test-governance/SKILL.md)、[verification](../../../../.agents/skills/verification/SKILL.md) 与 [architecture-planning](../../../../.agents/skills/architecture-planning/SKILL.md) 对 Playwright、`ego-browser` 和提取复用原语的规定互相冲突。
2. **增量测试粒度粗且存在动态装配盲区。** Cordis 动态装配（如 `packages/bundle/plus/cordis.patch.yml`、可选能力插件与前端 UI 模块）不走静态 TS import，仅靠 `vitest related` 无法识别受影响的浏览器与系统验证，容易漏测或被迫全量执行。
3. **缺少五步闭环与持久化防造假契约。** 许多验证脚本只点 UI 控件，缺少零运行时异常（`pageerror`、`console.error`、HTTP 5xx）校验、刷新或重启后的前端 UI 与后端持久化双侧核验、恢复验证和幂等清理，且内核未与 DSH 特定载体耦合解耦，难以迁移到其他项目。

## 决策

1. **把可迁移的通用内核 [tools/agent-test-kit](../../../../tools/agent-test-kit/core/index.ts) 与 DSH 项目适配物理分离。**
   - `tools/agent-test-kit/core/` 零硬编码任何 `dsh`/`cordis`/`ego-browser` 字样：提供 `defineJourney()` 五步契约引擎、单载体 `UiFlowSession`（`createEgoSession`，原生逃生口＝`egoPage`/`cdp`，并在 `act(ui)` 物理剥离适配器写权限）、`ego-runtime-capture`（经 `page.cdp` ＋ `page.events()` 缓冲臂挂 CDP Runtime/Log/Network，映射 pageerror/console.error/http-5xx/requestfailed）、`impact-router`（支持 `enforceCarrier` 与 `--skip-carrier`）、`gen-catalog`、`new-journey`、`init`、可配置 AST `lint-engine`（支持 `disablePlaywright` / `enforceCarrier` 校验）以及通用技能模板（[test-governance.generic.md](../../../../tools/agent-test-kit/skills/test-governance.generic.md)）。设计口径权威为 [RFC v3.1](../../../../docs/design/dsh-unified-test-framework-rfc.zh.md)。项目自有 allowedRuntimeErrorPatterns 显式豁免已归因的第三方运行时噪声（ego 验收浏览器 profile 的扩展消息伪影），应用自身的 pageerror 与 console.error 仍须红灯。
   - 将工具放置在 `tools/agent-test-kit/` 下并配合独立 `package.json`（`private: true`，挂入 [pnpm-workspace.yaml](../../../../pnpm-workspace.yaml)）、`tsconfig.json` 与 `vitest.config.ts`（并在根目录 [vitest.config.ts](../../../../vitest.config.ts) 加入单测发现路径），既避免误触发 `packages/*/*` 的发版依赖策略与 100% 源码覆盖率门禁，又保留从根目录 `vitest` 直接发现运行单测的能力。
2. **落地 DSH 适配、分域 Flows、增量路由单一事实源与 7 条 `ego-lite` 核心闭环 Journey。**
   - 新增 [tests/adapters/dsh.adapter.ts](../../../../tests/adapters/dsh.adapter.ts) 与 [tests/test-kit.config.ts](../../../../tests/test-kit.config.ts)（配置 `enforceCarrier: 'ego'`、`disablePlaywright: true` 与 `unit` / `replay` / `journeys` 分层），增量 diff 复用 [scripts/change-scope.ts](../../../../scripts/change-scope.ts)，真机载体复用 [scripts/deploy/verify-kit](../../../../scripts/deploy/verify-kit/README.zh.md) 与 [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh)，后端核验收敛为只读 `readBackendState` 探针。
   - 拆出分域 `tests/flows/*.flow.ts` 并由 `gen-catalog` 生成 [tests/FLOWS-CATALOG.md](../../../../tests/FLOWS-CATALOG.md)；在 [tests/impact-domains.yaml](../../../../tests/impact-domains.yaml) 建立全仓模块与 Cordis 动态路径的单一映射（直接复用 `apps/web/tests/` 无密钥 `dsh-llm-replay` 回放层作为 `replay` 层），交付 7 条核心五步闭环 `tests/journeys/*.journey.ts`（车道 `tier: 'both'`；`JourneyTier = 'ci-ego' | 'real-carrier' | 'both'`）并由 `tests/journeys/run-ego-journey.mjs` 驱动 `ego-browser` 执行。
   - ego lite v2.2.1 无 headless 模式、无 Linux 构建（实证签名 `taskSpace(nameOrId,{profileId?})`）：`ci-ego` 车道面向 Windows self-hosted ego runner，其注册属基础设施变更、待用户批准；注册前闭环在本地 :3091 门禁车道经 serial-heavy 持锁执行，ubuntu CI 只跑 unit/replay 层与 `affected --plan`。
   - [run-ego-journey.mjs](../../../../tests/journeys/run-ego-journey.mjs) 按 Journey 声明的 `profile`（`web` / `plus`）分组执行；`plus` 目标由 profile 自身的能力 patch 提供被测 Plus 插件（技能中心、主动开关、知识库），运行器同时启动 keyless 进程内 mock Messages API，让 `workspace-chat.lifecycle` 与 `session-export.lifecycle` 执行真实对话轮次；技能闭环通过 Plugins 面板切换 `@deepseek-ai/dsh-timeline` 并校验重启持久化。7 条闭环在 :3091 源目标全绿，记录归档于 `/root/.dsh/evidence/journeys/`。增量路由同时通过域路径与升级规则治理 `tests/flows`、`tests/journeys`、`tests/adapters`、`tests/test-kit.config.ts`、`tests/impact-domains.yaml` 与 `tools/agent-test-kit/**`（升级规则计入显式模块覆盖），PR CI 运行 `pnpm --dir tools/agent-test-kit test`、`test:affected --skip-carrier --plan` 与受影响的 `unit` 层。
3. **禁用 Playwright、收口治理规范、扩展 AST/Hook/CI 门禁并清理历史旧脚本。**
   - Playwright 与普通 Chrome 已禁用/退役：全部新增或迁移 UI/E2E 与闭环链路强制使用 `ego-lite`（`ego-browser` 经 `verify-kit`、`tools/agent-test-kit` 与 `serial-heavy.sh`）。仅既有远程 CI 遗留门禁（`tests/plus-web/`、`tests/bot-scope-web/`、`tests/bot-self-profile-web/`、`test:web`）作为只读基线豁免保留。
   - 对齐更新 [AGENTS.md](../../../../AGENTS.md)、[docs/testing.zh.md](../../../../docs/testing.zh.md)、[test-governance](../../../../.agents/skills/test-governance/SKILL.md)、[verification](../../../../.agents/skills/verification/SKILL.md)、[architecture-planning](../../../../.agents/skills/architecture-planning/SKILL.md)、[dsh-pr-description](../../../../.agents/skills/dsh-pr-description/SKILL.md) 与 [.github/pull_request_template.md](../../../../.github/pull_request_template.md)。
    - 在 [verify-verify-kit-usage.ts](../../../../scripts/verify-verify-kit-usage.ts) 恢复 `tests/`、`scripts/` 与 `tools/agent-test-kit/` 零例外 Playwright 导入禁令（并在 `test:lint` 通过 `dsh-enforce-ego-tier` 拦截 legacy `headless`/`ego` tier；`both` 为合法车道组合），在 [package.json](../../../../package.json) 新增 `test:affected`、`test:lint`、`test:gen-catalog`、`test:new-journey` 命令，接入 [lefthook.yml](../../../../lefthook.yml) `pre-commit` 与 [.github/workflows/ci.yml](../../../../.github/workflows/ci.yml) `Checks`，并清理 33 个过期 `:3091/:3080` 散装验证脚本与 shell 包装器。被 verify-kit 文档引用的 5 个存活 legacy 根脚本（box-retry、box-verify、dev3000-verify、env-ssh-acceptance×2）保留并受语法感知门禁约束。

## 考虑的替代方案

**将框架放入 `packages/support/*`。** 未采用：本仓脚本与覆盖率门禁会自动扫描全部 `packages/*/*` 执行发版依赖合规和 100% 源码行覆盖要求，测试脚手架置于其中会引入无关合规负担；放在 `tools/agent-test-kit/` 与仓库 `website`、`benchmarks` 工具形态一致，也便于后续独立抽包。

**保留双端 Playwright Test 执行器并引入 V8 覆盖率倒排索引。** 未采用：保留 Playwright 载体会导致双端规范漂移并偏离 `ego-lite` 真机闭环验收；强制统一 `ego-browser` + `verify-kit` 并辅以零例外 AST 禁令可收口唯一 UI 载体；显式维护 `tests/impact-domains.yaml` 单一事实源并辅以 `escalation` 与 `unmappedModules` 防漂移门禁，即可零冷启动失真地覆盖宿主侧 Cordis 动态装配。

## 影响

所有测试新增与改动统一纳入 `affected --plan` -> 查阅 `FLOWS-CATALOG.md` -> 复用/沉淀 `flows/*.flow.ts` -> `defineJourney()`（车道 `tier: 'both'`）五步闭环工作流，并由 `lefthook` `pre-commit` 与 GitHub CI 自动兜底，除豁免的既有只读远程 CI 套件外全面禁止 Playwright 导入与 legacy `headless` tier，同时 `tools/agent-test-kit/core/` 保持零 DSH 硬编码可跨项目复用。运行时错误断言经 `ego-runtime-capture` 读取真实 CDP 事件，而非空发射器队列。代价是未来新增不命中现有域或 `staticLeafPatterns` 的包目录时，`pnpm run test:lint` 会主动报错要求在 `tests/impact-domains.yaml` 补齐映射，且 CI ego 车道在 Windows self-hosted runner 注册获批前保持本地代跑。
