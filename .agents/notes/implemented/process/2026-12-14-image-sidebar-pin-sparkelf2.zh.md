# Agent Note: 工作区镜像 better-sidebar pin 抬升 0.33.0-sparkelf.2

Status: implemented

[English](2026-12-14-image-sidebar-pin-sparkelf2.md) | 中文

## 问题

plus edition 把 `dsh-better-sidebar` 抬到 `0.33.0-sparkelf.2`（web 沙箱预览改同源取文档、内联资源、opaque blob，移除 `allow-same-origin` 削弱）。工作区镜像 pin 面——两仓 `profile-defaults/plugin-pins.json`、`Dockerfile.plus-cli-src`/`Dockerfile.runtime-cli` 的 vendored 字节镜像 ARG、`inputs.lock.json` vendor 行、`build-workspace-final.sh` vendored 清单——仍停 `0.33.0-sparkelf.1`。用新 edition 建镜像而镜像 pin 旧，pin-plus-plugins 会把 edition 的 sidebar pin 重写回削弱隔离版。

## 决定

消费新 edition 的镜像批，当 edition 变更是安全修时，同批抬镜像 pin：两仓 `plugin-pins.json` 同落单行 `npm:@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.2`（该文件是 `check-parity.sh` mirrored 文件，抬升须两仓同批），vendored 字节镜像同步移向同版本 registry tarball（`npm pack`，sha256 `a5250f27b23aa423bd905214c5cd8ee4aa46117667163356336185b8638f7a6c`，5847404 字节），覆盖 ARG、锁行与构建清单。镜像 pin 不得滞后 edition 的安全修；让镜像停在削弱隔离面是漂移债，不是发布节奏。vendored tarball 仍是离线检查字节镜像——install pin 是 `plugin-pins.json` 里的 registry 版本。

## 后果

工作区镜像随携带该修的 edition 一并交付沙箱隔离收敛修。跨仓单行同步保 `check-parity` 绿；单边抬升会使 parity 门漂移直到另一仓补齐（managed 0.4.12 / data-insight 0.1.8 窗口的教训录在 vendor-assets note）。

## 备选与否决

**镜像 pin 停 sparkelf.1 留待后续镜像批。** 否决：edition 已带隔离收敛修而镜像仍交付削弱 `allow-same-origin` 沙箱；滞后安全修是漂移债，不是发布节奏。

**只抬 plus plugin-pins。** 否决：`plugin-pins.json` 是 `check-parity` mirrored 文件，单边抬升使 parity 门漂移直到 dataops 副本补齐。

## 相关

- Agent Note [万相 vendor 资产独立托管包](../architecture/2026-12-14-vendor-assets-standalone-line.zh.md)——mirrored pin 跨仓同步纪律。
- [better-sidebar web 沙箱预览修](https://github.com/SparkElf/deepseek-harness-plus/pull/981)——本 pin 消费的 edition 侧隔离收敛。
