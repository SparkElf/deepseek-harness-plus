# Agent Note: Query skill routing stability and proactive table exclusion

Status: implemented

English | [中文](2026-12-14-query-skill-routing-and-table-exclusion.zh.md)

## Problem

The `dataops-query` skill triggered inconsistently. The catalog description — the only routing text the model sees before loading a skill — is a provider constant in `downstream/packages/plugins/dataops-managed/src/index.ts`, and it carried four trigger words (问数/取数/查数据/要报表). The richer user vocabulary (查数/拉表/出报表/统计/有多少/查一下/平台数据/SQL 取数) sat in the SKILL.md body, visible only after load. The description existed in three carriers (provider constant, SKILL.md frontmatter, `i18n/zh.json`) with no gate pinning them together, and they had drifted. The boundary with `data-insight-analysis` was one-way: the analysis description excluded plain queries, but the query description never named the analysis side, so mixed requests routed unpredictably.

Table selection had no exclusion rule. Backup copies (`_old`/`_tmp` suffixes and prefixes), platform overwrite backups (`__dataops_bak_<table>_<timestamp>`), session temporary objects, query-staging intermediates (`mcp_result_<date>_<hash>`), and system schemas could enter the candidate list and the generated SQL. Administrators received no prompt to govern the AI visibility of such tables, although the platform already enforces resource-level `aiVisible` in retrieval and exposes it through `govern_metadata`.

## Decision

One routing description, three synchronized carriers. The provider constant, the SKILL.md frontmatter, and the i18n restatement carry identical text: the user vocabulary, the exclusion-and-disclosure behavior, and both sides of the analysis boundary (plain queries stay here; deep analysis triggers `data-insight-analysis`, which uses this skill as its fetch layer). `tests/query-skill-routing.test.ts` pins the three carriers equal, pins the vocabulary, and pins the boundary. `data-insight` carries the mirrored description with form routing and an explicit negative boundary, pinned by its own three-carrier case in `tests/skill.test.ts`.

`QUERY_SKILL_ROOT` is the skill directory, matching `dataops-collect` and `dataops-governance`, so relative `references/` and `scripts/` paths resolve as written.

Rule 0 excludes before the selection list and before SQL; both surfaces share one kept/excluded split from `skills/dataops-query/scripts/table-exclusion.mjs` (pure functions, no dependencies). The pattern set is evidenced from the live local Doris enumeration and backend naming: suffix tokens `_old/_tmp/_bak/_temp` with optional date/sequence tails, prefix tokens `old_/tmp_/temp_/bak_/_bak_/__dataops_bak_`, SQL Server `#`/`##`, PostgreSQL `pg_temp_*`/`pg_toast*`, `mcp_result_<YYYYMMDD>_<hash>`, system schemas (`information_schema`, `pg_catalog`, `mysql`, `__internal_schema`, `performance_schema`, `sys`) and platform-internal databases (`dataops_agent_staging`, `dataops_audit`). Matching is token-based, so `bold_orders` and `temperature_reading` stay. The skill discloses the excluded count and names; an excluded table the user explicitly names is used only after the model states its backup/temporary nature.

After the exclusion list exists, the skill checks the current DataOps identity context (the `isAdmin`/`isSuperAdmin` criteria in `tool-scope.ts`: `roleCodes`/`primaryRole` 管理员/超级管理员 or `systemKeys` ADMIN/SUPER_ADMIN; an unresolvable context counts as non-admin). An administrator gets one proactive reminder offering to set the excluded tables AI-invisible, with the list; any change goes through the `dataops-governance` chain (`search_resources` → preview → explicit user confirmation → `govern_metadata` `confirmed=true` → readback) and never executes without approval. Non-administrators get exclusion and disclosure only. The role check decides whether to offer the reminder; enforcement stays with the platform API, keeping the [single-authorization-principal decision](../architecture/2026-09-01-managed-integration-single-authorization-principal.md) intact.

## Verification

- Focused: `query-skill-routing.test.ts` (9 cases), `activation.test.ts` (8), `data-insight/tests/skill.test.ts` (9) — 26/26 green in the fix worktree.
- The skill frontmatter/link scan gate passes for both packages (12 skill files); both packages build (`tsc-compat` + `tsdown`) and `node --check lib/index.js` passes.
- CLI smoke: a mixed candidate list splits 3 kept / 5 excluded with reasons; negative controls cover suffix/prefix/date variants, `#`/`##`, staging intermediates, system and temp schemas, and keep substring lookalikes.
- Evidence: `/root/.dsh/evidence/query-skill-stabilize/` (test logs, scan output, CLI smoke, AGENTS.md diff).

## Alternatives considered

**Edit only the SKILL.md frontmatter.** The catalog reads the provider constant, so a frontmatter-only edit changes no routing text — the observed "fixes that don't take" mechanism. The sync gate makes the three carriers one fact.

**Substring matching for old/tmp.** `bold_orders` and `temperature_reading` would be excluded. Token-based prefix/suffix matching keeps business tables and still covers every evidenced naming variant.

**Enforce the admin branch in plugin code.** A plugin-side role gate on governance would replicate platform permission policy against the managed single-principal decision. The reminder is model guidance; `govern_metadata` and the DataOps API remain the only enforcement point.

**Keep the package root as resourceBase and write full relative paths.** Leaves `dataops-query` the outlier among its sibling skills and keeps reference paths as written unresolvable.

## Consequences

Routing text changes now require passing the carrier-sync gate, so drift fails tests instead of silently degrading triggering. Exclusion is deterministic, disclosed, and shared by the list and SQL surfaces. Administrators receive a governance prompt with a hard approval gate; other users see no change offer. The personal edition is untouched: it mounts `data-insight` alone, whose form hint and the global `~/.dsh/AGENTS.md` query-trigger convention route platform-data requests to an explicit unavailable notice. Carrier ownership stays with [the managed-profile ownership note](../architecture/2026-10-18-the-managed-profile-owns-the-dataops-query-skill.md); this note owns routing text and exclusion behavior.

## Recorded facts

- `references/metadata-query.md` is referenced by the query SKILL.md but ships only in the DataOps workspace image carrier (`dataops/infra/docker-workspace/plugin-src`), not in the npm package; the package gap predates this change and is recorded for the governance migration that retires `plugin-src`.
- The source repository `SparkElf/dsh-plugins-plus` is archived (read-only since 2026-12-10); the fix was first verified there (commit `c60ecc5`, kept as evidence) and ported to this monorepo, the single active source.
- The global `~/.dsh/AGENTS.md` gained a six-line 「问数触发约定」 section (team form loads `dataops-query` first; personal form declares unavailability and asks for user data; exclusion + admin reminder rule), approved and applied outside this repository.
