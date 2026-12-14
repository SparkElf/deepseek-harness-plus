# Agent Note: CI docs-only 跳过过滤器

Status: implemented

[English](2026-12-14-ci-docs-only-skip-filters.md) | 中文

## 问题

[单 job Checks 精简](2026-12-14-trim-slow-github-ci.zh.md)（#953）之后，每个非 bump pull request 仍跑 `verify-package-dependencies`（全量 manifest 策略扫）与 `typecheck-changed.ts`。doc/spec/Note-only 改动不触及 manifest，依赖扫重复验证未改策略；且 `typecheck-changed` 把 `scripts/*.spec.ts` 改动归为 infrastructure，对 spec-only PR 强制全仓 typecheck。[bump-only 过滤器](2026-12-12-ci-bump-only-skip-filters.zh.md) 对 manifest/lock/Note bump 整跳 Checks，但不覆盖 doc/spec 改动。

## 决策

`pr-scope` 分类器发布第三个输出 `docs-only`，取机械白名单：`docs/**`、`website/**`、`.agents/notes/**`、根 `*.md`、`*.spec.*`／`*.test.*` 文件（ts/tsx/mts/cts/js/jsx/mjs/cjs）。`vendor/**` 与 `downstream/**` 的 spec 文件排除（分别走 vendor sync 程序与 plus-line 发布）。无 label 断言 docs-only；`base-upgrade` 恒优先；空 diff 非 docs-only。

Checks job 保留其 bump-only 作业级跳过与 governance 步骤。两个步骤新增 docs-only 步骤级跳过：

- Verify dependency policy（`verify-package-dependencies`）：docs-only 集不触及 manifest，其所验策略未改。
- Typecheck changed projects（`typecheck-changed.ts`）：docs-only 集无需编译器；这也闭上 spec-only 强制全仓 typecheck 的缺口，因为步骤在 typecheck-changed 把 `scripts/*.spec.ts` 归为 infrastructure 之前就跳过。

每个步骤条件为 `needs.pr-scope.outputs.docs-only != 'true'`，fail-open：分类器失败或被跳过时输出为空，两步骤照跑。Plus governance 在每个非 bump PR 保留（它是 Plus 组合真实性门且廉价）。

## 曾考虑的替代

**docs-only 整跳 Checks job。** 拒绝：governance 是 Plus 组合门须保留；仅两个 manifest/编译器步骤与 doc 无关。

**改 typecheck-changed 把 spec 归为 documentation。** 本批拒绝：那会连 pre-push 的 spec typecheck 也 dropping，是更宽的取舍；步骤级 CI 跳过更窄，pre-push 行为不变。

**docs-only label 捷径。** 拒绝：label 无法证明 diff 不含源码（与 `pack-skippable` 同理）。

## 后果

doc/spec/Note-only PR 只跑 governance＋install；依赖扫与编译器跳过。spec-only PR 不再强制全仓 typecheck。源码改动或混合 PR 每步骤与此前完全一致。[scripts/ci-pr-scope.spec.ts](../../../../scripts/ci-pr-scope.spec.ts) 钉住白名单正负例、label 优先级、步骤级跳过条件与 fail-open；引入本机制的 PR（混合 diff）自身即 hosted 负对照。bump-only note 仍是 bump 类的权威；#953 trim note 拥有单 job Checks 形态。