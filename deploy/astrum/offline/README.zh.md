# Astrum 离线准备与灌包说明

[English](README.md) | 中文

内网主机不能上外网，因此 Astrum 的容器镜像和 npm/PyPI 依赖包都要先在能上外网的机器上准备好，再随部署压缩包一起拷进内网。本文覆盖两件事：镜像怎么导出/带入，npm tarball 与 Windows Python wheel 怎么导出并灌进 Astrum 的 hosted 仓库。

下面的命令都在 `deploy/astrum/`（或解压后的 `astrum-deploy-bundle-<版本>/`）目录里执行。

## 目录与分工

| 机器 | 做什么 | 用哪个脚本 |
|---|---|---|
| 外网机器（有 Docker/外网） | 拉取 Astrum 镜像并导出 tar | `offline/export-image.sh`（或手工 `docker pull` + `docker save`） |
| 外网机器（有 npm/python3 + 外网） | 按依赖清单导出 npm tarball 和 win_amd64 wheel | `offline/export-packages.sh` |
| 内网操作机（能 SSH/能访问 Astrum HTTP） | 把 seed 目录上传到 Astrum hosted 仓库 | `offline/import-packages.sh` |

## 一、在外网导出 Astrum 镜像

### 方法 A：docker（推荐）

```shell
docker pull --platform linux/amd64 docker.io/globalartltd/astrum-repository:latest
docker save -o astrum-repository.tar docker.io/globalartltd/astrum-repository:latest
sha256sum astrum-repository.tar > astrum-repository.tar.sha256
```

也可以直接用脚本，它会同时生成 `.sha256` 和 `image-info.txt`：

```shell
./offline/export-image.sh --output image/astrum-repository.tar
```

### 方法 B：skopeo（没有 Docker 时）

```shell
skopeo copy --override-os linux --override-arch amd64 \
  docker://docker.io/globalartltd/astrum-repository:latest \
  docker-archive:astrum-repository.tar:docker.io/globalartltd/astrum-repository:latest
```

或者：

```shell
./offline/export-image.sh --engine skopeo --output image/astrum-repository.tar
```

### 检查并带入内网

1. 检查文件与校验值：
   ```shell
   ls -lh astrum-repository.tar
   sha256sum -c astrum-repository.tar.sha256
   ```
2. 把 `astrum-repository.tar` 拷到内网操作机（例如放到部署目录的 `image/astrum-repository.tar`）。也可以直接重打整个部署包：
   ```shell
   ./make-bundle.sh --version 3.2.0 --image-tar image/astrum-repository.tar
   ```
   生成的 `dist/astrum-deploy-bundle-3.2.0.tar.gz` 已经包含镜像 tar。
3. 内网目标机导入（`deploy.sh` 会自动执行；用 docker-compose 时手动执行一次）：
   ```shell
   docker load -i image/astrum-repository.tar
   docker image inspect docker.io/globalartltd/astrum-repository:latest --format '{{.Id}}'
   ```

说明：镜像是 `linux/amd64`；如果在 ARM 主机运行需要 Docker 的 amd64 模拟（`--platform linux/amd64`）。`docker load` 可重复执行，不会清掉已有容器或数据。

## 二、外网导出 npm / PyPI 离线包

Astrum 的离线依赖由**固定版本的依赖清单**驱动。推荐先在外网项目里把依赖锁死，再按锁文件导出；所有下载的 tarball/wheel 都放在同一个 seed 目录，最后由 `import-packages.sh` 灌入 Astrum。AI 工作区镜像构建和桌面 primary runtime 的真实固定版本清单已随包放在 `offline/manifests/`（见第 5 节）；`.example` 文件只用于演示格式。

### 2.1 npm tarball

方式一（推荐，完整依赖闭包）：准备一个带 `package-lock.json`（lockfileVersion 2 或 3）的项目目录，在项目里先执行过 `npm install` 生成锁文件：

```shell
./offline/export-packages.sh --out ./seed \
  --npm-lock ./package-lock.json \
  --skip-pip --platform win_amd64
```

脚本会从 `package-lock.json` 的 `packages` 中提取每个 `name@version`，逐个执行 `npm pack --pack-destination seed/npm`，得到 `*.tgz`。

方式二（简单清单）：写一个文本文件，每行一个 `name@version`（`#` 开头为注释，参考 `npm-packages.txt.example`）：

```shell
./offline/export-packages.sh --out ./seed \
  --npm-list ./npm-packages.txt \
  --skip-pip
```

如果 npm 需要使用特定 registry 才能拉包，加 `--npm-registry https://registry.npmjs.org/`。导出完成后 `seed/npm/` 下是 tarball，`seed/npm/SHA256SUMS` 是校验清单。

### 2.2 Windows 平台 Python wheel

准备 `requirements.txt`（参考 `requirements.txt.example`），用脚本按目标 Python 版本下载：

```shell
./offline/export-packages.sh --out ./seed \
  --skip-npm \
  --pip-requirements ./requirements.txt \
  --python-version 3.12 --python-version 3.13 \
  --platform win_amd64
```

脚本实际执行的核心等价命令是：

```shell
python3 -m pip download --dest seed/pypi \
  --only-binary=:all: \
  --platform win_amd64 \
  --implementation cp \
  --python-version 3.12 --abi cp312 \
  -r requirements.txt
```

要点：

- 目标桌面是 Windows（`--platform win_amd64`）和 Python 3.x；可以重复传 `--python-version` 同时导出多个版本（3.11/3.12/3.13 等）。
- 只导出二进制 wheel，不导出 sdist（源码包）：`--only-binary=:all:` 会强制 pip 选 `win_amd64` 或纯 Python（`py3-none-any`）wheel；如果某个包只有源码包，脚本会报错，需要先找到对应平台的 wheel 或调整版本。
- 纯 Python 包（`*-py3-none-any.whl`）会被多个 Python 版本共用，重复运行时 pip 会跳过已下载文件。
- 导出目录内会生成 `pypi/SHA256SUMS` 与 `MANIFEST.txt`（记录目标平台、Python 版本、包数量、失败数）。

### 2.3 合并导出

也可以一次同时导出 npm 和 Python：

```shell
./offline/export-packages.sh --out ./seed \
  --npm-lock ./package-lock.json \
  --pip-requirements ./requirements.txt \
  --python-version 3.12 --python-version 3.13 \
  --platform win_amd64
```

导出的 `seed/` 目录结构：

```text
seed/
  MANIFEST.txt
  npm-packages.txt          # actual npm name@version list exported
  npm/
    <package>-<version>.tgz
    SHA256SUMS
  pypi/
    <package>-<version>-*.whl
    SHA256SUMS
    requirements-requirements.txt
```

把整个 `seed/` 目录拷入内网操作机（与 Astrum 能通过 HTTP 互通即可，无需在外网机直接连 Astrum）。

## 三、把包灌入 Astrum（内网）

等 Astrum 已经按 `README.zh.md` 部署并就绪（`GET /service/rest/v1/status/writable` 返回 200）后，在内网操作机执行：

```shell
# Fetch the initial admin password from the target (use the new one if already changed)
ssh user@<host> 'docker exec astrum cat /astrum-data/admin.password' > admin.pass
chmod 600 admin.pass

./offline/import-packages.sh \
  --url http://<host>:8081 \
  --seed-dir ./seed \
  --user admin \
  --password-file ./admin.pass \
  --enable-anonymous   # optional: allow anonymous read for zero-config clients; omit to keep sign-in required
```

脚本做的事（全部走 Astrum 官方 REST 接口，可重复执行）：

1. 检查 Astrum 就绪；
2. 确保以下仓库存在（已存在则保持原样）：
   - `npm-hosted`、`npm-group`（group 成员为 `npm-hosted`）
   - `pypi-hosted`、`pypi-group`（group 成员为 `pypi-hosted`）
   - hosted 仓库使用 `writePolicy: ALLOW`，重复导入同一版本会覆盖而不是报冲突；
3. 对 `seed/npm/*.tgz` 逐个调用
   `POST /service/rest/v1/components?repository=npm-hosted`（multipart 字段 `npm.asset`）；
4. 对 `seed/pypi/*.whl` 逐个调用
   `POST /service/rest/v1/components?repository=pypi-hosted`（multipart 字段 `pypi.asset`）；
5. 若加了 `--enable-anonymous`，调用
   `PUT /service/rest/v1/security/anonymous` 打开匿名读（`as-anonymous` 角色默认拥有 browse/read/search，不能上传或修改）。

### 手工 curl 等价命令（脚本不可用时的兜底）

```shell
# Create the npm hosted repository (first time)
curl -u "admin:$ADMIN_PASSWORD" -H 'Content-Type: application/json' \
  -X POST http://<host>:8081/service/rest/v1/repositories/npm/hosted \
  -d '{"name":"npm-hosted","online":true,"storage":{"blobStoreName":"default","strictContentTypeValidation":true,"writePolicy":"ALLOW"}}'

# Create the PyPI hosted repository (first time)
curl -u "admin:$ADMIN_PASSWORD" -H 'Content-Type: application/json' \
  -X POST http://<host>:8081/service/rest/v1/repositories/pypi/hosted \
  -d '{"name":"pypi-hosted","online":true,"storage":{"blobStoreName":"default","strictContentTypeValidation":true,"writePolicy":"ALLOW"}}'

# Upload one npm tarball
curl -u "admin:$ADMIN_PASSWORD" \
  -F "npm.asset=@seed/npm/typescript-5.6.3.tgz" \
  "http://<host>:8081/service/rest/v1/components?repository=npm-hosted"

# Upload one Python wheel
curl -u "admin:$ADMIN_PASSWORD" \
  -F "pypi.asset=@seed/pypi/requests-2.32.3-py3-none-any.whl" \
  "http://<host>:8081/service/rest/v1/components?repository=pypi-hosted"
```

上传成功后也可以直接只读访问 hosted 仓库；推荐让客户端读 `npm-group` / `pypi-group`，后续在它们前面加 proxy 时客户端地址不用改。

## 四、客户端指向内网 Astrum（HTTP）

读取地址（只走 HTTP）：

- npm：`http://<host>:8081/repository/npm-group/`
- PyPI：`http://<host>:8081/repository/pypi-group/simple`

### 方式 A：开启匿名读（零客户端配置，适合纯内网只读）

管理界面 **Settings → Security → Anonymous Access** 打开，或在灌包时加 `--enable-anonymous`。

npm 客户端 `.npmrc`（项目根目录或 `~/.npmrc`）：

```ini
registry=http://<host>:8081/repository/npm-group/
```

pip 客户端 `pip.conf`（Windows：`%APPDATA%\pip\pip.ini`；Linux/macOS：`~/.config/pip/pip.conf` 或 `/etc/pip.conf`）：

```ini
[global]
index-url = http://<host>:8081/repository/pypi-group/simple
trusted-host = <host>
```

`trusted-host` 用于允许纯 HTTP 的 index（否则 pip 可能忽略非 HTTPS 源或报不安全警告）。

### 方式 B：只读账号 / 访问令牌（需要审计或限制匿名时）

在 Astrum 界面创建一个本地只读用户（角色选内置 `as-anonymous`，该角色只有 browse/read/search 权限，不能上传或修改），或用管理员的 Access Token。然后：

npm `.npmrc`（先确认已启用 **Settings → Security → Realms → npm Bearer Token Realm**，再使用访问令牌；若用用户名密码则用 `_auth`）：

```ini
registry=http://<host>:8081/repository/npm-group/
//<host>:8081/repository/npm-group/:_authToken=<access token or npm login token>
```

如果使用用户名/密码而不是令牌，可写成 `//<host>:8081/repository/npm-group/:_auth=<base64(user:password)>`。

pip 配置（把 `<user>`/`<password>` 换成只读用户或 `admin` 与访问令牌；密码里的特殊字符要 URL 编码）：

```ini
[global]
index-url = http://<user>:<password>@<host>:8081/repository/pypi-group/simple
trusted-host = <host>
```

注意：当前方案只走 HTTP，没有 TLS，账号密码/令牌在网络上是明文传输；请只在受控内网使用，并避免把管理员密码用于客户端。

### 验证客户端

```shell
# npm: find an imported package
npm view typescript version --registry=http://<host>:8081/repository/npm-group/

# pip: resolve and download a package (example)
pip download --no-deps --index-url http://<host>:8081/repository/pypi-group/simple \
  --trusted-host <host> -d /tmp/pypi-check requests

# Or query the repository REST search
curl -s "http://<host>:8081/service/rest/v1/search?repository=npm-hosted" | head -c 500
curl -s "http://<host>:8081/service/rest/v1/search?repository=pypi-hosted" | head -c 500
```

若客户端提示 401，说明匿名访问未开启且未带凭据；若提示 404，检查仓库名和包是否真的上传成功（上面的 search 接口能列出组件）。

## 五、随包依赖清单（offline/manifests/）

部署包已经带上从 AI 工作区镜像和桌面 primary-runtime 锁文件提取的真实固定版本清单；`.example` 文件只用于演示格式。

| 清单 | 目标与内容 | 导出命令 |
|---|---|---|
| `workspace-python-py312-linux.txt` | AI 工作区镜像的 Python 依赖（Linux amd64、Python 3.12；来自 `dataops-ai-workspace:final-20261216-rc2-trixie` 的 `pip freeze`，共 56 个精确版本包） | 在 Linux x86_64 且 Python 3.12 的外网机执行：`./offline/export-packages.sh --out seed-workspace --skip-npm --pip-requirements offline/manifests/workspace-python-py312-linux.txt --native` |
| `workspace-npm-globals.txt` | AI 工作区镜像构建时直接安装的 npm 包：pnpm 11.28.5、npm 12.0.2、tsx 4.23.1、playwright 1.57.0、`@sparkelf/dsh-plus` 0.2.9-alpha.288、`@xmanrui/dsh-im` 5.10.0、`@deepseek-ai/dsh-web-search-exa` 0.2.2-rc.1 | `./offline/export-packages.sh --out seed-workspace --npm-list offline/manifests/workspace-npm-globals.txt --skip-pip` |
| `workspace-npm-lock.txt` | 工作区镜像内 DSH 源码与 profile 锁文件的完整 npm 依赖闭包（去重后 2212 个 `name@version`，含传递依赖） | `./offline/export-packages.sh --out seed-workspace-npm --npm-list offline/manifests/workspace-npm-lock.txt --skip-pip` |
| `desktop-primary-runtime-win-x64.txt` | 桌面版 primary-runtime 的 Windows x64 / Python 3.12 Python 依赖（numpy、pandas、Pillow、lxml，以及 python-docx、python-pptx、openpyxl、XlsxWriter、pypdf 等纯 Python 包） | `./offline/export-packages.sh --out seed-desktop --skip-npm --pip-requirements offline/manifests/desktop-primary-runtime-win-x64.txt --platform win_amd64 --python-version 3.12` |
| `desktop-primary-runtime-win-x64.json` | Windows x64 目标 wheel 的精确 URL 与 SHA-256，以及 Node 24.22.3、Python 3.12.14 压缩包哈希（来自 `scripts/primary-runtime/lock.json`） | 用这些 URL 与哈希校验导出的 wheel，并下载 Node/Python 压缩包 |
| `workspace-build-binaries.txt` | 非 npm/非 PyPI 的构建输入：基础镜像、LibreOffice 25.8.7、OfficeCLI 1.0.147、Playwright Chromium、DSH 源码/Plus/vendor tarball、Debian apt 包 | 外网下载后随构建上下文或离线镜像带入内网 |
| `desktop-runtime-binaries.txt` | 桌面 Windows 的 npm/PyPI 之外二进制：ego-lite 安装器 `egoliteSetup.exe`（pin 0.6.4.31，sha256 `fdd3b0ea...`）、Browser Bridge 用的便携 Node 24.22.2、可选 Chrome fallback/@playwright/mcp；ego-lite 自包含，不需要 npm/Python 依赖 | 把 `binaries/egoliteSetup.exe`（包内已带）随桌面安装包携带并校验 SHA-256 |

注意事项：

- AI 工作区镜像在 Debian trixie 上运行 Node 26.13.1 与 Python 3.12；`workspace-python-py312-linux.txt` 导出的是 Linux manylinux wheel，不是 Windows wheel。
- 桌面 Windows 目标使用 `--platform win_amd64 --python-version 3.12`，与 `scripts/primary-runtime/lock.json` 一致。
- 内网重建工作区镜像时，用构建参数 `NPM_CONFIG_REGISTRY=http://<host>:8081/repository/npm-group/` 与 `PIP_INDEX_URL=http://<host>:8081/repository/pypi-group/simple` 指向 Astrum（纯 HTTP 还需 `PIP_TRUSTED_HOST=<host>`）。
- 需要把导出的离线包 payload 也打进部署压缩包时，给 `make-bundle.sh` 传 `--seed-dir <seed>`，它会把 seed 目录复制到包内 `seed/`。

## 六、用 Astrum 托管二进制（raw-hosted）与内网 ego-lite 配置

Astrum 支持用 **raw hosted 仓库**托管任意二进制。`import-packages.sh` 会创建 `raw-hosted`（`writePolicy: ALLOW`、`contentDisposition: ATTACHMENT`），并把 `seed/binaries/` 或包根 `binaries/` 下除校验和/README 外的所有文件上传到 `/downloads/<文件名>`。下载地址为 `http://<host>:8081/repository/raw-hosted/downloads/<文件名>`；匿名下载需要 `--enable-anonymous` 或只读账号/令牌。完整部署包内已带 `binaries/egoliteSetup.exe`、`binaries/Firefox-Latest-Windows-x64.exe` 和 `binaries/DSH-Browser-Bridge-Setup-Windows-x64-v0.2.0.exe`，其他浏览器安装包也可以同样放进 `seed/binaries/` 或包根 `binaries/`。

桌面版 **ego-lite** 浏览器是自包含的 Windows GUI Chromium，**没有 npm 或 Python 依赖**：只需 `egoliteSetup.exe`（本包 pin 0.6.4.31，sha256 `fdd3b0ea6066a8dca609c5f70c35589e3ee686f627614a226f440e44d8b2bbc3`；Windows 10+ x64/arm64；安装需 UAC 确认；首次 onboarding 把 `ego-browser` 注册到 PATH）。Browser Bridge 的 `ego-lite` 模式 Companion 零 npm 依赖，只需要 Node 运行时和 `egoliteSetup.exe`；只有保留可选 `chrome` fallback 时才需要 `@playwright/mcp@0.0.85` 和 Chrome for Testing。

手工上传等价命令（或直接用 `import-packages.sh` 处理 `seed/binaries/egoliteSetup.exe`）：

```shell
curl -u "admin:$ASTRUM_PASSWORD" \
  -F "raw.directory=/downloads" \
  -F "raw.asset1=@egoliteSetup.exe" \
  -F "raw.asset1.filename=egoliteSetup.exe" \
  "http://<host>:8081/service/rest/v1/components?repository=raw-hosted"
curl -u "admin:$ASTRUM_PASSWORD" --upload-file egoliteSetup.exe \
  "http://<host>:8081/repository/raw-hosted/downloads/egoliteSetup.exe"
```

内网 DSH 安装 ego-browser 技能的配置步骤：

1. 把 `egoliteSetup.exe`（以及可选的 Firefox/Chrome 安装包）放到 `seed/binaries/` 并运行 `import-packages.sh`（或按上面的命令手工上传），确认下载地址返回安装包且 SHA-256 一致。
2. Windows 客户端二选一：从 Astrum 下载安装包预先安装并完成 onboarding；或修改 ego-browser 技能的 `scripts/install.ps1`，把 `$SetupUrlX64` 从 `https://cdn.ego.app/setup/windows/x64/egoliteSetup.exe` 改成 `http://<host>:8081/repository/raw-hosted/downloads/egoliteSetup.exe`（`$DownloadPageUrl` 也改为内网地址），再把技能/脚本随安装包下发。安装完成后技能只调用本机 `ego-browser`，不需要外网。
3. 把 ego-browser 技能目录复制到 DSH 技能目录（或通过内网技能中心/插件包安装，如果你们的构建已打包该技能）。验证：`ego-browser nodejs -e "console.log('ego-browser ready')"` 和 `ego-browser skill`。
4. 如使用 Browser Bridge，需要随包携带便携 Node 运行时（独立桥接包是 Node 24.22.2 win-x64，桌面版用 Electron 自带 Node）+ companion 脚本 + `egoliteSetup.exe`；只有保留 `browserKind=chrome` fallback 时才带 Chrome for Testing 和 `@playwright/mcp@0.0.85`。
5. Browser Bridge 发行制品分发：现成的 `DSH-Browser-Bridge-Setup-Windows-x64-v0.2.0.exe` 已经自带 Node 24.22.2、Chrome for Testing 158.0.8127.36 和 `@playwright/mcp@0.0.85`，内网运行不需要 npm registry。用同一个 `raw-hosted` `/downloads/` 上传（`import-packages.sh` 会自动上传包根 `binaries/`），然后把工作区环境变量设为 `DSH_BROWSER_BRIDGE_INSTALLER_URL=http://<host>:8081/repository/raw-hosted/downloads/DSH-Browser-Bridge-Setup-Windows-x64-v0.2.0.exe`（原有的 Nginx `/downloads/` 地址仍可用，二选一）；工作区路由 `GET /api/dsh-skill-center/browser-bridge/installer` 会重定向/流式返回配置的安装包。
