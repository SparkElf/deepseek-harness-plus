# Agent Note: 退役被 #857/#860/#861 收编进 master 的三个 Plus 补丁

Status: implemented

[English](2026-12-11-retire-three-baked-plus-patches.md) | 中文

## Problem

`dshPlus.sourceBase` 推进到 `0795d9fa1f`（tag `plus260-source-base`）后，三个 `dsh-source` 补丁对 tag 的干净 checkout 双向不 apply，在 mirror 构建的 `dsh-plus apply` 分类步失败——与 [responses-reasoning-status 退役](2026-12-11-retire-responses-reasoning-status-patch.zh.md)同一失败形态。`client-ui-primitives-plus`、`client-ui-workspace-plus`、`image-offload-hoist-replay` 携带的 Plus 行为已被近期 PR 原生实现进 master：#857（技能中心图标尺寸归一）对应 `ui-primitives`，#860（lucide 消息图标、去双 clock）对应 `ui-workspace`，#861（CI 契约套件重建）对应 `session-query`/`compaction-image-offload`。增量已在场，正向 apply 会重复插入；周边上下文被这些 PR 改动漂移，反向 apply 不再匹配。两向都无法分类，`sourcePatchState` 抛错。

## Decision

退役这三个补丁：移除其 `dshPlus.patchSet.entries` 并删除补丁文件。每个残留 hunk 均已逐项核对原生存在于 tag 处的 master——`ui-primitives` 含 `dsh-util-text-search` 依赖、其 tsconfig 引用、`BackLink`/`SemanticFileIcon`/`CatalogPicker`/`SKILL_LOGO_ARTWORK` 导出、DetailDocument 正文 CSS；`ui-workspace` 含 `workspace/archive-rejected` 运行时（`src/client/index.ts:124/286/386`）及其测试（`tests/apply.client.spec.ts:633`）；`session-query-sqlite` 含 `_persistObservedSession`（`src/index.ts:724`）及其调用点（`:571`），单份无重复。mirror 从 monorepo 源构建，源已携带这些行为，故退役对宿主无损。这三个包退出 republish 集；registry 消费方在下次 dsh base 发行前装官方 `0.2.3-alpha.4` 变体，与 responses-reasoning-status 退役同一披露模式。退役后其余 59 个 entry 全部可分类（正向或反向）。`anysearch-inject-agents.patch` 是对安装包图打的 npm 类补丁，非 `dsh-source` entry，不在 `patchSet.entries` 中；其在源 checkout 上双向失败属预期且存量。

## Alternatives considered

- 对当前 master 刷新补丁：拒——每个 hunk 均已收编，刷新只会产出空补丁或在漂移上下文处重复插入；退役记录的是诚实状态。
- 回退 #857/#860/#861 以恢复反向匹配：拒——撤销已评审的原生修复，回归本批要验收的图标与 session-query 行为。
- 保留补丁并绕过分类：拒——`dsh-plus apply` 失败即关闭，mirror 构建无法继续。

## Consequences

`dsh-plus apply` 对新 base 分类全部剩余源补丁，mirror 构建得以继续。republish 集缩小 `dsh-client-ui-primitives`、`dsh-client-ui-workspace` 及 `session-query`/`compaction-image-offload` 包；npm 消费方在下次 base 发行前见官方变体，而从源构建的 mirror 携带已收编行为。孤儿 `anysearch-inject-agents.patch` 仍为已知 npm 类产物，披露且不在本批范围。

## Verification

`plus260-source-base` 处的干净 worktree 以逐 hunk `git apply --reject` 分析加 master 内容 grep 确认收编（每个残留增量恰好存在一份）。退役后对 59 个 entry 的双向扫描报零源补丁双向失败。`node downstream/tools/downstream.mjs verify` 与 `verify:plus-governance` 绿。

## Related

- [responses-reasoning-status 退役](2026-12-11-retire-responses-reasoning-status-patch.zh.md)——plus258 批同形的收编退役模式。
- [DataOps web profile 同步契约](2026-12-11-dataops-web-profile-sync-contract.zh.md)——同一 alpha.260 批的 profile 同步调和。