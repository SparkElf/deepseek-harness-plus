# Agent Note: Cordis-config profile 声明面与 vendor 契约对齐

Status: implemented

[English](2026-12-10-cordis-config-vendor-gates-aligned.md) | 中文

## Problem

[三红收口](2026-12-10-ci-baseline-three-reds-aligned.zh.md)之后 master 上仍有两处 CI 检查为红，彼处登记为剩余基线债。`verify-cordis-config` 报十一错：`packages/bundle/plus/cordis.patch.yml` 七行命名的包不在该 bundle 的 `dependencies`/`optionalDependencies`，`github-review` CLI 示例命名的两个 webhook 包不在 app 解析面，一个 E2B 组合 fixture 导入 `@deepseek-ai/dsh-brand` 却未声明，`@sparkelf/dsh-bot-agent` 缺 `tsconfig.base.json` paths 映射。`rescope-vendor:check` 报 `root-agents-vendored-name-contract` exact edit 既非 pending 也非干净 applied：根 `AGENTS.md` 的 vendored-name 句漂移到第三形态、声称 vendored 包为 `private: true`，而 `vendor/cordis` 以 `publishConfig.access: public` 发布且无 private 标志。

## Decision

Plus 分发通过 `dshPlus.profile.dependencies`（apply 拥有的 profile 安装表）拥有其 patch 行包，而非通过 bundle 的 npm `dependencies`。`verify-plus-governance` 把每条 profile 条目钉到精确版本，并禁止一个包同时拥有 bundle 与 profile 两个面，故这七行已声明在一个受治理的面上。`verify-cordis-config` 现把该表认作清单带 `dshPlus.profile.dependencies` 的 bundle 的第二声明面：`bundlePluginDependencyErrors` 把 profile 包名并入可接受集，并在诊断中点名该面。这是继[三红收口](2026-12-10-ci-baseline-three-reds-aligned.zh.md)在 `verify-plus-governance` 接纳 `workspace:*`、为实验隔离例外扩充 `OPTIONAL_CAPABILITY_PACKAGES` 之后的第三处 gate 语义协调；守卫仍拒绝两个面都未声明的行，spec 断言 profile 声明行被接受与未声明行被拒两种形态。

根 `AGENTS.md` 的 vendored-name 句对齐到 `root-agents-vendored-name-contract` exact edit 记录的 post-state，恢复漂移所反转的 vendor 已发布事实。`github-review` 示例从 `apps/cli/config/examples/` 退役：[实验包组合升级指南](../../../../docs/upgrade-guide/v0.2.1-alpha.1/experimental-package-composition/guide.zh.md)指引读者用 adapter 随附示例，`packages/experimental/webhook-github/examples/github-review/` 已携带更新的 overlay 与规则模块，且 `packageFileExtras` 发布该 adapter 示例。用户指南指向 adapter 路径并说明 CLI 不含 webhook 两包。E2B fixture 以 `workspace:*` devDependency 声明 `@deepseek-ai/dsh-brand`，`tsconfig.base.json` 把 `@sparkelf/dsh-bot-agent` 及其 `/client` 子路径映射到源码，vendoring cookbook 的依赖树示例统一命名 rescoped 包。

## Alternatives considered

**在 Plus bundle 的 `dependencies` 声明这七行。** 拒绝：`verify-plus-governance` 拒绝有两个依赖 owner 的包，且两个 experimental 目录包（`dsh-tool-session-query`、`dsh-client-ui-office-frame-forwarding`）还会触发实验隔离检查，其 Plus 豁免清单被 spec 钉到 capability interview 的挂载集。

**把这七行从 `dshPlus.profile.dependencies` 挪进 bundle `dependencies`。** 拒绝：改变 profile 安装归属与发布链，且两个实验包仍触发隔离。

**跑 `rescope-vendor --apply` 清掉 exact-edit 修好后暴露的残留。** 拒绝：codemod 的通用 pass 会改写产品数据与合法上游引用——agent-preset id `'cordis'`、对比公共 `schemastery` 包的注释、历史设计文档——并把 better-sidebar fork 的注册表范围 devDependencies 改名成范围不再匹配 workspace 版本的 scoped 名。十一个 better-sidebar 残留文件归 fork 运行时对齐工作，它拥有 preset-id/包名判别与 `workspace:~` devDependency 对齐；本改动只清 cookbook 示例与根契约。

## Consequences

`verify-cordis-config` 在干净树上通过、不依赖已构建 `lib/`。Plus bundle 的两个声明面在治理下保持互斥，cordis-config 守卫现读取两者。`rescope-vendor:check` 清除根契约 exact edit 与 cookbook 残留；better-sidebar fork 残留随 fork 运行时对齐改动清除，两者都合入后该检查全绿。CLI 不再随附一个其安装不含对应包的 webhook 示例。

## Verification

`verify-cordis-config` 报 496 配置文件通过；`verify-cordis-config.spec.ts` 18/18 含 profile 面正/负例；`verify-plus-governance`、`verify-doc-budgets` 与 `github-review`、cookbook 翻译对通过；`check-workspace-constraints` 除本地未跟踪构建残留目录外无新增错。`rescope-vendor:check` 残留收敛到 fork 运行时对齐改动拥有的十一个 better-sidebar 文件。

## Related

- [CI 基线三红收口](2026-12-10-ci-baseline-three-reds-aligned.zh.md) — 披露这两红并拥有前两处 gate 协调的伴生改动。
- [Monorepo 基线债对齐](2026-12-10-monorepo-baseline-debts-aligned.zh.md) — fork 残留所遵循的 downstream 对齐权威。