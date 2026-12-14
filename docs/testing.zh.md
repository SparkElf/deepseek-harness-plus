# 测试策略

[English](testing.md) | 中文

本文说明本仓库的分层测试方式，以及保持绿色测试套件有意义的规则。命令见根目录 [AGENTS.md](../AGENTS.md)；[test-governance](../.agents/skills/test-governance/SKILL.md) 规范 UI 闭环链路工作流。

## 层级

- **单元测试**（`pnpm run test`）：Vitest 运行包/示例 `tests/**` 下的 spec 与 `scripts/**/*.spec.ts` 脚本 spec，测试与所属代码同置。每个注册表都需要 HMR（热模块替换）安全测试（dispose（资源释放）贡献 fiber 并断言清理）。优先覆盖边界情况、错误路径、事件顺序、并发竞态与永久约定回归（`packages/core/agent-loop/tests/contract-regressions.spec.ts`）。
- **覆盖率门禁**（`pnpm run test:coverage`）：门禁级运行，对 `packages/*/*/src` 按文件 100% 覆盖。未覆盖的行通常意味着应删除的死代码，而非要补写的测试；行覆盖率是必要条件，永远不是充分条件。`packages/shell/pwsh-local/src` 需要真实 `pwsh`：缺少它时执行器套件自动跳过，`vitest.config.ts` 在本地豁免该文件，CI 仍按完整标准执行。
- **真实 API e2e**（`pnpm run test:e2e`）：带密钥测试调用真实提供方 API（`DEEPSEEK_API_KEY`、`EXA_API_KEY`、`PERPLEXITY_API_KEY` 等）；缺少各自密钥时套件自动跳过（[已归档 note](../.agents/notes/archived/testing/2026-06-19-real-api-e2e-ci.md)）。
- **所属位置的预期输出**（`pnpm run test:expected`）：无录制会话往返的无密钥 CLI/进程预期（`*.expected.e2e.ts` 与 `tests/expected/` 同置）；CI 针对构建产物运行。包/脚本预期使用 `test`，浏览器预期使用 `test:web`。
- **性能基准**（`pnpm run test:bench`；Linux PR gate `node 24 / benchmarks`）：`benchmarks/` 构建 library/worker，被计时代码在纯 Node 下运行（绝不使用 TSX），执行耗时、堆与缩放预算；包内 `.perf.ts` 保留为诊断（[规则](../.agents/notes/implemented/testing/2026-09-04-session-open-performance-gate.zh.md)）。
- **快照**（`pnpm run test:snapshot`）：每个场景数值最高的已录制 parent generation 提供用户输入、模型回放与预期持久化状态。parent 文件为 `session[.vN].jsonl`，child 为 `session.<ordinal>[.vN].jsonl`（v0 省略 `.v0`，正版本用小写 `.vN`，文件名与 header 一致）。进程级场景经 `dsh` 启动（`headless`、`sdk`、`acp`、`web`）。`snapshot.yml` 声明 profile、header 类别、回放策略与 workspace 事实；带类型 token 保留父子身份，header pin 拥有 sidecar。变更 workspace 的场景独立比较 `workspace.expected/`，record/refresh 绝不改写。transcript（文本记录）变化时运行 `test:snapshot:record`，回放仍有效时运行 `test:snapshot:refresh`；审查所有差异。
- **Web 浏览器快照与回放**（`pnpm run test:web`、`apps/web/tests/*.e2e.ts`）：既有只读 CI 基线豁免，在 `DSH_SNAPSHOT=replay` 下比较会话驱动（`snapshots/web/`）与仅 UI（`apps/web/tests/expected/`）输出，先构建以交付插件 CSS；`apps/web/tests/*.e2e.ts` 经 `apps/web/tests/scaffold.ts` 运行无密钥 `dsh-llm-replay` 快照（`replay` 层）（[车道 note](../.agents/notes/implemented/testing/2026-07-24-web-gui-browser-e2e-lane.zh.md)、[已归档 CI note](../.agents/notes/archived/testing/2026-07-30-web-browser-snapshot-ci-gate.md)）。
- **闭环 UI 链路与受影响路由**（`pnpm run test:affected [--plan]`）：按 `tests/impact-domains.yaml` 把变更路由至 `unit`、`replay`（仅限 `apps/web/tests/*.e2e.ts` 无密钥 `dsh-llm-replay` 快照）与 `journeys`（`defineJourney()` 五步闭环：`setup` -> `act(ui)` -> `assertLive` -> `persistenceCheck` -> `negativeOrRecovery` + `cleanup`；车道 tier 为 `ci-ego`/`real-carrier`/`both`；仅需跳过载体执行时传 `--skip-carrier`）。可复用交互下沉至带 `data-testid` 锚点的 `tests/flows/*.flow.ts`（`pnpm run test:gen-catalog` 更新 `tests/FLOWS-CATALOG.md`），经 `pnpm run test:new-journey -- --domain <d> --id <name>` 生成用例骨架，并用 `pnpm run test:lint` 与 `pnpm run verify-verify-kit-usage` 校验门禁。Playwright 与普通 Chrome 已禁用/退役：全部 UI/E2E 与闭环链路强制使用 `ego-lite`（`ego-browser` 经 `tests/adapters/dsh.adapter.ts`、[verify-kit](../scripts/deploy/verify-kit/README.zh.md)、`tools/agent-test-kit` 与 [serial-heavy.sh](../scripts/deploy/serial-heavy.sh)），证据归档于 `/root/.dsh/evidence/`（`/root/.dsh/evidence/journeys/`）。ego lite v2.2.1 无 headless 模式、无 Linux 构建：CI ego 车道需要 Windows self-hosted ego runner；注册前闭环在本地门禁车道执行，ubuntu CI 只跑 `unit`/`replay` 与 `--plan`。仅既有远程 CI 遗留门禁（`tests/plus-web/`、`tests/bot-scope-web/`、`tests/bot-self-profile-web/`、`test:web`）作为只读基线豁免保留；`verify-verify-kit-usage` 与 `test:lint` 拒绝所有新增或迁移 UI 测试中的 Playwright 导入或 `headless` tier。

Session fixture 保留 header 与 payload，省略 replay 时合成的 seq/time envelope。当前 fixture 使用[写入格式](session-format-status.zh.md)；历史 fixture 经显式 `sessionFormat` 保留迁移覆盖（[添加后继代际](cookbook/adding-a-session-format-version.zh.md#snapshot-successors)）。

## spec 如何被执行

fork 出的 worker 并发运行 spec，coverage 拆成[并发 partition](../scripts/coverage-partitions.ts)，自托管 runner 共用同一宿主机/卷；本地并发上限 `LOCAL_TEST_PARALLELISM_CAP=8`，重型载体经 [serial-heavy.sh](../scripts/deploy/serial-heavy.sh) 串行化。被隔离的只有进程——每个占用的端口、路径、命名空间与子进程都要负责到 teardown；只在单独运行时通过的 spec 是缺陷。[dsh-ci-test-reliability](../.agents/skills/dsh-ci-test-reliability/SKILL.md) 负责资源、状态恢复、同步、[运行日期无关性](../.agents/skills/dsh-ci-test-reliability/SKILL.md#keep-expectations-independent-of-the-run-date)、超时、平台与 teardown 规则（[flake 诊断](../.agents/skills/dsh-ci-test-reliability/references/ci-flake-diagnosis.md)）；[fork 意外退出](../scripts/coverage-fork-diagnostics.ts)报告 PID、文件、退出码与信号。

## 带密钥策略：推理（inference）在这里很便宜

我们是 DeepSeek，不要吝惜真实 API 测试。无密钥运行只证明底层通路；只有带密钥运行才能证明 agent（智能体）对接真实模型正常工作（文件写入、多轮对话、工具使用、流中取消）。价值最高的是**冒烟测试**：启动已交付的 `dsh` profile 并检查外部世界（[事故复盘 0001](postmortem/0001-acp-default-export-drops-inject.zh.md)）。自动跳过让无密钥 CI 不受阻塞；profile 级测试位于 `apps/cli/tests/profiles/`，包专属组合留在包 `tests/`。

## 优先使用真实实现而非 mock

只 mock 开销高或不确定的边界（LLM（大语言模型）适配器、网络、时钟）；下游注册表、agent loop、会话存储与 JSONL 持久化保持真实（如 `packages/acp/acp/tests/harness.ts` 中 `makeBridgeHarness()` 配 `MockAdapter`）。

恢复测试按步骤区分分片前/后的失败，并证明失败分片不派生消息或工具副作用，覆盖耗尽、取消、策略组合、持久化、状态、协议计数、空闲超时与 Loader 组合。

## 验证外部世界，而非自我报告

断言重新运行命令或从外部重读状态（绝不信任 agent 自我报告），并验证未修改的文件逐字节一致。测试自行创建资源并在 `afterEach` 释放（即使失败/超时）；共享 fixture 放在 `tests/harness.ts`，绝不放在 `*.e2e.ts`（导入 spec 会重复注册 `describe` 并重复真实 API 调用）。

## 测试真实入口路径

- 产品可见的插件需要非单元的真实组合测试：通过 Loader/process 启动仅用于测试的 `cordis.yml`，只 mock 外部服务，断言模型可见状态或用户输出。
- 守卫必须在回归时失败：对无 `inject` 的插件，断言 `expect('default' in mod).toBe(false)` 加 `unwrapExports` 往返，并先证明失败再回退。
- 包 `bin` 与非 index 运行时入口（`lib/bin.js`、`lib/worker.cjs`、跨 bundle 单例如 `packages/sdk/server/tests/built-scope-carrier.e2e.ts`）必须在纯 `node` 下运行（`packages/examples/*/tests/built-bin.e2e.ts`、`packages/code-runtime/code-runtime-worker-thread/tests/built-lib.e2e.ts`），真正缺失的配置以非零状态退出。

## 测试解析：仅限源码

- Vitest 配置启用 `resolve.tsconfigPaths: true` 读取 `tsconfig.base.json`，工作区导入解析到 `src`（[布局](development.zh.md#typescript-project-layout)）而非构建后的 `lib/`，避免重复模块单例。

## 测试子进程启动模式

- CI 与构建车道经共享双模式启动器从构建后的 `lib/` 启动 profile/Cordis 子进程，绝不手写 `--import tsx`。
- 不加载 Cordis 的协议/操作系统 fixture 直接在 Node 下运行可擦除语法 `.ts`；导入工作区包时改用 `daemonLaunchArgv`。
- 只有验证源码路径解析的测试才选择 `src`，并写明该约定。

## 何时需要快照测试

每项非平凡的模型可见、协议可见或人类可见变更，都在同一 PR 中添加或更新无密钥录制会话场景；单元、e2e、mock 或文字证据不能取代组装后的 transcript。录制位于 `snapshots/session/`、`snapshots/sdk/`、`snapshots/acp/` 与 `snapshots/web/`；非会话预期输出留在所属位置的 `tests/expected/`，不使用 `*.snapshot.ts`。[`dsh-session-snapshot`](../packages/test-support/session-snapshot/README.zh.md) 拥有存储规则与适配器。Agent loop、会话生命周期与 `SessionEventMap` 变更更新两个 SDK 投影：`snapshots/sdk/`（TypeScript）与 `scripts/snapshots/python-sdk-single-exe/`（[Python 轮验证](../.agents/notes/implemented/testing/2026-08-23-installed-python-wheel-black-box-ci.zh.md)）。新增 seam 与 transcript 变体在计划阶段列出必需层级。