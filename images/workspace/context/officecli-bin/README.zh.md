# officecli-bin/ — 引擎二进制（不镜像）

[English](README.md) | 中文

本目录是两个 OfficeCLI 引擎资产的占位。`Dockerfile` 把 `officecli-bin/` 复制进 `officecli-engine` 阶段，并对目标架构优先使用上下文二进制而非网络下载。

`SHA256SUMS`（从 DataOps 上下文复制）是摘要权威：

| 资产 | 字节 | SHA-256 |
| --- | --- | --- |
| `officecli-linux-x64` | 35,349,925 | `e8bfe04f670139f526fe4e81f11acc1bc8629e421a20c5ba7a6e25f7a54a31f7` |
| `officecli-linux-arm64` | 34,766,343 | `f90c734722fd2f41ae76e72878329f033ed36c132aa741ec44dc3827066c55b9` |

没有这些文件的构建仍然有效：该阶段下载 `OFFICECLI_ENGINE_URL` 命名的资产，并用 `OFFICECLI_ENGINE_SHA256_amd64` / `OFFICECLI_ENGINE_SHA256_arm64` 校验。提供二进制只是省去那次下载。

本说明被 `../.dockerignore` 排除出镜像。
