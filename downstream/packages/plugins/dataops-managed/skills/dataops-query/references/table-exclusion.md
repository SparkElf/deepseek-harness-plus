# 选表排除：old/tmp 类表、临时表与系统 schema

问数选表的硬规则参考。入口硬规则见 SKILL.md「四、选表策略」规则 0；本文件给完整模式集合、引擎方言、判定脚本与管理员提醒流程。

## 时机与生效位置

- **两处生效**：生成候选选表清单（SKILL.md 第三节确认清单）之前、生成 SQL 之前，都要先排除。
- 清单与 SQL 只使用过滤后的 kept 结果；被排除表不得出现在 FROM/JOIN/子查询里。
- 用户明确指名要查某张被排除表时，说明其备份/临时/系统性质与风险，按用户明示执行，不静默放行。

## 排除集合（按实际库命名实证）

实证来源（2026-12-14 只读核验）：本地 Doris 16 库枚举；DataOps 后端覆盖备份命名 `__dataops_bak_<原表>_<时间戳>`（backend/src/resources/resource-spreadsheet-import-backup.ts）；PG 修复脚本 `_bak_workflows_20261101`（backend/scripts/repair-dev-baseline-20261204.sql）；staging 库中间结果 `mcp_result_<日期>_<hash>`（dataops_agent_staging）。

1. **后缀变体**（大小写不敏感）：`_old`、`_tmp`、`_bak`、`_temp` 结尾；含后接日期/序号的变体 `_old_20261101`、`_tmp_01`、`_bak_20261101`；裸名 `old`/`tmp`/`bak`/`temp` 同样排除。
2. **前缀变体**：`old_`、`tmp_`、`temp_`、`bak_`、`_bak_` 开头（实证 `_bak_workflows_20261101`）；平台覆盖备份前缀 `__dataops_bak_`。
3. **临时表（按引擎方言）**：
   - MySQL/Doris：`CREATE TEMPORARY TABLE` 建的会话级临时表不作业务选表来源；
   - SQL Server：`#`/`##` 前缀的本地/全局临时表；
   - PostgreSQL：`pg_temp_*`（含 `pg_toast*`）临时 schema 下的对象；
   - 平台中间结果：`mcp_result_<YYYYMMDD>_<hash>`（dataops_agent_staging 的查询暂存）；read_query_result 读结果不受影响，但不得当业务表选入清单。
4. **系统 schema 与平台内部库**：`information_schema`、`pg_catalog`、`mysql`、`__internal_schema`、`performance_schema`、`sys`；平台内部库 `dataops_agent_staging`、`dataops_audit`。用户明确要查平台元数据时走 SKILL.md 第二节的 metadata-query 路径，不受本排除限制。

误报保护：`bold_orders`（old 只是词内子串）、`temperature_reading`（temp 后无下划线）这类业务表不排除；判定按 `_` 分隔的词缀 token，不做裸子串匹配。

## 判定脚本

`scripts/table-exclusion.mjs`（纯函数，无依赖；在技能目录下运行）：

```bash
echo '["dwd_order","dwd_order_old","tmp_sales",{"name":"tables","schema":"information_schema"}]' \
  | node scripts/table-exclusion.mjs
```

输入：字符串数组或 `{name, schema?}` 对象数组（也接受 `{candidates:[...]}` 包裹；支持 `schema.table` 点号写法）。输出：`{kept, excluded:[{name,schema,reason}], excludedCount}`。选表清单与 SQL 生成两处都用同一份 kept 结果。

## 披露

向用户披露：被排除表数、名单摘要（表名+排除原因类别）。确认清单呈现时一并给出，不静默丢弃。

## 管理员提醒（AI 可见性治理）

排除清单产出后：

1. **判角色**：以当前 DataOps 身份上下文为准——`roleCodes`/`primaryRole` 含「管理员」或「超级管理员」，或 `systemKeys` 含 `ADMIN`/`SUPER_ADMIN`（与插件 `tool-scope.ts` 的 `isAdmin`/`isSuperAdmin` 同口径）；上下文带权限清单时以清单为准。**判定不了按非管理员处理。**
2. **管理员**：主动一句提醒「是否要把这些被排除的 old/tmp/临时表修改为 AI 不可见？」，列出被排除表名单，询问是否批量治理。
3. **变更必须走正规治理链**（dataops-governance 技能）：`search_resources` 查真值 → 模型生成 preview（资源级 `aiVisible=false`）→ 用户明确确认 → `govern_metadata` apply（`confirmed=true`）→ 回读汇报。**未获用户明确批准不执行任何变更**；禁止 shell/SQL 直写元数据。
4. **非管理员**：只排除与披露，不提醒变更、不发起治理。
