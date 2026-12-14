# Agent Note: Retire the orphan CI gate modes and the doc-graphs family

Status: implemented

English | [中文](2026-12-12-ci-orphan-modes-and-doc-graphs-retirement.zh.md)

## Problem

The [CI rebuild to the retained contract suite](2026-12-11-ci-rebuild-keep17-contracts.md) left `scripts/run-gates.ts` with eighteen `ci-*` modes whose workflows are gone: `ci-contracts` alone keeps a live consumer (`check:ci:contracts` in `.github/workflows/ci.yml`), while the other modes, their gate-construction functions, and their `check:ci*` package scripts are reachable only from `scripts/run-gates.spec.ts`. The same cleanup deleted `scripts/gen-doc-graphs.ts` and left six generated documents without a generator — `docs/capability-seams.md`, `docs/graph-atlas.md`, `docs/event-producer-consumer.md`, `docs/agent-lifecycle.md`, `docs/tool-execution-pipeline.md` (each with a Chinese counterpart and pairing record) and `apps/cli/composition.md` — whose headers still instruct readers to run the deleted script while their content drifts from the source it once projected. `release.yml` still selects the retired `vm-backup` self-hosted pool through `DSH_CI_FAILOVER_LINUX`, a pool that no longer exists; the [archived failover runbook](../../archived/process/2026-07-26-ci-failover-runbook.md) and [archived blacksmith failover leg](../../archived/process/2026-09-09-blacksmith-failover-leg.md) record the retired switch design.

## Decision

Delete the eighteen orphan modes (`ci-primary`, `ci-linux-primary`, `ci-static`, `ci-lint-contracts-ready`, `ci-coverage`, `ci-coverage-shard`, `ci-unit`, `ci-bench`, `ci-bench-prebuilt`, `ci-snapshot`, `ci-artifacts`, `ci-consumers`, `ci-build`, `ci-consumers-prebuilt`, `ci-web-snapshot-prebuilt`, `ci-windows-blocking`, `ci-windows-complete`, `ci-windows-observational-ready`), the twenty-eight gate functions only they call, and their eighteen `check:ci*` package scripts. `ciWorkerEnvironment` goes with them: the retained `ci-contracts` inventory reads none of the worker settings it injected. `snapshotGate` loses its `skipWebAdapters` option because no config reads `DSH_SNAPSHOT_SKIP_WEB_ADAPTERS`. The retained surfaces keep their gate graphs: the seventeen `ci-contracts` gates, the `node-compat`, `check-all`, `hygiene`, `doc-sync`, `doc-quick`, and `i18n` aggregates, and the scheduler, executor, and process-tree teardown.

Delete the six generator-less documents with their Chinese counterparts and pairing records (sixteen files). Retarget every inbound link: capability-seam references go to [architecture.md#capability-seams](../../../../docs/architecture.md#capability-seams), tool-pipeline and interception references go to [subsystems/tools.md#execution-extensible-waterfalls-plus-monotonic-policy](../../../../docs/subsystems/tools.md#execution-extensible-waterfalls-plus-monotonic-policy), and the composition-graph sentences are deleted because `cordis.patch.yml` remains the row authority. The Chinese retargets use explicit `<a id>` anchors matching the English slugs, the repository's cross-locale anchor convention. The website manifest drops the three published family pages, the pairing switcher exemption list drops the five deleted English sources, and the vendor-rescope skip table drops the deleted generator and event-catalog rows.

`release.yml` runs both jobs on `ubuntu-24.04`; the dead selector comments and the always-true `runner.environment == 'github-hosted'` cache conditions go with the pool. The Windows signing runner in `plus-desktop-package.yml` is a separate, live pool and stays.

## Alternatives considered

**Revive `gen-doc-graphs.ts` as a manual tool and mark the six documents as static snapshots.** Rejected: the generator has no owner and no freshness gate after the CI rebuild, so a revived manual tool recreates the same drift one manual step later. The kept generated catalogs (config, tool, persistence, module graph) already carry the enumerable facts with live generators and freshness gates; the relationship prose belongs to architecture.md and the subsystem pages.

**Keep the orphan modes for future workflows.** Rejected: a mode without a consumer is untested surface — its gate graph rots against the package scripts it names, and restoring a workflow later is cheaper against a clean runner than against eighteen stale aggregates.

## Consequences

`check:ci:contracts` is the only `check:ci*` entry point; the local aggregates (`check-all`, `hygiene`, `doc-sync`, `doc-quick`, `i18n`, `node-compat`) keep their full gate graphs, and `run-gates.spec.ts` pins the retained modes and the scheduler machinery. The doc-graphs family's role definitions live in architecture.md's Capability seams section and the tools subsystem execution section; the zh anchors make both reachable from Chinese sources with the same fragment. The release dependency-layout and pack jobs always run on the hosted `ubuntu-24.04` image.