# Agent Note: 多 Agent 构建、测试与验收治理

Status: implemented

[English](2026-12-07-multi-agent-build-test-governance.md) | 中文

## Problem

在 `19.5 GiB` 内存的宿主机上并发运行多个 worktree 子代理时，研发链路因三类瓶颈频繁出现长时阻塞或 OOM 卡死：

- 单一粗粒度互斥锁（`heavy.lock`）让轻量聚焦单测和单包构建排队等待 10 分钟级全仓构建或镜像任务；同时缺少 `systemd` 内存/Swap cgroup 与 V8 堆上限，失控进程触发换页抖动，进而拖慢甚至假死在线 `3080` 服务。
- 本地 Vitest 默认并发未感知资源档位（`--light` 与 `--medium`/`--heavy`），`scripts/` 与仓库根目录残留了误提交的 `.bak-*` 文件，且 [parallelism.spec.ts](../../../../scripts/parallelism.spec.ts) 与 [run-gates.spec.ts](../../../../scripts/run-gates.spec.ts) 仍断言早已下调之前的旧本地并发上限（[parallelism.ts](../../../../scripts/parallelism.ts) 当前为 `4` 与 `2`）。
- worktree 依赖初始化、任务后强制 UI 截图验收及截图回传长期依赖联网重装、复用脏靶机或整仓克隆，叠加长耗时等待放大了并发开销。

## Decision

**对齐仓库默认并发与分级单测预算。** [parallelism.ts](../../../../scripts/parallelism.ts) 新增 `localTestWorkerBudget`：优先校验并采用正整数环境变量 `DSH_LOCAL_TEST_WORKERS`，当运行在 `serial-heavy.sh --light`（`DSH_SERIAL_HEAVY_ACTIVE_TIER=light`）内时自动将本地 Vitest 默认 worker 收敛到 `1`，其余本地场景沿用 `LOCAL_TEST_PARALLELISM_CAP`（`2`），而 [vitest.config.ts](../../../../vitest.config.ts) 在 `CI=true` 下保持 CI runner 既有默认值不变。`package.json` 的 `test:focused` 与 `test:stage-package` 使用 `--maxWorkers=1` 以适配 2G/3G `--light` cgroup；同步更新 [parallelism.spec.ts](../../../../scripts/parallelism.spec.ts)、[run-gates.spec.ts](../../../../scripts/run-gates.spec.ts) 与 [开发文档](../../../../docs/development.zh.md)，并移除误提交的 `.bak-*` 备份文件。

**将宿主机三档护栏与隔离验收工具纳入 `scripts/deploy/` 版本控制。** [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) 通过内核 `flock`、`MemAvailable` 闸门、`NODE_OPTIONS` 堆上限与 `systemd-run --scope` 实施三档隔离（`--light`：3 槽 / 2.5G 水位 / 1536M 堆 / `2G:3G` 内存 + `MemorySwapMax=256M`；`--medium`：2 槽 / 4G 水位 / 3072M 堆 / `3500M:4500M` + `512M` Swap；`--heavy`：1 槽 / 7G 水位 / 4096M 堆 / `8G:10G` + `1G` Swap），并在非 CI 宿主机强制 `tsrs`，拒绝本地 lint 与 `typescript6`/`typescript7` 回退（见 [lint 与编译器资源闸覆盖](2026-12-07-lint-tsc-resource-gate-coverage.zh.md)）。[dsh-wt-setup](../../../../scripts/deploy/dsh-wt-setup) 通过 `--offline --ignore-scripts` 为每个 worktree 建立独立 `node_modules` 并按清单哈希复用预编 `native/system` 产物，避免跨目录软链导致解析串仓。[dsh-verify-3091](../../../../scripts/deploy/dsh-verify-3091) 通过 `/root/.dsh/locks/verify-3091.lock` 独占并重置 `:3091` 隔离运行态后干净启动当前 worktree 的靶机、导出已鉴权 `VERIFY_*` 变量并在退出时清理。[dsh-upload-screenshot](../../../../scripts/deploy/dsh-upload-screenshot) 使用临时 bare git 对象索引（`LEFTHOOK=0`）直接向工作分支推送截图，跳过整仓克隆并拒绝保护分支。四个脚本已加入 [install-deploy-tools.sh](../../../../scripts/deploy/install-deploy-tools.sh) 与[部署脚本说明](../../../../scripts/deploy/README.zh.md)，与[构建与推送守卫记录](../bug-fix/2026-12-07-build-chain-rebuild-prepush-deploy-pin-guards.zh.md)共同构成完整治理闭环。

## Alternatives considered

- **仅在 `$DSH_HOME` 保留未受控运维脚本。** 放弃：宿主机脚本与仓库脱离后容易漂移且无法通过 `install-deploy-tools.sh --check --mode copy` 审计一致性。
- **跨 worktree 软链 `node_modules` 并复制 `.tsbuildinfo`。** 放弃：`workspace:*` 与 Vite/Vitest 真实路径解析容易误读主仓代码，而 `.tsbuildinfo` 带路径与时间戳跨 worktree 极易失效退化全量编译；在 ext4 上采用隔离 `--offline --ignore-scripts` 配合全局 Store 硬链和预编译缓存更稳更快。
- **往常驻 `:3091` 服务增量覆盖构建产物以复用进程。** 放弃：并发分支混入旧 Chunk、Mock 或登录态会导致截图假红/假绿；在内核锁内对单 worktree 重置隔离目录并重启服务只需数秒即可保证环境干净。
- **在 `19.5 GiB` WSL 宿主机默认启用 `DSH_TYPESCRIPT_COMPILER=typescript7`。** 放弃：全仓 `typescript7` 实测峰值约 `13 GiB` RSS，与 `3080` 及同机服务并存缺乏安全余量，而 `tsrs` 峰值仅 `4.5–7 GiB` 且速度更快；核对边缘语义差异的点名验证工具仍显式启动 `typescript6`，但选择本身已硬锁 `tsrs`（见[闸覆盖 note](2026-12-07-lint-tsc-resource-gate-coverage.zh.md)）。

## Consequences

聚焦单测与静态校验可在 `--light` 三槽内并行完成且默认单 worker 退出无死锁（即使遭 `SIGKILL`/OOM 也由内核自动释放 `flock`）；重负载构建通过 `--heavy` 单槽加 `MemorySwapMax` 限流，避免 Swap 抖动拖死宿主机。`scripts/deploy/` 与 `/root/.dsh/` 通过 `install-deploy-tools.sh --check --mode copy` 保持一致，各 worktree 独立完成离线装包、干净 `:3091` UI 截图验收与轻量截图回传而不干扰在线 `:3080` 服务。
