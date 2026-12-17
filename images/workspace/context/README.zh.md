# images/workspace/context — Docker 构建上下文

[English](README.md) | 中文

本目录是三个工作区镜像的 `docker build` 上下文。其布局与 `dataops/infra/docker-workspace` 对应，使 Dockerfile 中每个 `COPY <path>` 无需编辑构建定义即可解析。`scripts/check-parity.sh` 按摘要比对每个镜像文件；除本树自有的文件外，镜像与 DataOps 逐字节一致：

- 不纳入版本控制的大产物（`dsh-src.tar.gz`、Plus tarball、`vendor/*.tgz`、`officecli-bin/officecli-linux-*`），由占位说明与 `../inputs.lock.json` 记录；
- 双语文档对（`README.md` / `README.zh.md` 及其 `.i18n.yaml`），DataOps 上下文只有较旧的单语形式；
- Plus 构建结构：做 DataOps 专属准备与修复的 `apply-plus.sh`、单 Plus 阶段的 `Dockerfile.plus-cli-src` 及其可选的 `runtime-prune.sh`，以及 `workspace-web-gateway-protocol/` 构建输入。DataOps 的运营修复已并入这些文件；它们不做逐字节镜像；
- `.dockerignore`，把占位说明排除出镜像。

运行时 sidecar 是单一的 `platform-sidecars/workspace-sdk-gateway.mjs`，从 DataOps 逐字节镜像。早先的 combined/split 网关（`workspace-gateway.mjs`、`workspace-platform-sidecars.mjs`、`workspace-web-gateway-agent.mjs`）已在两侧退役；`workspace-web-gateway-protocol/` 输入作为 Plus 结构保留，但已无运行时消费方。

DataOps 拥有被镜像的文件：对其中任一文件的编辑都必须同时落到两侧，直到 B-10 退役 DataOps 副本。上述自有文件由本树负责。
