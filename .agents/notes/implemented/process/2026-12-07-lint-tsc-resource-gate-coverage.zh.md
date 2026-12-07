# Agent Note：lint 与编译器资源闸覆盖

Status: implemented

[English](2026-12-07-lint-tsc-resource-gate-coverage.md) | 中文

CI 中默认运行全仓 type-aware lint 的条款已被 [CI 默认禁用全仓 type-aware lint](2026-12-07-disable-ci-repo-type-aware-lint.zh.md) 取代。

## Problem

2026-12-07，一次使用 `tsrs-lint` type-aware 后端的 oxlint（801% CPU）与一次未经闸门的 `typescript6` 聚合 typecheck（8 GiB V8 堆）在其他代理任务旁边绕开 [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) 运行；load 冲到 217，WSL 宿主机冻结六小时。`LOCAL_TEST_PARALLELISM_CAP` 只约束 Vitest fork：[run-oxlint.ts](../../../../scripts/run-oxlint.ts)、`tsc-compat` 与 build/typecheck 入口都直接启动 linter 和编译器，且 `typescript6` 的命令行堆参数覆盖了闸门的 `NODE_OPTIONS` 上限——即使包了闸，编译仍按 8 GiB 跑。[多代理治理 note](2026-12-07-multi-agent-build-test-governance.zh.md) 已把闸门入仓版本化，但保留了显式选择 `typescript6` 的口子；事故表明入口自身必须强制执行策略。[宿主机 lint 护栏 note](2026-12-07-vitest-oxlint-native-mirror-optimizations.zh.md) 随后加入了 `DSH_ALLOW_LOCAL_LINT=1` 逃逸；用户的全禁命令将其移除。

## Decision

**lint 只在 CI 跑。**[run-oxlint.ts](../../../../scripts/run-oxlint.ts) 对一切非 CI 调用打印策略并 exit 2，无任何逃逸；lefthook 的 staged-lint 钩子移除；[serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) 拒绝本地 lint 命令、`tsrs-lint`、以及把 `OXLINT_TSGOLINT_PATH` 切到 `tsrs-lint` 的行为。设置 `DSH_OXLINT_THREADS` 时同时约束 Go 后端（`GOMAXPROCS`）与 Rust 后端（`RAYON_NUM_THREADS`、`TOKIO_WORKER_THREADS`）。

**编译器选择硬锁 `tsrs`。**[resolveCompilerSelection](../../../../scripts/typescript-compiler.ts) 忽略 `DSH_TYPESCRIPT_COMPILER` 与实验开关；tsrs 输出逐字节一致。验证工具改为点名实现而非选择：`verify-compiler-parity`、Wine 门禁、`verify-node-next-types`（TypeScript 7 系在 `preserveSymlinks` 下需 47–63 GB，TypeScript 6 不到 1 GB）、以及显式点名 `crossCheck` 列的 `build.ts --cross-check`。宿主闸门默认拒绝本地 `typescript6`/`typescript7` 回退与 `typecheck:cross-check`，除非 `DSH_ALLOW_LOCAL_TS6=1`/`DSH_ALLOW_LOCAL_TS7=1`。

**批量编译经资源闸启动。**[compilerInvocation](../../../../scripts/typescript-compiler.ts) 把每个批量编译启动（tsc-compat、build 聚合、face 引用构建、focused pre-push、doc-typecheck、parity、node-next、SSH-helper 闭包）包进 [resource-gate.ts](../../../../scripts/resource-gate.ts)：`DSH_SERIAL_HEAVY` 显式指名闸门，否则 Linux 非 CI 环境使用受管副本 `scripts/deploy/serial-heavy.sh`；`DSH_DISABLE_RESOURCE_GATE=1` 供测试退出。[compilerGateTier](../../../../scripts/typescript-compiler.ts) 将单工程分入 light、多工程 medium、根聚合程序 heavy；watch 模式直接启动、不占槽位。显式 `NODE_OPTIONS` 堆上限替代实现自带的堆参数，闸内 `typescript6` 编译按档位上限而非 8 GiB 运行。受管闸门新增 `tsc`/`tsc-compat`/`tsrs` 分类、CPU 配额、`RAYON_NUM_THREADS`/`TOKIO_WORKER_THREADS` 默认值，以及 source guard，使[其单测](../../../../scripts/deploy/serial-heavy.spec.ts)能直接调用分类器与守卫。

## Alternatives considered

- **保留 `DSH_ALLOW_LOCAL_LINT=1` 本地全量 lint 逃逸。**用户否决：本地 lint 全禁，门禁归 CI。
- **把 `verify-node-next-types` 与 Wine 门禁换成 tsrs。**未经实测不采纳：node-next 门禁的存在正是因为 TypeScript 7 系在 `preserveSymlinks` 下耗尽内存，Wine 门禁按路径运行 Windows 版 TypeScript 6 启动器；两者都是点名验证工具，不是回退路径。
- **在入口对每个构建子进程（Typert、tsdown、native）上闸。**超出范围：操作者包装与 CI 覆盖整条命令；编译器缝已覆盖实测的冻结向量，且不为交互式 watcher 占槽。

## Consequences

本地 push 只在闸门槽位内用 `tsrs` 检查变更工程；全量 type-aware lint 只在 CI 运行。仓库入口不再在闸内启动 8 GiB 的 `typescript6` 堆，部署记录（`scripts/deploy/`）与宿主执行副本经 `install-deploy-tools.sh` 保持同步。多代理治理 note 中「显式选择」条款由本 note 记录的硬锁取代。