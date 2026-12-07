# verify-kit 迁移清单（Migration inventory）

存量 ad-hoc 验收脚本的单一事实源是 `scripts/verify-kit-usage.baseline.json`（门禁基线 = 退役清单）。
本表由基线 + 流标记扫描生成；迁移一个脚本 = 改写为 kit 任务 + 从基线删除其条目（门禁 prune 校验）。

## 汇总

- 流标记命中：nav-knowledge ×33、nav-skills ×9、nav-agents ×8、open-super-assistant ×2、nav-plugins ×7、open-workspace ×47、open-ai-workspace ×44、portal-login ×44、open-share-panel ×2、read-model-selector ×2
- 载体端口硬编码：:3000 ×38、:3080 ×1、:8080 ×9、:19999 ×3、:32000 ×28
- 基线存量发现：139 处 / 48 文件（playwright-carrier 48、browser-launch 48、password-literal-fill 43）

状态标记：⏳ 待迁移；🗑 批N删除（理由分类见下，原件留 git 史）；✅ 已转 kit 任务。

## 删除理由分类

- **A 一次性探针/dump**：无断言、无失败退出码，调试用 DOM/React fiber/几何 dump 或走线记录；登录与导航走线由 kit flows（openDsh/openAiWorkspace/navKnowledge/navSkills/navPlugins/navAgents）覆盖，无唯一验收覆盖。
- **B owner spec 已覆盖**：断言在本仓 owner-local client spec 有对应覆盖，live 批次验收为一次性产物。
- **C 跨仓种子批次验收**：断言的 UI 实现属 dataops 仓（本仓无 KnowledgePanel/kg canvas/plaza tab testid），断言绑定演示种子数据（制度文件夹、平台建设/工作轨迹图谱、任务总线卡片、hello.txt、checkRule.sh、≥6 主体），内嵌 DSH :32000 无稳定载体；一次性发行批次验收，原件留 git 史。

## 脚本清单

| 脚本 | 硬编码端口 | 命中流 | 基线发现数 | kit 替代 | 状态 |
|---|---|---|---|---|---|
| `scripts/deploy/verify-client.mjs` | 3080 | — | 0 | — | ⏳ 待迁移 |
| `tests/bot-scope-web/bot-scope.spec.mjs` | — | nav-knowledge, nav-skills, nav-agents, open-super-assistant | 0 | flows.nav-knowledge, flows.nav-skills, flows.nav-agents, flows.open-super-assistant | ⏳ 待迁移 |
| `tests/bot-scope-web/support/dev-instance.mjs` | — | nav-knowledge | 0 | flows.nav-knowledge | ⏳ 待迁移 |
| `tests/bot-self-profile-web/bot-self-profile.spec.mjs` | — | nav-agents, open-super-assistant | 0 | flows.nav-agents, flows.open-super-assistant | ⏳ 待迁移 |
| `tests/box-dsh-direct.mjs` | 19999 | — | 2 | kit fixtures/login | 🗑 批3删除（A） |
| `tests/box-retry.mjs` | 19999 | — | 0 | — | ✅ 本 PR 已迁移 |
| `tests/box-verify.mjs` | 19999 | nav-knowledge, nav-plugins | 0 | flows.nav-knowledge, flows.nav-plugins | ✅ 本 PR 已迁移 |
| `tests/dataops-preview/workbench-login.mjs` | 8080 | open-workspace | 0 | flows.open-workspace | ✅ 本 PR 已迁移 |
| `tests/dev3000-verify.mjs` | 3000 | nav-knowledge, nav-skills, nav-plugins | 0 | flows.nav-knowledge, flows.nav-skills, flows.nav-plugins | ✅ 本 PR 已迁移 |
| `tests/dsh-direct-verify.mjs` | 3000 | nav-knowledge, nav-skills, nav-plugins, nav-agents | 2 | flows.nav-knowledge, flows.nav-skills, flows.nav-plugins, flows.nav-agents | 🗑 批3删除（A） |
| `tests/final-acceptance.mjs` | 3000 | open-ai-workspace, portal-login, nav-knowledge, nav-skills, nav-plugins, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.nav-skills, flows.nav-plugins, flows.open-workspace | 🗑 批3删除（A） |
| `tests/kb-preview-probe.mjs` | 3000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批3删除（A） |
| `tests/kb-rightbar-verify.mjs` | 3000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批3删除（A） |
| `tests/kg-home-refresh.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | ⏳ 待迁移 |
| `tests/kg-kb-regression.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace, open-share-panel | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace, flows.open-share-panel | ⏳ 待迁移 |
| `tests/kg-mode-acceptance.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | ⏳ 待迁移 |
| `tests/kg-probe-3000.mjs` | 3000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批1删除（A） |
| `tests/kg-probe-3000b.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批1删除（A） |
| `tests/kg-probe-chat.mjs` | 3000, 32000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批1删除（A） |
| `tests/kg-probe-ctx.mjs` | 3000, 32000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批1删除（A） |
| `tests/kg-probe-errors.mjs` | 3000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批1删除（A） |
| `tests/kg-probe-fiberctx.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批1删除（A） |
| `tests/kg-probe-fiberctx2.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批1删除（A） |
| `tests/kg-probe-graphtab.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批1删除（A） |
| `tests/kg-probe-iframe-localhost.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批1删除（A） |
| `tests/kg-probe-iframe.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批1删除（A） |
| `tests/kg-probe-layout.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批2删除（A） |
| `tests/kg-probe-open.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批2删除（A） |
| `tests/kg-probe-open2.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批2删除（A） |
| `tests/kg-probe-open3.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批2删除（A） |
| `tests/kg-probe-open4.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批2删除（A） |
| `tests/kg-probe-open5.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批2删除（A） |
| `tests/kg-probe-open6.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批2删除（A） |
| `tests/kg-probe-preview.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批2删除（A） |
| `tests/kg-probe-preview2.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批2删除（A） |
| `tests/kg-probe-rightdom.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批2删除（A） |
| `tests/kg-probe-tree-dom.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批3删除（A） |
| `tests/kg-theme-contrast.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | ⏳ 待迁移 |
| `tests/kg-tools-acceptance.mjs` | 3000, 32000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | ⏳ 待迁移 |
| `tests/kg-tools-probe.mjs` | 3000, 32000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批3删除（A） |
| `tests/kg-tree-compare.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批3删除（A） |
| `tests/p8080-verify.mjs` | 8080 | open-ai-workspace, portal-login, nav-knowledge, nav-skills, nav-agents, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.nav-skills, flows.nav-agents, flows.open-workspace | 🗑 批3删除（A） |
| `tests/plaza-click.mjs` | 8080 | open-ai-workspace, portal-login, nav-agents, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-agents, flows.open-workspace | 🗑 批4删除（A） |
| `tests/plaza-explore.mjs` | 8080 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/plaza-verify.mjs` | 8080 | open-ai-workspace, portal-login, nav-agents, open-workspace | 2 | flows.open-ai-workspace, flows.portal-login, flows.nav-agents, flows.open-workspace | 🗑 批4删除（B+C） |
| `tests/plus-web/global-setup.mjs` | — | open-workspace, read-model-selector | 0 | flows.open-workspace, flows.read-model-selector | ⏳ 待迁移 |
| `tests/plus-web/plus-web.spec.mjs` | — | nav-skills, nav-plugins, open-workspace, read-model-selector | 0 | flows.nav-skills, flows.nav-plugins, flows.open-workspace, flows.read-model-selector | ⏳ 待迁移 |
| `tests/probe-nav.mjs` | 8080 | open-ai-workspace, portal-login, nav-skills, nav-plugins, nav-agents, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-skills, flows.nav-plugins, flows.nav-agents, flows.open-workspace | 🗑 批4删除（A） |
| `tests/resources-tab-check.mjs` | 3000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/reveal-verify.mjs` | 8080 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/share-dialog-acceptance.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace, open-share-panel | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace, flows.open-share-panel | ⏳ 待迁移 |
| `tests/skill-action-row-verify.mjs` | — | nav-skills | 2 | flows.nav-skills | ⏳ 待迁移 |
| `tests/tab-reveal-verify.mjs` | 8080 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/task-form-err.mjs` | 3000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/taskcenter-form-probe.mjs` | 3000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/where-selected.mjs` | 8080 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/workbench-verify.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, nav-skills, nav-plugins, nav-agents, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.nav-skills, flows.nav-plugins, flows.nav-agents, flows.open-workspace | 🗑 批3删除（A） |

## 带断言脚本的逐条删除理由

- `tests/plaza-verify.mjs`（批4，B+C）：页面根 `task-manager-page` 与状态视图/空态由 `packages/client/ui-schedule/tests/task-manager-page.client.spec.tsx` 覆盖；其断言的广场 tab/body（`task-manager-plaza-tab`/`task-manager-plaza-body`/`data-kb-workflow`）testid 不存在于本仓源码，属 dataops 仓 kb-workflow overlay 贡献；8080 网关载体已停。

## ops 侧自写脚本（不在仓内基线，迁移到 ops verify-lib 转调）

| 脚本 | 问题 | 替代 |
|---|---|---|
| `/root/.dsh/acc134-verify.sh` + `C:/Users/Administrator/ego/acc134/*.mjs` | 自写 token 交换/截图/上传 | `boot-target.runEgoTask` + `shot.shotSet` + `--upload` |
| `/root/.dsh/accept-boot.sh` | 自写 mirror boot + 探针 | `boot-target.withVerifyTarget`（:3091）或保留为 mirror 专用探针（登记例外） |
| `/root/.dsh/verify-125.sh` / `verify-126.sh` 等历史批次脚本 | 一次性批次产物 | 归档，不再复用 |
| `/root/projects/home-diag*.mjs` | 自写登录/截图诊断 | kit flows + shot |

## 迁移方法

1. 新验收一律写 kit 任务（`globalThis.__VERIFY_KIT__`），经 `run-ego.mjs` 运行；载体 URL/端口只作参数传入。
2. 迁移存量脚本：把其检查逻辑改写为 kit 任务，删除 playwright/明文凭据/自写 goto-token，跑通后从基线删除该文件条目（`pnpm run verify-verify-kit-usage --prune` 退役已消失的条目）。
3. CI-only Playwright 套件（tests/plus-web、tests/bot-scope-web、tests/bot-self-profile-web）豁免，不迁移。
