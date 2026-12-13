# Agent Note: 工作区镜像默认 trixie 并容忍有意省略的 peer

Status: implemented

[English](2026-12-13-workspace-image-trixie-base-peer-omission.md) | 中文

## Problem

rc.1 工作区镜像把 OS base 从 trixie 回退到 bookworm，因 `build-workspace-final.sh` 的 `DEBIAN_SUITE` 默认 `bookworm`。knowledge-base 原生引擎（`@relate/relate-linux-x64` 的 `librelate_ffi.so`）需 `GLIBC_2.39`，bookworm 仅 2.36，故 `dlopen` 失败、knowledge-base bundle 保持 inactive——团队版致命回退。另一面，全量 peer 扫描报 `MISSING(3)`：cua driver 三包（`dsh-cua-macos`、`dsh-cua-windows`、`dsh-experimental-computer-use-cua-driver-native`）对 `@deepseek-ai/dsh-computer-use` 声明硬非 optional peer，而该 capability 是 team 镜像有意以 11 字节占位符省略的。boot 断言已证 computer-use 两包均未挂载，故缺 peer 运行态无害，但扫描无从得知该省略是有意的。

## Decision

`build-workspace-final.sh` 的 `DEBIAN_SUITE` 默认改 `trixie`（GLIBC 2.41），bookworm 仅作显式 override 留作legacy回退、base tag 分离。peer 扫描读有意省略 allowlist（`peer-omissions.mjs`）：每条记省略的 peer、允许声明它的精确包集、及缺席为何无害。扫描仅在 peer 与声明者同匹配一条时才跳过缺 peer；allowlist 外的缺 peer 仍红。allowlist 运行时从单一checked-in常量注入图内扫描源码，取代原硬编码 base64 脚本。不改上游 peer 声明，避免 republish 代际连锁。

## Alternatives considered

把上游 cua peer 标 `optional` 被拒：改上游 peer 语义并为部署特定省略触发 republish 代际连锁。不论声明者一律跳过省略 capability 的 peer 被拒（过宽）；allowlist 精确到 peer 及其已知声明者，意外声明者仍红。保留 bookworm 默认、每 build 传 `DEBIAN_SUITE=trixie` 被拒，因原生引擎地板使 trixie 成为正确默认，而每 build env 正是 rc.1 构建遗忘的那步。

## Consequences

OS base 默认现匹配原生引擎地板，故遗忘 suite env 的 build 仍产出可加载的 knowledge-base。有意省略 allowlist 是扫描注入的单一源，其负对照（非 allowlist 缺 peer 仍失败）保门诚实。dataops 构建驱动的在途 host 物化改动与 base 选择正交，本决策不碰。