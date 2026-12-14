# Agent Note: CI 重建为保留契约套件

Status: implemented

[English](2026-12-11-ci-rebuild-keep17-contracts.md) | 中文

## 问题

pull request CI 已膨胀到跨 enterprise、self-hosted standby 与 larger-runner 池的九个 job，带 `DSH_CI_FAILOVER` 开关、fail-fast 聚合，以及一长串散文/风格门。多个池离线（一个 master run 排队十八小时；larger-runner 池积压 121 个死 run），被清空的基线把风格门变成全树误判，还有一个门引用了根本不存在的测试文件。用户的裁量明确：「没有必要的ci就删除了，留他干嘛保持干净不是什么ci都需要的不是什么ci都需要修复的」——删除不必要的 CI，保持干净，不是什么 CI 都需要、不是什么 CI 都需要修复。

## 决策

保留保护运行态、发布与数据契约真实性的门；删除纯散文/风格门、基线被清空致全树误判的风格门、坏门，以及死池 workflow。保留清单为十七个契约门（KEEP17），重新登记为 `scripts/run-gates.ts` 的 `ci-contracts` 模式与 `check:ci:contracts` 脚本：product-use、locale-metadata、client-packages、optional-dependency-imports、plugin-record-callers、cordis-root、plugin-entry-exports、type-equiv、cordis-inspect-catalog、workflow-guest、plugin-packages、persistence-formats、persistence-changes、persistence-catalog、package-paths、repository-references，以及文档站检查。门→保护对象→权威映射见 CI-CONTRACTS 工作表。

重建后的 `.github/workflows/ci.yml` 跑在 hosted `ubuntu-latest`，无 `DSH_CI_FAILOVER` 表达式、无 self-hosted 池。`DSH_GATE_FAIL_FAST` 故意不设，使每个门都跑到底，一个红契约绝不掩盖其他门。declarations 契约（pull request 前后的类型声明对照）保留在 hosted runner，带 `fail-fast: false` 的 before/after 矩阵：每侧用仓库自带的免打包契约编译（`compile-referenced-projects.ts host-contracts` 再 `client`）emit 包声明并把 `.d.ts` 树 staged copy 到干净目录再上传（`find` 剪掉 `node_modules`，避免 pnpm symlink 链——upload glob 穿透它曾报 `ELOOP`），verdict job 跑 [scripts/compare-declarations.ts](../../../../scripts/compare-declarations.ts)，head 丢弃 base 拥有的公开 export 即 fail。原外部 `deepseek-harness/deepseek-harness-check` action 指向缺失仓库，故该 job 自包含于仓内、无外部 action。完整的 workflow 删除与 failover runbook 的 supersession 落在配套的 CI-delete 改动中，后者移除死 workflow 并保留文档站 deploy（发布面，非 CI 门禁）。

三个保留门需要的是 scope 修正而非代码回退，因为每个门都在标记其自身保护契约并不禁止的形态：

- `plugin-record-callers` 许可下游 fork 插件（`downstream/packages/forks/`）作为 ignorable plugin-record 写入方。fork 的插件自有信息状态使用 ignorable 记录，而非 `SessionEventMap` 成员：成员是 required-on-read 且进 released-schema inventory，不含该 fork 的 build 会拒绝整个 Session。[retain-ignorable-external-session-events 决策](../architecture/2026-08-30-retain-ignorable-external-session-events.zh.md) 拥有这一点；先前的迁移方向被该 Note 的证据 supersede，不予采纳。
- `package-paths` 豁免 archived、proposed、rejected note 与两个具名历史主题 implemented note（experimental agent-teams 包及其退役）。那些记录按当时布局命名包，而非漂移的现行现实引用。现行现实的 implemented note 与 subsystem 页承载现行路径。
- `repository-references` 按精确路径或 pattern 豁免功能性 build pin、补丁基线与验收证据（`images/workspace/inputs.lock.json`、`docker-bake.hcl`、build 脚本与 Dockerfile、`acceptance/*.json`、`downstream/upstream.lock.json`、`CLEAN-FORK.md`、`packages/bundle/plus/patches/*.json`）。构建会 fetch 并校验那些 pinned revision；它们不是散文 commit 引用。其余处的散文 commit 引用与 org URL 仍受保护。

## 曾考虑的替代

**修复每个红门。** 否决，因为风格门被清空的基线产生全树误判，死池永不运行；修复它们是把精力花在不保护任何现行契约的检查上。

**保留 failover 池。** 否决，因为 standby 与 larger-runner 池离线且无限排队；hosted runner 可用，契约套件适配它们。

**把 fork plugin record 迁移为 `SessionEventMap` 事件。** 否决，因为该事件将 required-on-read，不含该 fork 的 build 会拒绝 Session；ignorable 记录是外部插件自有信息状态的设计机制。

**hosted 套件用 fail-fast。** 否决，因为一个红契约将掩盖其余门；重建要在一次 run 里看到每个契约。

## 后果

契约套件是 pull request CI 面；被删的散文/风格门与死 workflow 不再运行。贡献者看到 `check:ci:contracts` 作为 hosted job 的本地等价，fail-fast 关。本地运行经 [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh)：聚合自动升 heavy 档，且调用方未设置时 `DSH_GATE_CONCURRENCY` 默认为 1——当前 master 实测默认 3-worker TS-program 扇出 ~8.7G，超 heavy 6G `memory.high`（[聚合升档与自有子进程清理](2026-12-12-serial-heavy-aggregate-promotion-owned-teardown.zh.md)）。三处 scope 修正记录在各门的 docstring 与 spec 中，功能性 pin 豁免在为散文保留品牌与溯源卫生的同时保持 build pin 完整。配套 CI-delete 改动归档被 supersede 的 failover 与死池 Note。

被取代的运行在各 `${{ github.workflow }}-${{ github.ref }}` 组内取消：重建后的 `ci.yml` 与无凭据的 dsh 打包验证（`release.yml`）设 `cancel-in-progress: true`，vendor 打包验证（`release-vendor.yml`）保持 `cancel-in-progress: false`。可复用的 [Python runtime 构建器](../../../../.github/workflows/build-exe-for-python-sdk.yml) 保持其调用方隔离的 `build-single-exe-${{ github.workflow }}-${{ github.ref }}` 组，普通 CI 运行因此无法取消同一 ref 上发布所属的构建。不同 ref 与不同 workflow 互不取消，事件类型不参与分组。[已归档的 cancel-superseded-ci 决策](../../archived/process/2026-09-09-cancel-superseded-ci.md) 记录其理由与它推翻的取消豁免。

已退役的串行跨平台参考保留了一个 darwin 单元测试判据：Sandbox 工作流的 `unit-darwin` 作业在 `macos-latest` 上以自己的预算运行完整单元测试套件，使仅在 darwin 上生效的单元测试预期保有平台证明，同时不让 Seatbelt 内核作业受制于单元测试套件的时长。该作业授予覆盖率与串行通道的 `DSH_COVERAGE_TEST_TIMEOUT_MS=90000`，并通过 `ci-unit` 聚合运行单元测试清单，因此继承 Vitest 默认值的用例在共享 macOS 运行器上保有这些通道的预算。该环境变量仍然存活：[coverage-partitions.ts](../../../../scripts/coverage-partitions.ts) 拥有 `COVERAGE_TEST_TIMEOUT_ENV`，根 Vitest 配置将其分发到每个 inline project，[lane-test-budget.spec.ts](../../../../scripts/lane-test-budget.spec.ts) 钉住该规则。[已归档的串行跨平台参考](../../archived/process/2026-07-21-serial-cross-platform-ci-reference.md) 记录已退役的拓扑，[已归档的 blacksmith 故障切换支路](../../archived/process/2026-09-09-blacksmith-failover-leg.md) 记录已退役的 Windows 故障切换开关。
