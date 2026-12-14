# Agent Note: Plus bundle default carries session-query reconcileBudgetMs for every edition

Status: implemented

English | [中文](2026-12-14-plus-bundle-reconcile-budget-defaults.zh.md)

## Problem

`reconcileBudgetMs` opts a deployment into graceful session-query reconciliation under a continuously changing corpus. The personal host declared it in the home layer `$DSH_HOME/cordis.patch.yml` (`25000`), which the loader applies last. Edition containers (team, intranet-team, police) carry no home layer, so the bundle profile was the only composition they boot — and it did not declare the field. Those editions therefore ran the strict two-attempt stability contract and refused every content search under concurrent write load, while the personal host answered.

## Decision

**The bundle profile default declares `session-query-sqlite.config.reconcileBudgetMs: 25000`, so every edition opts into graceful reconciliation without a home layer.** The personal host's home-layer value still applies last and may override it; the bundle default is the floor that reaches the containers. A spec pins the bundle `cordis.patch.yml` row carrying the key.

## Alternatives considered

**Keep the enablement home-layer-only.** Rejected: edition containers carry no home layer, so the budget never reaches them and their content search keeps refusing under concurrent writes.

**Inject a home layer into each edition container.** Rejected: it duplicates the same configuration across editions and adds a per-container artifact to maintain; the bundle default is the single composition every edition already boots.

## Consequences

- All editions boot with graceful reconcile bounded by a 25000 ms wall-clock budget per observation; a result may lag one revision behind a session that changed mid-observation but never blocks.
- The home layer remains the per-deployment override; the bundle default does not remove it.

## Testing

`packages/bundle/plus/tests/bundle-reconcile-budget.spec.ts` parses the bundle `cordis.patch.yml` and asserts the `session-query-sqlite` row carries `reconcileBudgetMs: 25000`.

## Related

The [graceful-reconcile Agent Note](../architecture/2026-12-05-session-query-graceful-reconcile.md) owns the field semantics; this note owns its edition-wide reach through the bundle default.
