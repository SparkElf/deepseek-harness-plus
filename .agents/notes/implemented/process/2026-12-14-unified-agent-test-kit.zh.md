# Agent Note: 统一 Agent 测试治理框架与闭环链路

Status: implemented

[English](2026-12-14-unified-agent-test-kit.md) | 中文

## 问题

仓库在持续迭代中积累了三类典型测试痛点：

1. **一次性脚本蔓延且缺乏语义复用。** Agent 常在根目录编写 `tests/*-3091-verify.mjs`、`tests/run-*.mjs` 和 `.sh` 临时脚本，重复实现登录、导航与弹窗清理；同时 [AGENTS.md](../../../../AGENTS.md)、[test-governance](../../../../.agents/skills/test-governance/SKILL.md)、[verification](../../../../.agents/skills/verification/SKILL.md) 与 [architecture-planning](../../../../.agents/skills/architecture-planning/SKILL.md) 对 Playwright、`ego-browser` 和提取复用原语的规定互相冲突。
2. **增量测试粒度粗且存在动态装配盲区。** Cordis 动态装配（如 `packages/bundle/plus/cordis.patch.yml`、可选能力插件与前端 UI 模块）不走静态 TS import，仅靠 `vitest related` 无法识别受影响的浏览器与系统验证，容易漏测或被迫全量执行。
3. **缺少五步闭环与持久化防造假契约。** 许多验证脚本只点 UI 控件，缺少零运行时异常（`pageerror`、`console.error`、HTTP 5xx）校验、刷新或重启后的前端 UI 与后端持久化双侧核验、恢复验证和幂等清理，且内核未与 DSH 特定载体耦合解耦，难以迁移到其他项目。

## 决策

1. **把仓内测试治理收口为唯一权威。** [test-governance](../../../../.agents/skills/test-governance/SKILL.md) 是唯一测试治理规范；[AGENTS.md](../../../../AGENTS.md) 测试段、[docs/testing.md](../../../../docs/testing.zh.md)、[verification](../../../../.agents/skills/verification/SKILL.md)、[architecture-planning](../../../../.agents/skills/architecture-planning/SKILL.md) 第 23 条、[dsh-pr-description](../../../../.agents/skills/dsh-pr-description/SKILL.md) 与 [PR 模板](../../../../.github/pull_request_template.md) 统一委托于它。全部新增或迁移 UI/E2E 与闭环测试禁用 Playwright 与普通 Chrome，ego-lite 为唯一载体；仅既有远程 CI 遗留门禁（`tests/plus-web/`、`tests/bot-scope-web/`、`tests/bot-self-profile-web/`、`test:web`）作为只读基线豁免保留，house 级 record-browser-gif / online-exam / online-course 技能豁免不动。
2. **扩展验收门禁，在提交与 CI 时即刻拦截新增裸脚本与硬编码字面量。** [verify-verify-kit-usage.ts](../../../../scripts/verify-verify-kit-usage.ts) 新增 throwaway-root-script、hardcoded-repo-path、hardcoded-carrier-port 形式，语料扩至 `tools/agent-test-kit/`，检测 Playwright 再导出，并以语法感知方式扫描字符串字面量；[lefthook.yml](../../../../lefthook.yml) pre-commit 与 [ci.yml](../../../../.github/workflows/ci.yml) Checks 执行它。被 verify-kit 文档引用的 5 个存活 legacy 根脚本（box-retry、box-verify、dev3000-verify、env-ssh-acceptance×2）通过语法感知扫描并继续受门禁约束；新增裸脚本即刻红灯（负对照已实证）。
3. **落仓 [RFC v3.1](../../../../docs/design/dsh-unified-test-framework-rfc.zh.md) 作为统一框架的设计口径权威。** RFC 决定：`tools/agent-test-kit/` 私有内核避开 `packages/*/*` 门禁、单 ego 载体与 `egoPage`/`cdp` 逃生口、`JourneyTier = 'ci-ego' | 'real-carrier' | 'both'`、CDP 缓冲运行时错误捕获、`tests/impact-domains.yaml` 增量路由。ego lite v2.2.1 无 headless 模式、无 Linux 构建（实证签名 `taskSpace(nameOrId,{profileId?})`）；ci-ego 车道因此面向 Windows self-hosted ego runner，其注册属基础设施变更、待用户批准，注册前闭环在本地 :3091 门禁车道执行，ubuntu CI 只跑 unit/replay 与 `affected --plan`。RFC §5 阶段路线拥有框架实施；每个阶段 PR 随已交付事实更新本 note。

## 考虑的替代方案

**将框架放入 `packages/support/*`。** 未采用：本仓脚本与覆盖率门禁会自动扫描全部 `packages/*/*` 执行发版依赖合规和 100% 源码行覆盖要求，测试脚手架置于其中会引入无关合规负担；放在 `tools/agent-test-kit/` 与仓库 `website`、`benchmarks` 工具形态一致，也便于后续独立抽包。

**保留双端 Playwright Test 执行器。** 用户明令全面禁用 Playwright、强制统一 ego-lite，未采用：保留 Playwright 载体会导致载体漂移并偏离 ego-lite 真机闭环验收；零例外 AST 禁令收口唯一 UI 载体，显式维护 `tests/impact-domains.yaml` 单一事实源并辅以 `escalation` 与 `unmappedModules` 防漂移门禁，即可零冷启动失真地覆盖宿主侧 Cordis 动态装配。

## 影响

所有测试新增与改动统一纳入 RFC 决定的先查再写工作流（`affected --plan` -> 查阅 `FLOWS-CATALOG.md` -> 复用/沉淀 `flows/*.flow.ts` -> `defineJourney()` 五步闭环），由扩展后的验收门禁在 pre-commit 与 PR CI 自动兜底，除豁免的既有只读远程 CI 套件外全面禁止 Playwright 导入与 legacy headless tier。代价是 CI ego 车道在 Windows self-hosted runner 注册获批前保持本地代跑，且新增不命中现有域或 `staticLeafPatterns` 的包目录时，lint 门禁会主动报错要求在 `tests/impact-domains.yaml` 补齐映射。