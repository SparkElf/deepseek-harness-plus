# Agent Note：CI 默认禁用全仓 type-aware lint

Status: implemented

[English](2026-12-07-disable-ci-repo-type-aware-lint.md) | 中文

## Problem

[lint 与编译器资源闸覆盖](2026-12-07-lint-tsc-resource-gate-coverage.zh.md) 在本地无逃逸禁用 lint 的同时，仍保留了 GitHub CI 门禁（`check:ci`、`check:ci:linux-primary`、`check:ci:lint:contracts-ready` 与 `pnpm run lint`）中的全仓 type-aware Oxlint（`tsgolint`）。在当前代码库规模下，跨全仓执行 type-aware lint 经常在 PR 与发版流程中长时间卡死并消耗 CI runner 配额，且在严格 `tsrs` 类型检查、文档代码块类型检查与针对性测试之外收益有限。同时，[oxlint-contract.spec.ts](../../../../scripts/oxlint-contract.spec.ts) 中的隔离契约测试仍需在 `CI=true` 下使用临时 `.oxlintrc.contract-*.json` 与 `.oxlintrc.staged.json` 验证 [run-oxlint.ts](../../../../scripts/run-oxlint.ts)。

## Decision

**在保留本地非 CI 严格禁跑的前提下，默认在 CI 中禁用全仓 type-aware lint。**[run-oxlint.ts](../../../../scripts/run-oxlint.ts) 导出 `ALLOW_TYPE_AWARE_LINT_ENV`（`DSH_ALLOW_TYPE_AWARE_LINT`），继续拒绝一切非 CI 调用（不接受任何本地覆盖），同时在 `CI=true` 下默认以 exit 2 拒绝全仓 lint，除非显式设置 `DSH_ALLOW_TYPE_AWARE_LINT=1`，或显式 `--config` 指向 `.oxlintrc.staged.json` 或隔离的 `.oxlintrc.contract-*.json` 探针配置。

**默认从 CI 门禁编排中省略全仓 lint 步骤。**在 [run-gates.ts](../../../../scripts/run-gates.ts) 中，`ci-lint-contracts-ready` 先准备 `host-contracts` 且仅在 `DSH_ALLOW_TYPE_AWARE_LINT=1` 时运行 `lint`；`ciPrimaryGates()` 也仅在 `DSH_ALLOW_TYPE_AWARE_LINT=1` 时向执行与 `ciBuildGate` 依赖中加入 `lint` 门禁（默认 CI primary 依赖 `typecheck` 与 `doc-typecheck`）。[ci-master.yml](../../../../.github/workflows/ci-master.yml) 与 [ci.yml](../../../../.github/workflows/ci.yml) 中已过时的 `DSH_OXLINT_THREADS` 配置一并移除。

## Alternatives considered

- **彻底删除 `scripts/run-oxlint.ts` 与全部 Oxlint 配置。**未采纳：契约单测仍在不触发 type-aware 分析的条件下校验 Oxlint 配置不变量与基础语法规则，而保留显式 `CI=true DSH_ALLOW_TYPE_AWARE_LINT=1` 开关可在不改 workflow 的前提下按需执行。
- **允许在本地同样通过 `DSH_ALLOW_TYPE_AWARE_LINT=1` 放行。**未采纳：保持宿主机冻结事故后确立的本地全禁策略，本地没有任何覆盖逃逸。

## Consequences

默认 PR 与发版 CI 流水线跳过全仓 type-aware lint，同时保持 `tsrs` 类型检查、`doc-typecheck`、单测、构建与各验证门禁不变。无论本地还是 CI，直接运行 `pnpm run lint` 都会以 exit 2 退出，除非同时处于 `CI=true` 与 `DSH_ALLOW_TYPE_AWARE_LINT=1`；[scripts/AGENTS.md](../../../../scripts/AGENTS.md)、[serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) 与[开发文档](../../../../docs/development.zh.md)已同步此默认行为，且[lint 与编译器资源闸覆盖](2026-12-07-lint-tsc-resource-gate-coverage.zh.md)中「lint 只在 CI 常驻运行」的条款由此取代。
