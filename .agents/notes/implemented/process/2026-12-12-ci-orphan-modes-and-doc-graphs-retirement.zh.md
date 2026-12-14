# Agent Note: 退役孤儿 CI 门禁模式与 doc-graphs 文档族

Status: implemented

[English](2026-12-12-ci-orphan-modes-and-doc-graphs-retirement.md) | 中文

## 问题

[CI 重建为保留契约套件](2026-12-11-ci-rebuild-keep17-contracts.zh.md)之后，`scripts/run-gates.ts` 仍带着十八个 workflow 已不存在的 `ci-*` 模式：只有 `ci-contracts` 还有活消费者（`.github/workflows/ci.yml` 里的 `check:ci:contracts`），其余模式、它们的门禁构造函数和 `check:ci*` 包脚本只能从 `scripts/run-gates.spec.ts` 到达。同一次清理删除了 `scripts/gen-doc-graphs.ts`，留下六份没有生成器的生成文档——`docs/capability-seams.md`、`docs/graph-atlas.md`、`docs/event-producer-consumer.md`、`docs/agent-lifecycle.md`、`docs/tool-execution-pipeline.md`（各带中文对应稿与配对记录）以及 `apps/cli/composition.md`——它们的文件头仍指示读者运行已删除的脚本，内容却在持续偏离它曾经投影的源码。`release.yml` 仍通过 `DSH_CI_FAILOVER_LINUX` 选择已退役的 `vm-backup` 自托管池，该池已不存在；[已归档的故障切换手册](../../archived/process/2026-07-26-ci-failover-runbook.md)与[已归档的 blacksmith 故障切换支路](../../archived/process/2026-09-09-blacksmith-failover-leg.md)记录了这套已退役的切换设计。

## 决策

删除十八个孤儿模式（`ci-primary`、`ci-linux-primary`、`ci-static`、`ci-lint-contracts-ready`、`ci-coverage`、`ci-coverage-shard`、`ci-unit`、`ci-bench`、`ci-bench-prebuilt`、`ci-snapshot`、`ci-artifacts`、`ci-consumers`、`ci-build`、`ci-consumers-prebuilt`、`ci-web-snapshot-prebuilt`、`ci-windows-blocking`、`ci-windows-complete`、`ci-windows-observational-ready`）、仅被它们调用的二十八个门禁函数，以及十八条 `check:ci*` 包脚本。`ciWorkerEnvironment` 随之删除：保留的 `ci-contracts` 清单不读取它注入的任何 worker 设置。`snapshotGate` 去掉 `skipWebAdapters` 选项，因为没有任何配置读取 `DSH_SNAPSHOT_SKIP_WEB_ADAPTERS`。保留面维持原有门禁图：十七个 `ci-contracts` 门禁，`node-compat`、`check-all`、`hygiene`、`doc-sync`、`doc-quick`、`i18n` 聚合，以及调度器、执行器与进程树 teardown。

删除六份无生成器文档及其中文对应稿与配对记录（十六个文件）。逐条重定向全部入链：capability-seam 引用指向 [architecture.md#capability-seams](../../../../docs/architecture.zh.md#capability-seams)，工具流水线与拦截引用指向 [subsystems/tools.md#execution-extensible-waterfalls-plus-monotonic-policy](../../../../docs/subsystems/tools.zh.md#execution-extensible-waterfalls-plus-monotonic-policy)，组合图相关句子删除，因为 `cordis.patch.yml` 仍是行集合的权威。中文重定向使用与英文 slug 一致的显式 `<a id>` 锚点，即仓库的跨语言锚点约定。website 清单删除三个已发布的族页面，配对 switcher 豁免清单删除五个已删英文源，vendor-rescope 跳过表删除已删生成器与事件目录行。

`release.yml` 两个作业都运行于 `ubuntu-24.04`；死 selector 注释与恒真的 `runner.environment == 'github-hosted'` 缓存条件随池一并删除。`plus-desktop-package.yml` 的 Windows 签名 runner 是另一个活池，保留。

## 曾考虑的替代

**复活 `gen-doc-graphs.ts` 为手动工具，并把六份文档标记为静态快照。** 否决：CI 重建后该生成器没有 owner 也没有新鲜度门禁，复活的手动工具只会在一次手动步骤之后重演同样的偏离。保留的生成目录（config、tool、persistence、module graph）已由活生成器与新鲜度门禁承载可枚举事实；关系性 prose 归属 architecture.md 与子系统页。

**为未来 workflow 保留孤儿模式。** 否决：没有消费者的模式是未经测试的表面——其门禁图相对它命名的包脚本持续腐化，日后恢复 workflow 时，面对干净 runner 比面对十八个陈旧聚合更便宜。

## 后果

`check:ci:contracts` 是唯一的 `check:ci*` 入口；本地聚合（`check-all`、`hygiene`、`doc-sync`、`doc-quick`、`i18n`、`node-compat`）保持完整门禁图，`run-gates.spec.ts` 钉住保留模式与调度器机器。doc-graphs 族的角色定义由 architecture.md 的 Capability seams 节与 tools 子系统执行节承载；zh 锚点让中文源以相同 fragment 到达两者。release 的依赖布局与 pack 作业始终运行于 hosted `ubuntu-24.04` 镜像。