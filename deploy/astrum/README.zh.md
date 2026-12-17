# Astrum 内网部署包使用说明

[English](README.md) | 中文

这个部署包用于在内网部署 **Astrum Repository**（Rust 写的包仓库，可做 npm 和 PyPI 的私有仓库/代理），给桌面端、内网构建机提供依赖下载。方案约定：

- 只走 **HTTP**，不配置 TLS。
- **复用现有 PostgreSQL 16+**，不新起 PostgreSQL 容器。
- Astrum 容器镜像与依赖包从外网准备好后拷进内网（离线部署）。
- 服务监听容器内 `8081`，数据放在宿主机 `--data-dir`（默认 `/data/astrum`），挂载到容器 `/astrum-data`。
- Astrum 首次启动会自动创建 `astrum` schema、执行数据库迁移并创建 `pg_trgm` 扩展；首次管理员密码写在 `/astrum-data/admin.password`。

## 包内文件

```text
astrum-deploy-bundle-<version>/
  README.zh.md              Chinese runbook (primary operator guide)
  README.md                 This file
  deploy.sh                 SSH or local deployment script (idempotent)
  docker-compose.yml        Compose variant (external PostgreSQL)
  .env.example              Environment example for docker-compose.yml
  offline/
    README.md               Offline image/package export and import instructions
    README.zh.md            Chinese version of offline/README.md
    export-image.sh         External machine: pull and export the Astrum image tar
    export-packages.sh      External machine: export npm tarballs and Windows Python wheels
    import-packages.sh      Intranet machine: create hosted/group repos and upload seed packages
    npm-packages.txt.example
    requirements.txt.example
    manifests/
      workspace-python-py312-linux.txt   AI workspace image Python deps (Linux amd64, Python 3.12)
      workspace-npm-globals.txt          npm tools and runtime plugins installed by the workspace build
      workspace-npm-lock.txt             full npm closure of DSH source and profile lockfiles (2212 packages)
      desktop-primary-runtime-win-x64.txt  desktop primary-runtime Python deps (Windows x64, Python 3.12)
      desktop-primary-runtime-win-x64.json exact wheel URLs and sha256 hashes
      workspace-build-binaries.txt       non-npm/non-PyPI build inputs
      desktop-runtime-binaries.txt       egolite installer, Browser Bridge Node, optional Chrome fallback
    binaries/
      egoliteSetup.exe                   ego-lite Windows installer (0.6.4.31, sha256 fdd3b0ea...)
      Firefox-Latest-Windows-x64.exe     Firefox Windows x64 installer (optional fallback)
      DSH-Browser-Bridge-Setup-Windows-x64-v0.2.0.exe  Browser Bridge installer (Node+Chrome+Playwright MCP)
  seed/                     Exported npm/PyPI packages (present in the complete bundle)
    npm/*.tgz               7 npm globals/plugins for the AI workspace build
    pypi/*.whl              65 wheels (56 Linux workspace + 14 Windows desktop, 5 duplicates merged)
  image/
    astrum-repository.tar   Offline image (present when the bundle was built with an image)
    IMAGE-INFO.txt          Image reference, version, sha256, and build metadata
  SHA256SUMS                Checksums for files in this bundle
```

## 一、准备（部署前核对表）

| 项目 | 要求 | 怎么确认 |
|---|---|---|
| 目标主机 | Linux x86_64，可 SSH 登录 | `ssh user@<host> uname -m`，应输出 `x86_64` |
| Docker | 目标机有 Docker 命令且当前 SSH 用户可执行 `docker`（通常需要 root 或加入 docker 组） | `ssh user@<host> docker version` |
| 端口 | 目标机 `8081`（或 `--port` 指定的端口）未被占用，且防火墙允许内网客户端访问 | `ssh user@<host> ss -ltnp \| grep 8081` |
| 已有 PostgreSQL | PostgreSQL 16 或更高版本，可被目标机（容器）网络访问 | 在目标机用 `psql` 或客户端连接测试 |
| 数据库账号 | 有一个库和一个登录用户；用户是库的属主（或至少能建 schema、建表和建 `pg_trgm` 扩展）。Astrum 会把表建在 `astrum` schema 中 | 见下方“准备数据库” |
| 数据目录 | 目标机磁盘有足够空间（镜像约 300 MB + 数据目录按实际缓存预留）；目录需归 `uid:gid 200:200` 所有 | `deploy.sh` 会自动创建/尝试 `chown`；手动部署时见下方 |
| 操作机 | 有 `bash`、`ssh`、`sha256sum`（或 `shasum`）；`--local` 时还需本机有 `docker` 与 `curl` | `command -v bash ssh sha256sum` |
| 客户端 | 内网客户端能访问 `http://<host>:8081`；npm/pip 客户端按第五节配置 | `curl http://<host>:8081/service/rest/v1/status` |

### 准备数据库（在已有 PostgreSQL 上执行一次）

用数据库管理员账号连接现有 PostgreSQL，创建一个专用库和用户（如果已有库/用户可跳过创建）：

```sql
CREATE ROLE astrum LOGIN PASSWORD 'change-me';
CREATE DATABASE astrum OWNER astrum ENCODING 'UTF8' TEMPLATE template0;
\c astrum
CREATE SCHEMA IF NOT EXISTS astrum AUTHORIZATION astrum;
CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA astrum;
```

- 把 `change-me` 换成强密码。密码中如果包含 `@`、`:`、`/`、`#`、`?`、`%` 等字符，写进 `--pg-url` 时必须做 URL 编码（例如 `@` 写成 `%40`）。
- Astrum 首次启动会自动执行 `CREATE SCHEMA IF NOT EXISTS astrum` 并在 `astrum` schema 中创建 `pg_trgm`（迁移连接的 `search_path` 只包含 `astrum`）；上面的 SQL 只是提前确认权限，避免数据库用户没有权限时容器启动失败。`deploy.sh` 在目标机有 `psql` 时也会做同样的检查与创建。
- **重要**：`pg_trgm` 必须位于 `astrum` schema。如果现有共享 PostgreSQL 的 `public` schema 里已经装了 `pg_trgm`，Astrum 迁移会报 `operator class "gin_trgm_ops" does not exist for access method "gin"`；需要让 DBA 确认其他应用不依赖 `public` 下的 `pg_trgm` 后执行 `ALTER EXTENSION pg_trgm SET SCHEMA astrum;`，或者给 Astrum 使用独立数据库。
- 连接串形如：`postgres://astrum:密码@db.internal:5432/astrum`。
- **注意**：`--pg-url` 里的数据库主机名是从 **Astrum 容器内部**解析的。如果 PostgreSQL 与 Astrum 跑在同一台目标机上，不要写 `127.0.0.1`（那在容器里指向容器自己），要写 `host.docker.internal`（脚本与 compose 已加 `host.docker.internal:host-gateway` 映射）；如果是独立数据库服务器，写它的内网 IP 或域名。
- 数据库用户必须有权限在 `astrum` schema 中建表。最省事的方式是让 `astrum` 用户拥有 `astrum` 数据库（`OWNER astrum`），这符合 Astrum 官方要求。

## 二、在外网准备镜像和依赖包

内网不能上外网。先把镜像和 npm/PyPI 包装好，再拷进内网。详细命令见 [offline/README.zh.md](offline/README.zh.md)。

### 1. 外网导出镜像

在有外网且能运行 Docker 的机器上：

```shell
docker pull --platform linux/amd64 docker.io/globalartltd/astrum-repository:latest
docker save -o astrum-repository.tar docker.io/globalartltd/astrum-repository:latest
sha256sum astrum-repository.tar > astrum-repository.tar.sha256
```

没有 Docker 时可用 `skopeo`，等价命令：

```shell
skopeo copy --override-os linux --override-arch amd64 \
  docker://docker.io/globalartltd/astrum-repository:latest \
  docker-archive:astrum-repository.tar:docker.io/globalartltd/astrum-repository:latest
```

也可以直接运行包内脚本（会生成 tar、`.sha256` 和 `image-info.txt`）：

```shell
./offline/export-image.sh --output image/astrum-repository.tar
```

### 2. 外网导出 npm / PyPI 离线包（可选，但桌面端依赖需要）

如果只部署仓库服务、暂不灌包，可跳过本步。

- npm：准备带 `package-lock.json` 的项目目录（推荐），或者写一个每行 `name@version` 的清单文件（见 `offline/npm-packages.txt.example`）。
- Python：准备 `requirements.txt`（见 `offline/requirements.txt.example`），按 Windows 平台（`win_amd64`）和要支持的 Python 3.x 版本导出 wheel。
- AI 工作区镜像构建和桌面 primary runtime 的真实固定版本清单已随包放在 `offline/manifests/`，详见 `offline/README.zh.md` 第 5 节。
- 二进制安装包（ego-lite、Firefox、Browser Bridge Setup）由 `import-packages.sh` 从 `seed/binaries/` 或包根 `binaries/` 上传到 `raw-hosted` 的 `/downloads/`，例如 `http://<host>:8081/repository/raw-hosted/downloads/egoliteSetup.exe`；ego-lite 没有 npm/Python 依赖。内网 DSH ego-browser 技能配置与 `DSH_BROWSER_BRIDGE_INSTALLER_URL` 设置见 `offline/README.zh.md` 第 6 节。

一条命令同时导出两类包：

```shell
./offline/export-packages.sh --out ./seed \
  --npm-lock ./package-lock.json \
  --pip-requirements ./requirements.txt \
  --python-version 3.12 --python-version 3.13 \
  --platform win_amd64
```

导出后 `seed/` 目录里会有 `npm/*.tgz`、`pypi/*.whl` 及各自的 `SHA256SUMS`。重点：

- Python 使用 `pip download --only-binary=:all: --platform win_amd64 ...`，只导出二进制 wheel；如果某个包没有 `win_amd64` wheel 也没有纯 Python wheel，会直接报错，需要换版本或先准备对应 wheel，避免把需要现场编译的源码包带进内网。
- npm 用 `--npm-lock` 会自动导出完整依赖闭包（包含传递依赖）；用 `--npm-list` 则只导出清单里列出的包。

### 3. 打包成部署压缩包（可选）

如果还没打包含镜像的压缩包，在 `deploy/astrum` 目录执行：

```shell
./make-bundle.sh --version 3.2.0 --image-tar image/astrum-repository.tar
```

产物是 `dist/astrum-deploy-bundle-3.2.0.tar.gz` 及对应的 `.sha256` 文件，里面已经包含脚本、compose、文档和镜像 tar。版本号可自定义（只需字母、数字、点、下划线、连字符）。

## 三、拷贝进内网

把以下内容拷到内网操作机（能 SSH 到目标机，或能直接操作目标机）：

1. 部署压缩包 `astrum-deploy-bundle-<版本>.tar.gz`（或者整个 `deploy/astrum/` 目录）；
2. 如果压缩包里没有镜像：额外的 `astrum-repository.tar`（放到 `image/` 目录，或通过 `--image-tar` 指定路径）；
3. 如果要在内网灌包：外网导出的 `seed/` 目录。

在内网操作机校验并解压（示例）：

```shell
sha256sum -c astrum-deploy-bundle-3.2.0.tar.gz.sha256
tar -xzf astrum-deploy-bundle-3.2.0.tar.gz
cd astrum-deploy-bundle-3.2.0
```

## 四、运行部署

有两种方式，二选一，不要同时用两者管理同一个容器名 `astrum`。

### 方式 A：用 `deploy.sh`（推荐，支持 SSH 远程和本机）

脚本会按顺序做这些事：

1. 如需要，把本机镜像 tar 通过 SSH 传给目标机并执行 `docker load`（同一 tar 已经加载过会自动跳过；没有 tar 时尝试 `docker pull`，仅外网可用）；
2. 创建数据目录（默认 `/data/astrum`），并把所有者设为 `200:200`（容器内 astrum 用户）；
3. 目标机有 `psql` 时检查数据库连接、检查/创建 `pg_trgm` 扩展与 `astrum` schema；没有 `psql` 时跳过预检，交给 Astrum 首次启动自动迁移；
4. 创建并运行容器 `astrum`（镜像 `docker.io/globalartltd/astrum-repository:latest`，挂载数据目录，环境变量 `ASTRUM_DATABASE_URL`，端口映射 `<port>:8081`）；如果已有配置相同的运行中容器则保留，不重复创建；
5. 轮询 `GET /service/rest/v1/status/writable` 直到返回 HTTP 200（默认最多等 180 秒），失败时打印容器日志尾部；
6. 健康检查通过后，从容器 `/astrum-data/admin.password` 读取并打印 `admin` 初始密码（已经改过密码时该文件不存在，脚本会提示使用已保存密码）。

#### SSH 远程部署（从操作机执行）

```shell
./deploy.sh \
  --host user@10.0.0.20 \
  --pg-url 'postgres://astrum:change-me@db.internal:5432/astrum' \
  --port 8081 \
  --data-dir /data/astrum \
  --image-tar ./image/astrum-repository.tar
```

- `--host`：SSH 登录目标机的地址（`user@host`）；要求该用户能执行 `docker`，并能写数据目录的父目录；建议直接用 root 或有 sudo 权限的部署账号（脚本会优先用 `chown`，非 root 时尝试 `sudo -n chown`）。
- `--pg-url`：已有 PostgreSQL 的连接串。注意用单引号包住，避免 shell 解释密码里的特殊字符。
- `--port`：对外 HTTP 端口，默认 `8081`。Docker 会把该端口绑定到目标机所有网卡，请用防火墙限制访问来源。
- `--data-dir`：目标机数据目录，默认 `/data/astrum`。
- `--image-tar`：本机上的镜像 tar 路径。不传时脚本会自动找包内 `image/astrum-repository.tar`；如果目标机已经加载过同一镜像也无需传。`--image-tar` 指向的是**操作机本地**文件，脚本会通过 SSH 流式传给目标机的 `docker load`。

#### 本机部署（在目标机上直接执行；`--local`）

```shell
./deploy.sh --local \
  --pg-url 'postgres://astrum:change-me@host.docker.internal:5432/astrum' \
  --port 8081 \
  --data-dir /data/astrum \
  --image-tar ./image/astrum-repository.tar
```

`--local` 时脚本在本机直接执行上述部署流程，不经过 SSH；要求本机有 `docker`、`curl`（或 `wget`）和 `psql`（可选）。

#### 重复执行 / 升级

- **重复执行**：直接再运行一次相同命令即可。数据目录和数据库数据都会保留；镜像 tar 的 SHA-256 没变化时跳过 `docker load`；容器配置未变且正在运行时保留容器；`admin.password` 仅在首次启动后、尚未改密前存在。
- **升级镜像**：在外网导出新 tar → 拷贝进内网 → 用新的 `--image-tar` 再跑一次 `deploy.sh`。脚本检测到镜像 ID 或 tar 校验值变化后会重建容器（`docker rm -f` + `docker run`），数据目录和 PostgreSQL 均保留。Astrum 启动时自动执行数据库迁移（只向前迁移，升级前请备份 PostgreSQL 与数据目录）。
- 改端口、改数据目录或改 `--pg-url` 同样会触发容器重建，数据不会丢。

### 方式 B：用 docker-compose（复用外部 PostgreSQL）

如果目标机习惯用 Compose，进入解压目录，准备 `.env`：

```shell
cp .env.example .env
# Edit .env: at minimum set ASTRUM_DATABASE_URL; adjust ASTRUM_PORT / ASTRUM_DATA_DIR as needed
```

准备数据目录（容器内以 uid/gid 200 运行）：

```shell
sudo mkdir -p /data/astrum
sudo chown 200:200 /data/astrum
```

加载镜像并启动：

```shell
docker load -i image/astrum-repository.tar
docker compose up -d
```

说明：

- `docker-compose.yml` 里**没有 PostgreSQL 服务**，只定义 `astrum` 一个服务；它通过 `ASTRUM_DATABASE_URL` 连接已有的 PostgreSQL 16+，符合“不新起 PG”的约定。
- Compose 的 `ports` 默认把宿主机 `${ASTRUM_PORT:-8081}` 映射到容器 `8081`，只提供 HTTP，不配置 TLS。
- 查看初始管理员密码：
  ```shell
  docker compose exec astrum cat /astrum-data/admin.password
  ```
- 查看状态与日志：
  ```shell
  docker compose ps
  docker compose logs --tail 100 astrum
  ```
- `docker-compose.yml` 只负责容器；`pg_trgm` 与 `astrum` schema 的预检没有脚本做，建议按上面“准备数据库”的 SQL 提前创建扩展，或者首次启动后看日志确认迁移成功。Astrum 自己会在首次启动时尝试创建扩展和 schema。
- 停止（数据保留）：`docker compose down`（不要加 `-v` 删除卷/数据目录）。

## 五、验证

部署完成后按下面清单逐项确认：

| 检查项 | 命令 | 预期 |
|---|---|---|
| 容器在运行 | `docker ps --filter name=^/astrum$` | 状态 `Up`，端口映射 `0.0.0.0:8081->8081/tcp` |
| 只读状态接口（数据库是否可用） | `curl -i http://<host>:8081/service/rest/v1/status` | HTTP 200 |
| 可写状态接口（健康检查用） | `curl -i http://<host>:8081/service/rest/v1/status/writable` | HTTP 200 |
| 进程内自检 | `docker exec astrum astrum check` | 退出码 0，无输出/成功 |
| 管理员密码文件 | `docker exec astrum test -f /astrum-data/admin.password && echo present` | 首次部署输出 `present`；在界面改密后文件消失 |
| 首次初始化页面 | 浏览器打开 `http://<host>:8081`，用 `admin` + 脚本打印的初始密码登录 | 进入“Set up Astrum Repository”，先改密码；按需选择是否允许匿名访问并创建仓库 |
| 数据落盘 | `ls -la /data/astrum` | 看到 `admin.password`（改密前）、`blobs/`、`etc/` 等目录 |
| 数据库表 | 在 PG 上执行 `\dt astrum.*` 或 `SELECT count(*) FROM information_schema.tables WHERE table_schema='astrum';` | 表已创建（数量 > 0） |
| 扩展 | `psql "$ASTRUM_DATABASE_URL" -Atc "SELECT extname FROM pg_extension WHERE extname='pg_trgm'"` | 输出 `pg_trgm` |

日志查看：`docker logs --tail 100 astrum`（或 `docker compose logs --tail 100 astrum`）。

### 灌包验证（如果导入了离线包）

内网操作机执行 `offline/import-packages.sh`（详见 [offline/README.zh.md](offline/README.zh.md)）后：

```shell
# Confirm repositories exist
curl -s -u admin:$ASTRUM_PASSWORD http://<host>:8081/service/rest/v1/repositories

# Confirm uploaded components are searchable
curl -s "http://<host>:8081/service/rest/v1/search?repository=npm-hosted" | head -c 1000
curl -s "http://<host>:8081/service/rest/v1/search?repository=pypi-hosted" | head -c 1000
```

如果开启了匿名读（或已配置只读账号），还可以用客户端直接验证：

```shell
npm view <package> version --registry=http://<host>:8081/repository/npm-group/
pip download --no-deps --index-url http://<host>:8081/repository/pypi-group/simple \
  --trusted-host <host> -d /tmp/pypi-check <package>
```

## 六、客户端怎么配

读取 HTML/API 地址统一是 `http://<host>:8081`；注意**只有 HTTP**。

### 1. npm

客户端读取 group 仓库地址：`http://<host>:8081/repository/npm-group/`。

项目根目录 `.npmrc`（或用户目录 `~/.npmrc`）加：

```ini
registry=http://<host>:8081/repository/npm-group/
```

- 若已开启匿名访问：上面这行就够了。
- 若未开启匿名访问：需要带凭据。推荐创建一个只读本地用户（角色 `as-anonymous`，只有 browse/read/search 权限）后使用访问令牌，并在 Astrum 界面 **Settings → Security → Realms** 启用 `npm Bearer Token Realm`：
  ```ini
  registry=http://<host>:8081/repository/npm-group/
  //<host>:8081/repository/npm-group/:_authToken=<access token>
  ```
  如果用用户名/密码（不推荐把管理员密码发给客户端），可写成：
  ```ini
  //<host>:8081/repository/npm-group/:_auth=<base64(user:password)>
  ```

### 2. pip

`pip.conf` 位置：Windows 为 `%APPDATA%\pip\pip.ini`，Linux/macOS 为 `~/.config/pip/pip.conf` 或 `/etc/pip.conf`。内容：

```ini
[global]
index-url = http://<host>:8081/repository/pypi-group/simple
trusted-host = <host>
```

- 只有纯 HTTP 时必须配 `trusted-host`，否则 pip 可能拒绝或忽略这个源。
- 匿名访问开启时不需要账号密码。
- 未开启匿名访问时，把只读用户/令牌写进地址（特殊字符要 URL 编码）：
  ```ini
  index-url = http://<user>:<password>@<host>:8081/repository/pypi-group/simple
  ```
  建议优先使用 Astrum 的访问令牌作为 `<password>`，不要用管理员密码。

> 安全提醒：HTTP 没有 TLS，凭据在网络上明文传输。本包按设计只提供 HTTP；请把 8081 端口限制在受控内网，或后续在 Astrum 前面加内网反向代理/网关时再统一处理 TLS（本包不包含 nginx 限速配置）。客户端认证用“每用户账号”还是“共享只读令牌”仍按设计文档待定，本包两种方式都兼容。

### 3. 上传/发布（运营方）

通常由 `offline/import-packages.sh` 完成。手工发布时：

- npm：`npm publish --registry=http://<host>:8081/repository/npm-hosted/`（需 `npm Bearer Token Realm`）或上面的 curl multipart 方式；
- PyPI：`twine upload --repository-url http://<host>:8081/repository/pypi-hosted/ -u admin -p "$ASTRUM_PASSWORD" dist/*`；
- 直接上传接口：`POST /service/rest/v1/components?repository=npm-hosted`（字段 `npm.asset`）或 `repository=pypi-hosted`（字段 `pypi.asset`）。

## 七、常见问题

| 现象 | 原因与处理 |
|---|---|
| 脚本报 `psql 无法连接 --pg-url` | 检查主机/端口/库名/账号密码和 `pg_hba.conf`；密码里的特殊字符要 URL 编码（如 `@` → `%40`）。确认目标机/容器能访问数据库地址。 |
| 容器日志报 `pool timed out` 或连不上 PostgreSQL，但目标机上 `psql` 能连上 | `--pg-url` 的主机名要从容器内部可达：同机 PostgreSQL 请把 `127.0.0.1` 换成 `host.docker.internal`（脚本/compose 已配置 host-gateway），远程 PG 写内网 IP/域名，并检查数据库 `pg_hba.conf` 是否允许容器网段。 |
| 脚本报无法创建 `pg_trgm` | 数据库用户没有权限建扩展。让 DBA 在目标库执行 `CREATE EXTENSION IF NOT EXISTS pg_trgm;`，或把 `astrum` 库属主设为该用户后重试。 |
| 脚本报无法创建 schema `astrum` | 数据库用户缺少建 schema 权限；让库属主执行 `CREATE SCHEMA astrum AUTHORIZATION astrum;` 或把库 owner 设为该用户。 |
| 容器日志报 `operator class "gin_trgm_ops" does not exist` / 脚本报 pg_trgm 在别的 schema | Astrum 迁移的 `search_path` 只有 `astrum`，而 `pg_trgm` 装在 `public` 等 schema。让 DBA 执行 `ALTER EXTENSION pg_trgm SET SCHEMA astrum;`（先确认其他应用不依赖 public 下的 pg_trgm），然后重跑部署；或给 Astrum 用独立数据库。 |
| 容器启动后一直不健康，日志报数据目录写权限 | 数据目录必须归 `uid:gid 200:200`（容器内 astrum 用户）。执行 `sudo chown 200:200 /data/astrum` 后重跑脚本；SELinux 为 Enforcing 时脚本会自动给挂载加 `:Z`。 |
| 端口被占用 | 换 `--port`（同时更新防火墙/客户端地址），或停掉占用 8081 的进程。 |
| 目标机没有 `psql` | 不影响部署，脚本会跳过预检；Astrum 启动迁移会尝试创建 pg_trgm。若迁移日志报扩展权限不足，按上方让 DBA 先执行 SQL 再重跑。 |
| 首次密码文件不存在 | 说明之前已经登录并改过密码（改密后 `/astrum-data/admin.password` 自动删除）。请用改后的密码；忘记密码可由管理员在数据库/界面重置，或按 Astrum 文档恢复。 |
| `docker load` 或 `docker run` 权限不足 | 当前 SSH 用户不在 docker 组/无 root 权限。用 `sudo` 账号或 root 登录，或把用户加入 docker 组后重新 SSH。 |
| 网页打不开或 401 | 确认地址是 `http://<host>:8081`（不是 https）；确认防火墙放行；输入 `admin` 与初始密码；若匿名访问未开启，客户端需按第六节配凭据。 |
| 客户端下载 404 | 先在 `curl -s "http://<host>:8081/service/rest/v1/search?repository=npm-hosted"` / `pypi-hosted` 确认包已灌入；group 仓库名默认 `npm-group`、`pypi-group`。 |
| 数据库密码含 `@`、`:`、`#` 等 | 写进连接串时做 URL 编码；在 shell 中用单引号包住整个 URL。 |

## 八、备份、升级与边界

- **数据位置**：PostgreSQL 里的元数据 + 宿主机数据目录（默认 `/data/astrum`，容器内 `/astrum-data`，包含 blob 文件存储、`etc/secrets.key`、`admin.password`、日志等）。备份需要同时备份数据库（`pg_dump`）和数据目录；`secrets.key` 必须和数据库一起备份，否则已加密的密钥/密码无法解密。
- **升级**：外网导出新镜像 tar → 拷入内网 → 再次执行 `deploy.sh --image-tar ...`（或 `docker load` 后 `docker compose up -d`）。Astrum 的数据库迁移只向前，升级前先备份。
- **范围边界**：本部署包只提供 HTTP、Astrum 单容器、复用现有 PostgreSQL 16+ 的部署与离线灌包；不包含 TLS 证书、nginx/反向代理限速、自动备份任务、监控告警。客户端权限模型（每用户账号 vs 共享只读令牌）按设计文档仍待定，验证/落地前请与管理员确认。
- 详细 Astrum 官方配置（仓库、角色、访问令牌、代理、备份）可参考 Astrum 文档站或源码仓库 `docs/` 目录。
