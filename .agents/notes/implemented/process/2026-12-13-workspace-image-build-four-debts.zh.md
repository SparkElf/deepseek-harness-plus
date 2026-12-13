---
kind: process
status: implemented
date: 2026-12-13
---

# 工作区镜像 build：四个卡死/漂移根因及其修复

[English](2026-12-13-workspace-image-build-four-debts.md) | 中文

Plus 工作区镜像 build（base 0.3.0-alpha.1，alpha.271）反复卡死并发出陈旧插件 pin。定位并一并修复四个独立根因；每条都是后续 build 不得回退的机制事实。

## 1. DataOps plugin pin 从未传进 Plus build context

`build-workspace-final.sh` 从 Plus checkout 的 `images/workspace/context/profile-defaults/plugin-pins.json` 构建 Plus 层（Dockerfile.plus-cli-src COPY 它，`pin-plus-plugins.mjs` 据此重写 tarball 元数据）。`build-dataops-workspace.sh` 只把 `dataops-required-plugins.json` 与 entrypoint 拷进 DataOps 叠加 stage，从未把 DataOps 的 `plugin-pins.json` 传进 Plus build context。于是 Plus context 保留陈旧 pin（dataops-managed 0.4.8 / credential-manager 0.1.5 / proactive-agent 0.1.11），而 DataOps 仓携带 reviewed edition pin（0.4.11 / 0.1.6 / 0.1.13 / knowledge-base 0.6.80 / data-insight 0.1.7）。安装解析到陈旧 pin，被新基线拒绝。修复：`build-dataops-workspace.sh` 在调 `build-workspace-final.sh` 前把 DataOps `plugin-pins.json` 拷进 Plus context `profile-defaults/`，使 DataOps pin 成为单一来源。手动 cp 是被接受的临时止血；此脚本改动使其退役。

## 2. alias-strip 用 alias 版本而非官方基线

`build-personal-release.sh` 把重发布 `npm:@sparkelf/...@<version>` alias 剥离为 `s.slice(s.lastIndexOf('@') + 1)`——alias 自身的 `-sparkelf.N` 代际版本——用于初始官方安装。重发布 alias 的代际版本不同于其 cut against 的官方基线，故初始安装解析到官方包不携带的版本。宿主修从 mirror 的 `packages/bundle/web-app/package.json` 读官方基线版本，把 alias 剥离到该官方基线（overrides 仍按 alias 自身代际重定向到重发布 alias）。本仓同步该宿主修；宿主单侧漂移退役。

## 3. 国内镜像源从本 VM 远慢于 npmjs

build 默认 `source_registry` 为 npmmirror、`plus_registry` 为 Tencent 镜像。从 build 网络（`--network host`）实测，npmmirror tarball 下载 1–46 KiB/s（pnpm WARN below 50 KiB/s），npmjs ~560 KiB/s——10–50 倍差距使 ~2020 包安装看似卡死。npmjs/nodejs.org/github 全可达（HTTP 200），故是吞吐而非死锁。修复：两源默认 npmjs；调用方仍可经 `DSH_SOURCE_REGISTRY` / `DSH_PLUS_INSTALL_REGISTRY` 覆盖。

## 4. pnpm store cache-mount sharing=shared 让被杀 build 持 store 锁

Dockerfile.plus-cli-src 以 `sharing=shared` 挂 pnpm store（`dsh-pnpm-store`）与元数据（`dsh-pnpm-meta`）cache。pnpm 内容寻址 store 非并发安全。被杀 build 遗留持 store 锁；其后每次源/profile 安装都等锁无进展。`docker buildx du --verbose` 显示该 mount `Shared:false` 而安装无进展——此卡死的判据。修复：pnpm store 与 meta mount `sharing=locked` 串行化（源安装释放 store 后 profile 安装才获取），与 heavy 单槽语义一致。npm cache mount 保持 `sharing=shared`（npm cache 并发安全）。`build-workspace-image.spec.mjs` 机械钉 store/meta 为 `locked`，拒回退 `shared`。重试前 prune `exec.cachemount` 清遗留锁。

## 5. 验收靶用完即停；「marathon typecheck」实为 memory-gate 饿死

验收后仍留听的 disposable 验收靶（verify-271-personal:3084、verify-271-team:3085、verify-269-gate:3086）把 MemAvailable 压到 serial-heavy `--heavy` 的 `available>=7G` gate 之下。`typecheck-changed`（及 pre-push hook）spawn 的全量 typecheck 遂以 CPU 0 worker 空等该 gate：5.25h「marathon」与后续 solo 均为饿死，非 swap thrash。纪律：验收靶用完即停；任何 `--heavy` 任务前先核 MemAvailable>=7G，不足先清 disposable 靶/页缓存。核 pid 归属（DSH_HOME=verify-*、端口 3084/3085/3086，非生产 3080/3101/3000）后 kill 三靶，MemAvailable 6.49G→7.07G，solo typecheck 191s 绿。镜像 post-build 冻链（VM pnpm metadata 限/丢；frozen-offline 乃至预物化 node_modules 在场仍于 dsh-plus apply 内在线重解析；export buildkit→docker-store 写冻）记于批 REPORT；A2 COPY-only（image 零 pnpm/零 apply）已 wired 但本批不启用，待 node:24-trixie base 重建（host Node24 ABI127 vs base Node26 ABI137 会拒 host 建 native addon）。