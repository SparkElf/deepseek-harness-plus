# CI 原则

[English](ci-principles.md) | 中文

CI 是最小、快速的 PR 门禁：它证明这次改动可以安全进入 review；重型验证在本地跑。

- **最小化**：PR CI 只保留 reviewer 无法从 diff 推导出的契约门禁：`PR scope` 分类与 `Checks` job（governance、verify-kit usage、lint、agent-test-kit 测试、affected 单测、依赖策略、增量类型检查）。不构建、不装浏览器，不跑 replay、journeys、快照、覆盖率、基准。
- **快**：PR CI 目标是几分钟。慢门禁是缺陷：要么不该在最小门禁集里，要么范围过宽。
- **语义 + 增量**：门禁按改动文件选工作。`scripts/ci-pr-scope.mjs` 对改动集分类（bump-only / docs-only / pack-skippable），`test:affected` 把 `tests/impact-domains.yaml` 的域路由到 `unit` / `replay` / `journeys` tier；不为局部改动放宽到全仓。
- **重型 tier 在本地**：`test`、`test:snapshot`、`test:web`、`test:coverage`、`build`、replay、journeys、benchmarks、real-API e2e 在本地或按明确请求运行，不作为 PR 门禁。
- **一份门禁清单**：门禁清单归 `scripts/run-gates.ts`；workflow 只接线最小 PR 门禁集。
