# Agent Note: Astrum 内网部署包

Status: implemented

[English](2026-12-17-astrum-deploy-bundle.md) | 中文

## Problem

桌面依赖供给设计（[DSH Plus 桌面版 Astrum](../../../../docs/design/dsh-plus-desktop-astrum.zh.md)）要求提供一套运营方可运行、可离线使用的内网 Astrum Repository 部署包：只走 HTTP、复用现有 PostgreSQL 16+，包含部署脚本、Compose、中文操作手册、镜像与依赖包导出工具，以及离线 linux/amd64 镜像 tar。运营方需要能重复部署且不丢数据，并按固定依赖清单灌入 npm/PyPI 包。

## Decision

新增 `deploy/astrum/`，包含 `deploy.sh`、`docker-compose.yml`、`.env.example`、`README.zh.md`、`offline/` 导出/灌包脚本与示例，以及 `make-bundle.sh`。`deploy.sh` 支持 `--host user@host`（SSH）和 `--local`，以及 `--pg-url`、`--port`、`--data-dir`、`--image-tar`。它加载离线镜像 tar（或在允许外网时拉取），创建归 uid/gid 200 所有的数据目录，在目标机装有 `psql` 时检查 PostgreSQL，使用 `ASTRUM_DATABASE_URL` 运行 `docker.io/globalartltd/astrum-repository:latest`，轮询 `GET /service/rest/v1/status/writable` 直到 HTTP 200，并打印 `/astrum-data/admin.password` 中的初始密码。配置未变且运行中的容器保持不变，停止的容器直接启动，镜像或参数变化时重建容器；bind 挂载的数据目录和 PostgreSQL 数据都保留。`docker-compose.yml` 只定义连接外部 PostgreSQL 的 Astrum 服务，并把 `host.docker.internal` 映射到宿主机网关。`offline/export-image.sh` 用 docker save 或 skopeo 导出镜像。`offline/export-packages.sh` 按锁文件或固定清单导出 npm tarball，并按 Python 版本或 `--native` 本机平台导出 wheel；`offline/import-packages.sh` 创建 npm/PyPI hosted（`ALLOW`）和 group 仓库、raw hosted 仓库（`raw-hosted`，`ATTACHMENT`），通过 `POST /service/rest/v1/components` 的 `npm.asset`、`pypi.asset`、`raw.asset1`/`raw.directory` 字段上传文件（`seed/binaries/*` 落在 `/downloads/`）。客户端通过 `.npmrc` 和 `pip.conf` 指向 `http://<host>:8081/repository/npm-group/` 与 `.../pypi-group/simple`；二进制安装包通过 `http://<host>:8081/repository/raw-hosted/downloads/<文件名>` 下载。`offline/manifests/` 随带从已部署 AI 工作区镜像（`dataops-ai-workspace:final-20261216-rc2-trixie`：56 个 Linux/amd64 Python 3.12 包、工作区 npm 全局工具、2212 条 DSH 源码/profile npm 完整闭包）和桌面 primary-runtime 锁文件（Windows x64 Python 3.12 包）提取的固定版本清单，以及非 npm/非 PyPI 构建输入清单；Windows ego-lite 安装器 `binaries/egoliteSetup.exe`（0.6.4.31，sha256 `fdd3b0ea...`）与 Firefox 安装包作为二进制资产携带（ego-lite 自包含，没有 npm/Python 依赖）。操作手册说明了把 ego-browser 技能安装脚本的下载地址改到 Astrum raw URL 的方法。`make-bundle.sh --seed-dir` 可把导出好的 `seed/` 目录打进压缩包。

Astrum 3.2.0 执行迁移时把 `search_path` 只设为 `astrum` schema，因此 `pg_trgm` 必须装在 `astrum` schema：`deploy.sh` 会检查扩展所在 schema，在创建 `astrum` 后用 `CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA astrum` 创建，并在发现 `pg_trgm` 位于 `public` 等其他 schema 时立即停止并给出 `ALTER EXTENSION pg_trgm SET SCHEMA astrum;` 的修复命令，否则内容迁移会因找不到操作符类 `gin_trgm_ops` 而失败。

## Alternatives considered

**在 Compose 里附带 PostgreSQL 容器。** 否决：设计明确复用现有 PostgreSQL 16+，不新起第二个数据库。

**通过拷贝文件到 blob 存储或在 Astrum 主机上运行 npm/twine 来灌包。** 否决：上传到 REST components 接口只需要操作机有 curl，字段与格式上传规范一致（`npm.asset`、`pypi.asset`），配合 `writePolicy` 为 `ALLOW` 的 hosted 仓库可让重复导入保持幂等。

**部署时自动开启匿名访问。** 否决：客户端凭据方案在设计里仍待定。`import-packages.sh` 只在显式传入 `--enable-anonymous` 时开启匿名读，操作手册同时写明匿名与只读账号/令牌两种配置。

## Consequences

运营方得到一个自包含的 `astrum-deploy-bundle-<版本>.tar.gz`（含镜像约 77 MB），可通过 SSH 或本机部署、重复运行不丢数据，并通过 HTTP 灌入两类包。部署包只提供 HTTP，不包含 TLS、反向代理限速和自动备份。`--pg-url` 的主机名必须能从 Astrum 容器内部解析；同机 PostgreSQL 使用 `host.docker.internal`，`deploy.sh` 和 Compose 已通过宿主机网关映射它。`pg_trgm` 的 schema 检查固化了 Astrum 3.2.0 实测的 `search_path` 行为，镜像升级后需要复核。
