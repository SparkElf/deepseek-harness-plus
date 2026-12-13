# Agent Note：dsh-plus-build 在仓库权威脚本内自串行 heavy 资源闸

Status: implemented

[English](2026-12-11-dsh-plus-build-self-gates-heavy.md) | 中文

## Problem

2026-12-08 两个 worktree 并发跑 oxlint/tsrs 与 8GB 堆的 `tsc -b`，负载冲到 217-340，WSL 换页，运行中的 3080 服务超时。当时的修法是在 host 副本 `/root/.dsh/dsh-plus-build` 顶部加 re-exec 块，把 release 构建纳入 `serial-heavy.sh --heavy`，但这段接线从未提交。仓库脚本——`install-deploy-tools.sh` 安装的权威记录——没有它：装 repo 版会静默丢掉闸，直接调用 `dsh-plus-build` 也绕过资源闸。两份副本随后双向漂移：host 多了 heavy 闸，repo 多了 host 没有的 release 链接完整性闸（#593）。

## Decision

`scripts/deploy/dsh-plus-build` 在做任何工作之前以 `serial-heavy.sh --heavy` 重新执行自身，除非 `DSH_HEAVY_GATED=1`（防递归）或 `CI=true`。闸按脚本自身目录解析（`readlink -f "$0"` 得 `SCRIPT_DIR`），checkout、链接安装、复制安装三种形态都能找到自己的 `serial-heavy.sh`；host 硬编码的 `/root/.dsh` 路径不进仓库。release 链接完整性闸保留，并复用同一个 `SCRIPT_DIR`。host 接线里记录实测代价的注释原样保留。

## Alternatives considered

**闸只留 host。** 拒绝：下次 `install-deploy-tools.sh` 安装就会把它覆盖掉，重新制造该工具本要防止的记录/执行器漂移。

**只在调用方（`build-personal-release.sh`、`dsh-plus-mirror`）设闸。** 拒绝：运维与脚本会直接调用 `dsh-plus-build`，调用方设闸管不到这个入口。自闸用一个块覆盖所有入口。

**照 host 副本硬编码 `/root/.dsh/serial-heavy.sh`。** 拒绝：仓库脚本也要能从 checkout 运行，那里闸在 `scripts/deploy/serial-heavy.sh`。按脚本相对路径解析同时服务两种布局。

## Consequences

- 每次 release 构建无论从哪个入口进来都持有 heavy 独占槽（内核 `flock`、内存先于锁准入，见[swap-aware 阈值](2026-12-14-serial-heavy-swap-aware-threshold.zh.md)、cgroup 上限）；嵌套的 `serial-heavy.sh` 调用经 `DSH_SERIAL_HEAVY_ACTIVE_TIER` 跳过锁，`DSH_HEAVY_GATED` 防 re-exec 递归。
- CI 运行不设闸（`CI=true` 豁免），与 `serial-heavy.sh` 自身的 CI 策略一致。
- 合并并经 `install-deploy-tools.sh` 安装后，host 副本与仓库脚本一致：heavy 闸加链接完整性闸。

## Verification

`bash -n` 通过。探针 mirror 实测：普通调用出现 `[serial-heavy] tier=heavy` banner；`DSH_HEAVY_GATED=1` 或 `CI=true` 时不 re-exec。与 registry-env 修（#833）叠加后在一次性 `plus-registry-verify` mirror 上跑通安装、链接完整性、官方品牌构建与 workspace 链接检查全绿；记录在 `/root/.dsh/evidence/backlog-registry-env/`（宿主机本地，不公开）。
