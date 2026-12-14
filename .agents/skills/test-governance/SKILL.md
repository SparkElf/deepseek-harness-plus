---
name: test-governance
description: DSH 统一测试治理与闭环验收规范（Overlay）。Playwright 与普通 Chrome 已禁用/退役，全部 UI/E2E 与闭环链路强制使用 ego-lite（ego-browser 经 verify-kit + tools/agent-test-kit + serial-heavy.sh）；覆盖 tests/flows/*.flow.ts 语义复用、defineJourney 五步闭环（tier: ci-ego/real-carrier/both）、test:affected 增量路由（unit / dsh-llm-replay / journeys）、仅既有远程 CI 基线只读豁免、verify-verify-kit-usage 与 test:lint 门禁及 /root/.dsh/evidence/journeys/ 证据归档；本地并发上限 LOCAL_TEST_PARALLELISM_CAP=8。
---

# 测试治理（DSH Unified Agent Test Governance Overlay）

本技能是 `deepseek-harness-plus` 仓内测试治理与 UI 闭环验收的唯一权威规范；通用内核位于 `tools/agent-test-kit/`，本仓专属配置与适配位于 `tests/test-kit.config.ts`、`tests/adapters/dsh.adapter.ts` 与 `tests/impact-domains.yaml`。分层测试细节见 [docs/testing.md](../../../docs/testing.md)，推送前最小证据选择见 [dsh-pre-push-checks](../dsh-pre-push-checks/SKILL.md)。

## 载体分工与编译面隔离

**Playwright 与普通 Chrome 已禁用/退役；全部 UI/E2E 与闭环链路强制使用 `ego-lite`（`ego-browser` 经 `verify-kit` + `tools/agent-test-kit` + `serial-heavy.sh`）！** 仅既有远程 CI 遗留门禁作为只读基线豁免保留：

| 层次 / 载体 | 权威入口 | 适用场景与调度约束 |
|---|---|---|
| **单元测试 / 脚本规范** | `pnpm run test` / `pnpm run test:affected` | Vitest（`packages/`、`apps/`、`scripts/**/*.spec.ts`）；纯工具叶子包经 `staticLeafPatterns` 走 `vitest related`。 |
| **无密钥 LLM 回放** | `apps/web/tests/*.e2e.ts`（`apps/web/tests/scaffold.ts` + `@deepseek-ai/dsh-llm-replay`） | 纳入 `tests/impact-domains.yaml` 域路由，由 `test:affected` 调度 `replay` 层，仅运行无密钥回放快照。 |
| **UI/E2E 闭环强制载体（`ego-lite`）** | `tests/adapters/dsh.adapter.ts` + [verify-kit](../../../scripts/deploy/verify-kit/README.md) + `tools/agent-test-kit`（`ego-browser`） | 全部新增或迁移 UI/E2E 与 `defineJourney()` 闭环（`tier: 'ci-ego'`/`'real-carrier'`/`'both'`）经 `tests/journeys/run-ego-journey.mjs` 在 [serial-heavy.sh](../../../scripts/deploy/serial-heavy.sh) 下串行执行；`test:affected` 默认执行 `journeys` 层（仅跳过载体时传 `--skip-carrier`）。 |
| **既有远程 CI 只读基线（豁免）** | `tests/plus-web/`、`tests/bot-scope-web/`、`tests/bot-self-profile-web/`、`pnpm run test:web` | 仅历史远程 CI 遗留基线只读豁免保留；严禁为任何新增或迁移 UI 测试引入 Playwright、`headless` tier 或普通 Chrome。 |

- **TypeScript 编译面隔离**：`tools/agent-test-kit/`、`tests/flows/`、`tests/journeys/` 使用独立 `tsconfig.json`（纯 Node 类型，零 Playwright 类型或运行时依赖），禁止直接导入 `@deepseek-ai/dsh-client-*` 或 Cordis Host `Context` 合并类型；与 DSH 的交互全部经 HTTP/CLI/文件边界走 `tests/adapters/dsh.adapter.ts`。
- **CI 载体实证边界**：ego lite v2.2.1 无 headless 模式、无 Linux 构建（实证 `taskSpace(nameOrId,{profileId?})` 唯一选项 profileId，CLI 无 headless 旗标）。`ci-ego` 车道＝Windows self-hosted ego runner（runner 注册属基础设施变更，需用户批准，当前 pending）；注册前闭环层走本地 :3091 ego 门禁（serial-heavy 持锁），GitHub ubuntu CI 只跑 unit/replay 与 `--plan`。
- **零例外 Playwright 禁用守卫**：`verify-verify-kit-usage` 与 `test:lint`（`enforceCarrier: 'ego'`、`disablePlaywright: true`）在所有受治理代码（`tests/`、`scripts/`、`tools/agent-test-kit/`）零例外拒绝任何 `playwright` / `@playwright/test` / `playwright-core` / `playwright/test` 导入（含 `import type`）与 `tier: 'headless'`（legacy `'ego'` 同拒；`'both'` 为合法双车道组合）；仅上述三个冻结远程 CI 套件目录及 `scripts/deploy/verify-kit/` 自身在扫描语料外豁免。

## 写测试前强制 SOP

1. **先查影响面与复用目录**：执行 `pnpm run test:affected --plan` 查看 `changedFiles`、`matchedDomains`、`selectedTests`（含 `nonMutationReason` 标注），并先读取 `tests/FLOWS-CATALOG.md` 检查已有语义交互流。
2. **先沉原语再写闭环**：缺少 UI 交互原语时，先补前端 `data-testid` 锚点并下沉到 `tests/flows/*.flow.ts`（基于 `UiFlowSession` / `egoPage` 原语），同步运行 `pnpm run test:gen-catalog` 更新 `tests/FLOWS-CATALOG.md`。禁止在用例中编写裸点击链。
3. **脚手架生成闭环用例**：使用 `pnpm run test:new-journey -- --domain <d> --id <name>` 在 `tests/journeys/` 生成标准闭环骨架（严禁白纸手写），并在 `tests/impact-domains.yaml` 显式映射对应路径与域（`governedRoots`、`downstream/packages/plugins/*`、`packages/bundle/*`、`tests/journeys/*.journey.ts` 必须入域或显式列入 `unmappedExempt`）。
4. **运行静态治理门禁**：提交前运行 `pnpm run test:lint` 与 `pnpm run verify-verify-kit-usage`，确保 AST 规则、`FLOWS-CATALOG.md` 新鲜度与 `impact-domains.yaml` 覆盖率全部通过。

## 五步闭环契约与防造假隔离

每条 `defineJourney()` 用例必须按真实用户目标组织完整闭环：

1. **`setup(env)`**：准备测试前置状态或调用 `adapter.seedState`（严禁在 `act` 内完成）。
2. **`act(ui, state)`**：物理剥离 `adapter` 写权限与 `fs` 句柄；只能通过 `UiFlowSession` 与 `tests/flows/*.flow.ts` 驱动真实 UI 交互。
3. **`assertLive(ctx, state)`**：自动校验 0 `pageerror` / 0 `console.error` / 0 未预期 `5xx`，并断言可见 UI 结果；可调用只读后端探针 `readBackendState` 辅助核验，不得以源码字符串、mock 或单纯截图代替。
4. **`persistenceCheck`**：只要 `mutatesState !== false`，`persistenceCheck`（`mode: 'reload' | 'restart-carrier'`）必填，并在刷新或重启载体后同时断言 UI 状态与 `readBackendState` 持久化结果；仅当只读路径设置 `mutatesState: false` 时，必须填写具体的 `nonMutationReason`。
5. **`negativeOrRecovery` + `cleanup`**：覆盖必要失败/重试/边界恢复，并在 `cleanup` 中独立清理数据（只独跑才过的 spec 判定为缺陷）。

- **结构化失败诊断消费**：失败时依据统一输出的 `FAILED PHASE`、`DIAGNOSTICS`、`ARTIFACTS`、`NEXT HINT` 定位真因；例如 `persistenceCheck` 失败直指状态未落盘，禁止通过追加 `waitForTimeout` 掩盖时序或持久化缺陷。

## 红线禁令与证据归档

- **禁止裸脚本与手工调起**：严禁手写 `powershell.exe ... ego-browser.exe nodejs -e`；严禁新增 `tests/run-*.mjs`、`tests/*-3091-verify.mjs`、`tests/*-3080-verify.mjs` 与 `tests/*.sh` 一次性根目录脚本（`verify-verify-kit-usage` 与 `lefthook` `pre-commit` 直接拦截）。
- **禁止硬编码工作区路径与载体端口**：`tests/flows/`、`tests/journeys/` 与根目录 `tests/*.mjs` 严禁字面量出现 `/root/projects/` 或 `:3080`、`:3091`、`:3000`、`:19999`；载体 URL 与端口一律经参数或 `tests/test-kit.config.ts` / `tests/adapters/dsh.adapter.ts` 注入。
- **证据本地归档**：桌面默认视口 `1440×900`，闭环验收截图与诊断产物归档至 `/root/.dsh/evidence/journeys/`（普通 verify-kit 归档至 `/root/.dsh/evidence/`）；不再使用 `docs/evidence/.local/`。向 GitHub 上传截图须显式传 `--public-ok` 且仅限私有仓（`verify-evidence-upload-policy`）。

## 最小测试范围与本地并发上限

- **最小范围硬约束**：只跑本次 diff 命中的 `test:affected` 范围（focused -> affected -> CI 全量），禁止本地无差别跑全量重套件。
- **本地并发上限 `LOCAL_TEST_PARALLELISM_CAP=8`**：本地 workers 与并行进程合计不得超过 8；带子进程、真实浏览器或 `:3091`/`:3080` 真机载体的重型验证串行执行（`--workers=1` / `serial-heavy.sh`）并计入上限。
- **既有资产清理**：过时行为随改动同步更新或退役对应测试；删除前确认无唯一覆盖，禁止保留过期兼容测试。
