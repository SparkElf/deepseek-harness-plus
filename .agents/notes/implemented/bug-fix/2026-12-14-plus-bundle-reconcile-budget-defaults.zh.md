# Agent Note：Plus bundle 默认值为每个 edition 携带 session-query reconcileBudgetMs

Status: implemented

[English](2026-12-14-plus-bundle-reconcile-budget-defaults.md) | 中文

## Problem

`reconcileBudgetMs` 让部署在持续变化语料下选择优雅 session-query 对账。personal 宿主在 home 层 `$DSH_HOME/cordis.patch.yml` 声明它（`25000`），loader 最后应用。edition 容器（team、intranet-team、police）无 home 层，bundle profile 是它们启动的唯一组合——而它未声明该字段。这些 edition 因此走严格两轮稳定性契约，在并发写入负载下拒绝每次内容搜索，而 personal 宿主可答。

## Decision

**bundle profile 默认值声明 `session-query-sqlite.config.reconcileBudgetMs: 25000`，使每个 edition 无需 home 层即选择优雅对账。** personal 宿主 home 层值仍最后应用并可覆盖它；bundle 默认值是触达容器的底线。spec 钉 bundle `cordis.patch.yml` 行携带该键。

## Alternatives considered

**仅 home 层启用。** 拒绝：edition 容器无 home 层，预算永不触达它们，其内容搜索在并发写入下持续拒绝。

**给每个 edition 容器注入 home 层。** 拒绝：跨 edition 重复同一配置并增加逐容器维护产物；bundle 默认值是每个 edition 已启动的唯一组合。

## Consequences

- 所有 edition 启动即带优雅对账，单次观察受 25000 ms 墙钟预算约束；结果可能滞后一个 revision（会话在观察中途变化）但永不阻塞。
- home 层仍是逐部署覆盖；bundle 默认值不移除它。

## Testing

`packages/bundle/plus/tests/bundle-reconcile-budget.spec.ts` 解析 bundle `cordis.patch.yml`，断言 `session-query-sqlite` 行携带 `reconcileBudgetMs: 25000`。

## Related

[graceful-reconcile Agent Note](../architecture/2026-12-05-session-query-graceful-reconcile.zh.md) 拥有字段语义；本 note 拥有它经 bundle 默认值触达全 edition。
