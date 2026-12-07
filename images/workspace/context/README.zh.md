# images/workspace/context — Docker 构建上下文

[English](README.md) | 中文

本目录是三个工作区镜像的 `docker build` 上下文。其布局与 `dataops/infra/docker-workspace` 一一对应，使 Dockerfile 中每个 `COPY <path>` 无需编辑构建定义即可解析。除以下几点外，镜像逐字节一致：

- 四个不纳入版本控制的大产物（`dsh-src.tar.gz`、Plus tarball、`vendor/*.tgz`、`officecli-bin/officecli-linux-*`），由占位说明与 `../inputs.lock.json` 记录；
- `platform-sidecars/workspace-gateway.mjs`，DataOps 树不跟踪它，因此无法镜像（见[迁移缺口记录](../../../docs/workspace-image-migration-gap.zh.md)）；
- `.dockerignore`，把占位说明排除出镜像。

迁移窗口内这里不是第二真源：DataOps 仍拥有这些文件，`scripts/check-parity.sh` 按摘要比对，任一侧的编辑都必须同时落到两侧，直到 B-10 退役 DataOps 副本。
