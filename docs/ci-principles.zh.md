# CI 原则

[English](ci-principles.md) | 中文

PR 不跑 CI。作者（在本仓库里是编码 agent）在本地跑相关检查——`pnpm run test:affected`、`typecheck-changed`、`test:lint`、治理脚本——本地验证就是门禁。

- **PR CI 关闭**：`.github/workflows/ci.yml` 已删除，push / pull request 不自动跑任何东西；改在本地跑 `pnpm run` 检查。
- **本地拥有验证**：受影响单测、typecheck、lint、文档检查、构建、replay、快照、覆盖率、基准都在本地或按明确请求运行。
- **不重复门禁**：作者已跑过的通过检查不再重跑；只在被要求、排障、或代码变了之后重复。
- **需要时手动 workflow**：确实需要干净环境检查时可加 workflow_dispatch job；它不是合并前置条件。
