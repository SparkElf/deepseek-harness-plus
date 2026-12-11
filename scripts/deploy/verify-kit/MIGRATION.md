# verify-kit 迁移清单（Migration inventory）

存量 ad-hoc 验收脚本的单一事实源是 `scripts/verify-kit-usage.baseline.json`（门禁基线 = 退役清单）。
本表由基线 + 流标记扫描生成，迁移完成后为处置记录；迁移一个脚本 = 改写为 kit 任务或删除留 git 史 + 从基线删除其条目（门禁 prune 校验）。

## 汇总

- 流标记命中：nav-knowledge ×33、nav-skills ×9、nav-agents ×8、open-super-assistant ×2、nav-plugins ×7、open-workspace ×47、open-ai-workspace ×44、portal-login ×44、open-share-panel ×2、read-model-selector ×2
- 载体端口硬编码：:3000 ×38、:3080 ×1、:8080 ×9、:19999 ×3、:32000 ×28
- 基线存量发现：139 处 / 48 文件（playwright-carrier 48、browser-launch 48、password-literal-fill 43）
- 当前基线：0 处 / 0 文件（批1–5 全部退役：47 删除、1 转 kit；逐批 prune，门禁绿）。

## 批次提交记录

| 批次 | 处置 | 基线变化 |
|---|---|---|
| 1 | 删 10 个 kg 探针（A） | 139→109 |
| 2 | 删 10 个 open/preview 系探针（A） | 109→79 |
| 3 | 删 10 个 dump/走线记录脚本（A） | 79→51 |
| 4 | 删 9 探针 + plaza-verify（A/B+C） | 51→22 |
| 5a | 删 7 个带断言批次验收（B/C） | 22→2 |
| 5b | check-skill-center-panel 转 kit + 活载体实测 | 2→0 |
| 6 | 重复走线沉淀 kit 新导出（additive，不删脚本） | 0→0 |

## check-skill-center-panel 转 kit 实测

载体为生产 3080，URL/token 经 run-ego 参数传入；任务 passed（21.8s）：cards=6、genui 过滤=2、恢复=6、详情 body 4249 字符无 frontmatter、焦点环为品牌色（searchField box-shadow）、无 crash face/红横幅。截图（panel/detail × desktop/mobile）上传 `verify-scripts-migration-assets` 分支并 sha256 回读 ok：

- <https://github.com/SparkElf/deepseek-harness-plus/raw/verify-scripts-migration-assets/skill-center-panel-desktop.png>
- <https://github.com/SparkElf/deepseek-harness-plus/raw/verify-scripts-migration-assets/skill-center-detail-desktop.png>

状态标记：⏳ 待迁移；🗑 批N删除（理由分类见下，原件留 git 史）；✅ 已转 kit 任务。

## 删除理由分类

- **A 一次性探针/dump**：无断言、无失败退出码，调试用 DOM/React fiber/几何 dump 或走线记录；登录与导航走线由 kit flows（openDsh/openAiWorkspace/navKnowledge/navSkills/navPlugins/navAgents）覆盖，无唯一验收覆盖。
- **B owner spec 已覆盖**：断言在本仓 owner-local client spec 有对应覆盖，live 批次验收为一次性产物。
- **C 跨仓种子批次验收**：断言的 UI 实现属 dataops 仓（本仓无 KnowledgePanel/kg canvas/plaza tab testid），断言绑定演示种子数据（制度文件夹、平台建设/工作轨迹图谱、任务总线卡片、hello.txt、checkRule.sh、≥6 主体），内嵌 DSH :32000 无稳定载体；一次性发行批次验收，原件留 git 史。

## 脚本清单

| 脚本 | 硬编码端口 | 命中流 | 基线发现数 | kit 替代 | 状态 |
|---|---|---|---|---|---|
| `scripts/check-skill-center-panel.mjs` | 3080 | — | 2 | kit fixtures/auth + flows.navSkills + shot | ✅ 批5转 kit（活载体实测绿） |
| `scripts/deploy/verify-client.mjs` | 3080 | — | 0 | — | ✅ 无需迁移（纯 HTTP boot 清单探针，无浏览器载体；URL 已参数化） |
| `tests/bot-scope-web/bot-scope.spec.mjs` | — | nav-knowledge, nav-skills, nav-agents, open-super-assistant | 0 | flows.nav-knowledge, flows.nav-skills, flows.nav-agents, flows.open-super-assistant | ⛔ 豁免（CI-only Playwright） |
| `tests/bot-scope-web/support/dev-instance.mjs` | — | nav-knowledge | 0 | flows.nav-knowledge | ⛔ 豁免（CI-only Playwright） |
| `tests/bot-self-profile-web/bot-self-profile.spec.mjs` | — | nav-agents, open-super-assistant | 0 | flows.nav-agents, flows.open-super-assistant | ⛔ 豁免（CI-only Playwright） |
| `tests/box-dsh-direct.mjs` | 19999 | — | 2 | kit fixtures/login | 🗑 批3删除（A） |
| `tests/box-retry.mjs` | 19999 | — | 0 | — | ✅ 本 PR 已迁移 |
| `tests/box-verify.mjs` | 19999 | nav-knowledge, nav-plugins | 0 | flows.nav-knowledge, flows.nav-plugins | ✅ 本 PR 已迁移 |
| `tests/dataops-preview/workbench-login.mjs` | 8080 | open-workspace | 0 | flows.open-workspace | ✅ 本 PR 已迁移 |
| `tests/dev3000-verify.mjs` | 3000 | nav-knowledge, nav-skills, nav-plugins | 0 | flows.nav-knowledge, flows.nav-skills, flows.nav-plugins | ✅ 本 PR 已迁移 |
| `tests/dsh-direct-verify.mjs` | 3000 | nav-knowledge, nav-skills, nav-plugins, nav-agents | 2 | flows.nav-knowledge, flows.nav-skills, flows.nav-plugins, flows.nav-agents | 🗑 批3删除（A） |
| `tests/final-acceptance.mjs` | 3000 | open-ai-workspace, portal-login, nav-knowledge, nav-skills, nav-plugins, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.nav-skills, flows.nav-plugins, flows.open-workspace | 🗑 批3删除（A） |
| `tests/kb-preview-probe.mjs` | 3000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批3删除（A） |
| `tests/kb-rightbar-verify.mjs` | 3000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批3删除（A） |
| `tests/kg-home-refresh.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批5删除（C） |
| `tests/kg-kb-regression.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace, open-share-panel | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace, flows.open-share-panel | 🗑 批5删除（C） |
| `tests/kg-mode-acceptance.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批5删除（C） |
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
| `tests/kg-theme-contrast.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批5删除（C） |
| `tests/kg-tools-acceptance.mjs` | 3000, 32000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批5删除（C） |
| `tests/kg-tools-probe.mjs` | 3000, 32000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批3删除（A） |
| `tests/kg-tree-compare.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace | 🗑 批3删除（A） |
| `tests/p8080-verify.mjs` | 8080 | open-ai-workspace, portal-login, nav-knowledge, nav-skills, nav-agents, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.nav-skills, flows.nav-agents, flows.open-workspace | 🗑 批3删除（A） |
| `tests/plaza-click.mjs` | 8080 | open-ai-workspace, portal-login, nav-agents, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-agents, flows.open-workspace | 🗑 批4删除（A） |
| `tests/plaza-explore.mjs` | 8080 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/plaza-verify.mjs` | 8080 | open-ai-workspace, portal-login, nav-agents, open-workspace | 2 | flows.open-ai-workspace, flows.portal-login, flows.nav-agents, flows.open-workspace | 🗑 批4删除（B+C） |
| `tests/plus-web/global-setup.mjs` | — | open-workspace, read-model-selector | 0 | flows.open-workspace, flows.read-model-selector | ⛔ 豁免（CI-only Playwright） |
| `tests/plus-web/plus-web.spec.mjs` | — | nav-skills, nav-plugins, open-workspace, read-model-selector | 0 | flows.nav-skills, flows.nav-plugins, flows.open-workspace, flows.read-model-selector | ⛔ 豁免（CI-only Playwright） |
| `tests/probe-nav.mjs` | 8080 | open-ai-workspace, portal-login, nav-skills, nav-plugins, nav-agents, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-skills, flows.nav-plugins, flows.nav-agents, flows.open-workspace | 🗑 批4删除（A） |
| `tests/resources-tab-check.mjs` | 3000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/reveal-verify.mjs` | 8080 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/share-dialog-acceptance.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, open-workspace, open-share-panel | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.open-workspace, flows.open-share-panel | 🗑 批5删除（C） |
| `tests/skill-action-row-verify.mjs` | — | nav-skills | 2 | flows.nav-skills | 🗑 批5删除（B） |
| `tests/tab-reveal-verify.mjs` | 8080 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/task-form-err.mjs` | 3000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/taskcenter-form-probe.mjs` | 3000 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/where-selected.mjs` | 8080 | open-ai-workspace, portal-login, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.open-workspace | 🗑 批4删除（A） |
| `tests/workbench-verify.mjs` | 3000, 32000 | open-ai-workspace, portal-login, nav-knowledge, nav-skills, nav-plugins, nav-agents, open-workspace | 3 | flows.open-ai-workspace, flows.portal-login, flows.nav-knowledge, flows.nav-skills, flows.nav-plugins, flows.nav-agents, flows.open-workspace | 🗑 批3删除（A） |

## 带断言脚本的逐条删除理由

- `tests/plaza-verify.mjs`（批4，B+C）：页面根 `task-manager-page` 与状态视图/空态由 `packages/client/ui-schedule/tests/task-manager-page.client.spec.tsx` 覆盖；其断言的广场 tab/body（`task-manager-plaza-tab`/`task-manager-plaza-body`/`data-kb-workflow`）testid 不存在于本仓源码，属 dataops 仓 kb-workflow overlay 贡献；8080 网关载体已停。
- `tests/skill-action-row-verify.mjs`（批5，B）：`packages/plus/ui-skill-center/tests/SkillDetail.client.spec.tsx` 的 'SkillDetail action row' 覆盖内置单动作/个人双动作/toggle 往返/分类信息侧栏/无安装方式；上架弹窗由 `SkillCenterPage.publish.client.spec.tsx` 覆盖；走线由 `flows.navSkills` 覆盖。
- `tests/kg-home-refresh.mjs`（批5，C）：收藏/删除刷新断言绑定演示种子 hello.txt 且执行破坏性删除；KB Home 实现属 dataops 仓。
- `tests/kg-kb-regression.mjs`（批5，C）：0.1.25 发行批次回归；断言绑定制度文件夹/checkRule.sh/项目材料种子；KB 面板实现属 dataops 仓。
- `tests/kg-mode-acceptance.mjs`（批5，C）：断言绑定平台建设/工作轨迹图谱、任务总线/个人知识库卡片与 global,department,personal 权限树；kg canvas 实现属 dataops 仓。
- `tests/kg-theme-contrast.mjs`（批5，C）：暗/亮对比度断言绑定任务总线卡片与 canvas 主题桥；实现属 dataops 仓。
- `tests/kg-tools-acceptance.mjs`（批5，C）：kg_add/kg_get/kg_set/kg_del 聊天循环依赖 dataops-ai-admin-dsh-runtime 容器、固定 UID 路径与活模型；工具实现与 E2E 属 dataops 仓。
- `tests/share-dialog-acceptance.mjs`（批5，C）：task 16 批次几何验收；断言绑定制度文件夹与 ≥6 主体种子；KB 分享对话框实现属 dataops 仓。

## ops 侧自写脚本（不在仓内基线，迁移到 ops verify-lib 转调）

| 脚本 | 问题 | 替代 | 状态 |
|---|---|---|---|
| `/root/.dsh/acc134-verify.sh` + `C:/Users/Administrator/ego/acc134/*.mjs` | 自写 token 交换/截图/上传 | `boot-target.runEgoTask` + `shot.shotSet` + `--upload` | 归档，一次性批次产物，不再复用 |
| `/root/.dsh/accept-boot.sh` | 自写 mirror boot + 探针 | `boot-target.withVerifyTarget`（:3091） | 保留为 mirror 专用探针（登记例外）；新验收走 kit |
| `/root/.dsh/verify-125.sh` / `verify-126.sh` 等历史批次脚本 | 一次性批次产物 | 归档，不再复用 | 归档 |
| `/root/projects/home-diag*.mjs` | 自写登录/截图诊断（Playwright + google-chrome，已退役载体） | kit flows + shot | ✅ 已退役（删 8 个 home-diag*.mjs；登录/导航走线由 kit flows 覆盖，无唯一验收覆盖，无引用） |

ops 侧收尾：仓内基线已 0/0（批1–5），新增 proactive/skill-market/tool-disclosure/plaza-sort 等验收脚本均经 `globalThis.__VERIFY_KIT__` + kit helpers（ego-page/flows/boot-target），无新增手写登录/boot/截图。home-diag 一次性诊断已删除；accept-boot 作为 mirror 专用探针登记例外保留。

## 批6（backlog-kit-validator）：重复走线沉淀 kit（additive）

仓内基线保持 0/0，本批不删脚本。ops 侧 `/root/.dsh/verify-tasks/` 批次脚本（plus254/255/256/258、icons-187、verify-189/190/191/194 系）虽经 `globalThis.__VERIFY_KIT__` 运行，但每批重复手写相同走线；本批把走线沉淀为 kit flows 新导出（既有导出签名不变），`install-ops-lib.mjs` 的 MODULES.flows 同步新导出名。

| 新导出 | 来源走线（重复处） | 职责 |
|---|---|---|
| `clearOverlays` | plus254/255/256/258-verify、tests/proactive-resident/proactive-toggle/tool-disclosure/session-export-picker-3091-verify | acknowledgeOverlays + cleanupBackdrop 一次走线 |
| `waitAppReady` | plus25x-verify waitReady、tests/proactive-resident-3091-verify | 新建会话/New session 按钮轮询就绪 |
| `expandSidebarGroup` | plus25x-verify expandProjects | workspace 组头展开（只匹配 `data-row-key^="workspace:"` 行，同名会话行不参与） |
| `readSessionRows` | plus25x-verify readResidentRows、tests/proactive-resident-3091-verify | 会话行组/置顶/bot 头像读取 |
| `runScheduleNow` | plus25x-verify heartbeatRunNow | 自动化面板→全部→任务行→操作菜单→立即执行（重试有界） |
| `readSkillIconState` | plus254/256/258-verify iconState、plus254-brand-check/icons-diag、plus256-icons-probe | 技能图标 artwork/brand/semantic 聚合 |
| `openSkillsBundled` | plus256/258-verify openSkills、verify-194-ui openSkillCenter | navSkills + 行加载 + bundled view-all |
| `setThemePreference` | verify-194-ui、tests/skill-row-artwork.mjs | 账号菜单→设置→通用→主题→Escape 验关闭 |

focused 单测：`flows-reusable-walks.spec.mjs`（jsdom stub page，19 用例）+ 既有 kit spec 回归，53/53 绿。ops 代表转调：`verify-194-ui.mjs` 改经 `/root/.dsh/verify-lib/` shim 调 kit 新导出（本地 ops 改动，不进仓 PR；chain-258-closeout 确认零接触该脚本；plus258 系正被 chain-258 使用，不碰）。PR 合入 master 前运行转调脚本须设 `DSH_VERIFY_KIT_DIR=<worktree>/scripts/deploy/verify-kit`。

## 迁移方法

1. 新验收一律写 kit 任务（`globalThis.__VERIFY_KIT__`），经 `run-ego.mjs` 运行；载体 URL/端口只作参数传入。
2. 迁移存量脚本：把其检查逻辑改写为 kit 任务，删除 playwright/明文凭据/自写 goto-token，跑通后从基线删除该文件条目（`pnpm run verify-verify-kit-usage --prune` 退役已消失的条目）。
3. CI-only Playwright 套件（tests/plus-web、tests/bot-scope-web、tests/bot-self-profile-web）豁免，不迁移。
