# CI principles

English | [中文](ci-principles.zh.md)

CI is a minimal, fast pull-request gate. It proves the change is safe to review; the heavy verification tiers run locally.

- **Minimal**: PR CI keeps only the contract gates a reviewer cannot re-derive by reading the diff: the `PR scope` classification and the `Checks` job (governance, verify-kit usage, lint, agent-test-kit tests, affected unit tests, dependency policy, incremental typecheck). It builds nothing, installs no browser, and runs no replay, journeys, snapshots, coverage, or benchmarks.
- **Fast**: PR CI targets a few minutes. A slow gate is a defect: either it is not part of the minimal gate set, or its scope is too wide.
- **Semantic and incremental**: gates select work from the changed files. `scripts/ci-pr-scope.mjs` classifies the change set (bump-only, docs-only, pack-skippable), and `test:affected` routes `tests/impact-domains.yaml` domains to their `unit` / `replay` / `journeys` tiers. Never widen a gate to the whole repository for a local change.
- **Local owns the heavy tiers**: `test`, `test:snapshot`, `test:web`, `test:coverage`, `build`, replay, journeys, benchmarks, and real-API e2e run locally or by explicit request, not as PR gates.
- **One gate inventory**: `scripts/run-gates.ts` owns the gate list; the workflow only wires the minimal PR gate set.
