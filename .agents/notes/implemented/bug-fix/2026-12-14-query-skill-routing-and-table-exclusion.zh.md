# Agent Note：问数技能路由稳定性与主动选表排除

Status: implemented

[English](2026-12-14-query-skill-routing-and-table-exclusion.md) | 中文

## Problem

`dataops-query` 技能触发不稳定。目录 description——模型加载技能前唯一能看到的路由文本——是 `downstream/packages/plugins/dataops-managed/src/index.ts` 里的 provider 常量，只带四个触发词（问数/取数/查数据/要报表）。更丰富的用户口径（查数/拉表/出报表/统计/有多少/查一下/平台数据/SQL 取数）写在 SKILL.md 正文，加载后才可见。description 存在三份载体（provider 常量、SKILL.md frontmatter、`i18n/zh.json`），没有门禁钉住三者一致，且已漂移。与 `data-insight-analysis` 的边界是单向的：分析技能的 description 排除了单纯查数，问数技能的 description 却从未指认分析侧，混合请求路由摇摆。

选表没有排除规则。备份副本（`_old`/`_tmp` 后缀与前缀）、平台覆盖备份（`__dataops_bak_<表>_<时间戳>`）、会话临时对象、查询暂存中间结果（`mcp_result_<日期>_<hash>`）与系统 schema 都可能进入候选清单和生成的 SQL。管理员不会收到治理这些表 AI 可见性的提醒，尽管平台检索已按资源级 `aiVisible` 硬过滤并经 `govern_metadata` 暴露该开关。

## Decision

一份路由 description，三载体同步。provider 常量、SKILL.md frontmatter 与 i18n 复述承载完全相同的文本：用户口径触发词、排除与披露行为、分析边界的双向指认（单纯查数留在本技能；深度分析触发 `data-insight-analysis`，其以本技能为取数执行层）。`tests/query-skill-routing.test.ts` 钉住三载体相等、触发词覆盖与边界句。`data-insight` 承载镜像 description（含取数形态路由与显式负边界），由其 `tests/skill.test.ts` 的三载体用例钉住。

`QUERY_SKILL_ROOT` 改为技能目录，与 `dataops-collect`、`dataops-governance` 一致，相对 `references/` 与 `scripts/` 路径按书写即可解析。

规则 0 在选表清单与 SQL 之前都执行排除；两处共享 `skills/dataops-query/scripts/table-exclusion.mjs`（纯函数、无依赖）的同一份 kept/excluded 结果。模式集合按本地 Doris 实库枚举与后端命名实证：后缀 token `_old/_tmp/_bak/_temp` 可带日期/序号尾，前缀 token `old_/tmp_/temp_/bak_/_bak_/__dataops_bak_`，SQL Server `#`/`##`，PostgreSQL `pg_temp_*`/`pg_toast*`，`mcp_result_<YYYYMMDD>_<hash>`，系统 schema（`information_schema`、`pg_catalog`、`mysql`、`__internal_schema`、`performance_schema`、`sys`）与平台内部库（`dataops_agent_staging`、`dataops_audit`）。判定按 token，`bold_orders`、`temperature_reading` 保留。技能披露被排除表数与名单；用户明确指名的被排除表，须先说明其备份/临时性质再按用户明示执行。

排除清单产出后，技能按当前 DataOps 身份上下文判角色（`tool-scope.ts` 的 `isAdmin`/`isSuperAdmin` 口径：`roleCodes`/`primaryRole` 含管理员/超级管理员或 `systemKeys` 含 ADMIN/SUPER_ADMIN；判定不了按非管理员）。管理员收到一句主动提醒，附被排除表名单，询问是否置 AI 不可见；任何变更走 `dataops-governance` 正规链（`search_resources` → preview → 用户明确确认 → `govern_metadata` `confirmed=true` → 回读），未批准绝不执行。非管理员只排除与披露。角色判定只决定是否发出提醒；执行强制仍在平台 API，维持[单一授权主体决策](../architecture/2026-09-01-managed-integration-single-authorization-principal.zh.md)不变。

## Verification

- focused：`query-skill-routing.test.ts`（9 用例）、`activation.test.ts`（8）、`data-insight/tests/skill.test.ts`（9）——修复 worktree 26/26 绿。
- 两包技能 frontmatter/链接扫描门通过（12 个技能文件）；两包构建（`tsc-compat` + `tsdown`）与 `node --check lib/index.js` 通过。
- CLI 冒烟：混合候选清单 3 保留 / 5 排除并带原因；负对照覆盖后缀/前缀/日期变体、`#`/`##`、staging 中间结果、系统与临时 schema，并保留子串相似业务表。
- 证据：`/root/.dsh/evidence/query-skill-stabilize/`（测试日志、扫描输出、CLI 冒烟、AGENTS.md diff）。

## Alternatives considered

**只改 SKILL.md frontmatter。** 目录读的是 provider 常量，只改 frontmatter 不改变路由文本——这正是「改了也不生效」的机制。同步门把三载体变成一个事实。

**old/tmp 裸子串匹配。** `bold_orders`、`temperature_reading` 会被误杀。按 token 的前后缀匹配保留业务表，仍覆盖全部实证命名变体。

**在插件代码里强制管理员分支。** 插件侧对治理做角色门禁会复制平台权限策略，违背受管单一授权主体决策。提醒是模型指引；`govern_metadata` 与 DataOps API 仍是唯一强制点。

**保留包根 resourceBase、写全相对路径。** 让 `dataops-query` 继续做兄弟技能中的异类，按书写的参考路径仍不可解析。

## Consequences

路由文本改动现在必须过载体同步门，漂移会在测试里失败而不是静默劣化触发。排除是确定性的、披露的、清单与 SQL 共享的。管理员收到带硬批准门的治理提醒；其他用户看不到变更提议。个人版不受影响：只挂 `data-insight`，其形态提示与全局 `~/.dsh/AGENTS.md` 问数触发约定把平台数据请求路由到显式不可用告知。载体归属仍由 [managed profile 所有权 Note](../architecture/2026-10-18-the-managed-profile-owns-the-dataops-query-skill.zh.md) 持有；本 Note 持有路由文本与排除行为。

## Recorded facts

- 问数 SKILL.md 引用的 `references/metadata-query.md` 只随 DataOps 工作区镜像载体（`dataops/infra/docker-workspace/plugin-src`）发行，npm 包未携带；该缺口先于本次改动存在，登记给退役 `plugin-src` 的治理迁移。
- 源仓 `SparkElf/dsh-plugins-plus` 已归档（2026-12-10 起只读）；修复先在该仓验证（提交 `c60ecc5`，保留作证据），再移植到本 monorepo——唯一活跃源。
- 全局 `~/.dsh/AGENTS.md` 新增六行「问数触发约定」段（团队形态先 load `dataops-query`；个人形态告知不可用并请用户提供数据；排除＋管理员提醒规则），经批准在本仓之外落地。
