# Agent Note：personal frozen release 建在 profile 相位前先打源码补丁（两相位 apply）

Status: implemented

[English](2026-12-15-personal-frozen-two-phase-apply.md) | 中文

## Problem

随带的每 edition lockfile 记录 profile `.pnpmfile.cjs` 的 `pnpmfileChecksum`，其 `OMITTED_OFFICIAL` 集合枚举官方 workspace 名单。锁文件生成器在发行版 dsh-source 补丁打完后枚举名单（486 包），而单相位的 personal `dsh-plus apply` 用未打补丁的官方 checkout（477 包）写 pnpmfile，并在打源码补丁之前安装 profile。frozen install 遂以 `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`（`pnpmfileChecksum`）拒收随带 lockfile。team 镜像已经以两相位跑 apply（`--source-only` 再 `--skip-build`），其 profile 相位见到打完补丁的名单；personal 宿主构建器与 registry-frozen-apply 预发布门跑单次无旗标 apply 而做不到。

## Decision

**personal 宿主构建器与 frozen-apply 门改为两相位 apply，镜像 team 流程。** `build-personal-release.sh` 跑 `dsh-plus apply --source-only`（源码补丁、`build:official`、构建 marker）再 `dsh-plus apply --skip-build`（profile 组合、从打完补丁名单写 pnpmfile、frozen install、官方链接）。`registry-frozen-apply.mjs` 把 phase 5 的 apply 拆成同样两次调用。carrier 字节不变，已打的发行 tarball 仍然有效。

## Alternatives considered

**改 apply 在单相位路径内打补丁后枚举名单。** 本次不取：改所有消费者的 apply 主流程并需再 bump 一次 carrier；两相位形式已存在并经 team 镜像验证。

**用未打补丁的名单生成 lockfile checksum。** 拒绝：team 流在打完补丁后安装，那会在那里重新引入不匹配。

## Consequences

- personal frozen 建与 frozen-apply 门比对同一份打完补丁名单的 pnpmfile 字节＝随带 lockfile 记录值；frozen install 接受随带 lockfile。
- 无 carrier 改动：以该脚本修从 master 打的 0.2.9-alpha.286 tarball 即发布产物。
- 单相位 `dsh-plus apply` 仍写未打补丁名单的 pnpmfile；在打源码补丁前安装 profile 的消费者须拆相位。

## Testing

`scripts/deploy/build-release-scripts.spec.ts` 钉 `build-personal-release.sh` 先 `--source-only` 后 `--skip-build` 且不再留无旗标单相位 apply。`scripts/deploy/registry-frozen-apply.spec.mjs` 钉 gate 同序。端到端证即 registry-frozen-apply 门在 286 tarball 上绿。