# Astrum Offline Preparation and Seeding Guide

English | [中文](README.zh.md)

Intranet hosts cannot access the public Internet, so the Astrum container image and npm/PyPI dependencies must be prepared on a machine with Internet access and carried into the intranet with the deployment bundle. This document covers two things: exporting/importing the image, and exporting npm tarballs and Windows Python wheels and seeding them into Astrum hosted repositories.

The commands below run from `deploy/astrum/` (or the unpacked `astrum-deploy-bundle-<version>/` directory).

## Directories and Roles

| Machine | Task | Script |
|---|---|---|
| External-network machine (with Docker/Internet) | Pull the Astrum image and export a tar | `offline/export-image.sh` (or manual `docker pull` + `docker save`) |
| External-network machine (with npm/python3 + Internet) | Export npm tarballs and win_amd64 wheels from a dependency manifest | `offline/export-packages.sh` |
| Intranet operator machine (can SSH/reach Astrum HTTP) | Upload the seed directory to Astrum hosted repositories | `offline/import-packages.sh` |

## 1. Export the Astrum Image Externally

### Method A: docker (recommended)

```shell
docker pull --platform linux/amd64 docker.io/globalartltd/astrum-repository:latest
docker save -o astrum-repository.tar docker.io/globalartltd/astrum-repository:latest
sha256sum astrum-repository.tar > astrum-repository.tar.sha256
```

Or run the bundled script, which also writes `.sha256` and `image-info.txt`:

```shell
./offline/export-image.sh --output image/astrum-repository.tar
```

### Method B: skopeo (when Docker is unavailable)

```shell
skopeo copy --override-os linux --override-arch amd64 \
  docker://docker.io/globalartltd/astrum-repository:latest \
  docker-archive:astrum-repository.tar:docker.io/globalartltd/astrum-repository:latest
```

Or:

```shell
./offline/export-image.sh --engine skopeo --output image/astrum-repository.tar
```

### Verify and Carry into the Intranet

1. Check the file and checksum:
   ```shell
   ls -lh astrum-repository.tar
   sha256sum -c astrum-repository.tar.sha256
   ```
2. Copy `astrum-repository.tar` to the intranet operator machine (for example into the deployment directory as `image/astrum-repository.tar`). Alternatively build the whole deployment bundle:
   ```shell
   ./make-bundle.sh --version 3.2.0 --image-tar image/astrum-repository.tar
   ```
   The generated `dist/astrum-deploy-bundle-3.2.0.tar.gz` already contains the image tar.
3. Load on the intranet target (`deploy.sh` does this automatically; with docker-compose run it once manually):
   ```shell
   docker load -i image/astrum-repository.tar
   docker image inspect docker.io/globalartltd/astrum-repository:latest --format '{{.Id}}'
   ```

Note: the image is `linux/amd64`; on an ARM host enable Docker's amd64 emulation (`--platform linux/amd64`). `docker load` is safe to re-run and does not remove existing containers or data.

## 2. Export npm / PyPI Packages Externally

Offline dependencies are driven by a **manifest with fixed versions**. Lock dependencies in an external-network project first, then export from the lockfile; all tarballs/wheels go into one seed directory and are uploaded to Astrum by `import-packages.sh`. Real pinned manifests for the AI workspace image build and the desktop primary runtime ship under `offline/manifests/` (section 5); the `.example` files show the format only.

### 2.1 npm tarballs

Option 1 (recommended, complete dependency closure): prepare a project with `package-lock.json` (lockfileVersion 2 or 3), after running `npm install` in that project to generate the lockfile:

```shell
./offline/export-packages.sh --out ./seed \
  --npm-lock ./package-lock.json \
  --skip-pip --platform win_amd64
```

The script extracts each `name@version` from the lockfile's `packages` map and runs `npm pack --pack-destination seed/npm` for each, producing `*.tgz`.

Option 2 (simple list): write a text file with one `name@version` per line (`#` starts a comment, see `npm-packages.txt.example`):

```shell
./offline/export-packages.sh --out ./seed \
  --npm-list ./npm-packages.txt \
  --skip-pip
```

If package downloads need a specific registry, add `--npm-registry https://registry.npmjs.org/`. After export, `seed/npm/` holds the tarballs and `seed/npm/SHA256SUMS` holds their checksums.

### 2.2 Windows Python wheels

Prepare `requirements.txt` (see `requirements.txt.example`) and download per target Python version:

```shell
./offline/export-packages.sh --out ./seed \
  --skip-npm \
  --pip-requirements ./requirements.txt \
  --python-version 3.12 --python-version 3.13 \
  --platform win_amd64
```

The core equivalent command is:

```shell
python3 -m pip download --dest seed/pypi \
  --only-binary=:all: \
  --platform win_amd64 \
  --implementation cp \
  --python-version 3.12 --abi cp312 \
  -r requirements.txt
```

Key points:

- The desktop target is Windows (`--platform win_amd64`) and Python 3.x; pass `--python-version` repeatedly to export several versions (3.11/3.12/3.13, etc.).
- Binary wheels only, no sdists (source distributions): `--only-binary=:all:` forces pip to select `win_amd64` or pure-Python (`py3-none-any`) wheels; if a package has only an sdist the script fails, so find a platform wheel or adjust the version.
- Pure-Python packages (`*-py3-none-any.whl`) are shared across Python versions; rerunning skips files pip already downloaded.
- The output directory contains `pypi/SHA256SUMS` and `MANIFEST.txt` (target platform, Python versions, package counts, failures).

### 2.3 Combined Export

Export npm and Python in one run:

```shell
./offline/export-packages.sh --out ./seed \
  --npm-lock ./package-lock.json \
  --pip-requirements ./requirements.txt \
  --python-version 3.12 --python-version 3.13 \
  --platform win_amd64
```

The resulting `seed/` layout:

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

Copy the entire `seed/` directory to the intranet operator machine (it only needs HTTP connectivity to Astrum; no direct Astrum access from the external machine is required).

## 3. Seed Packages into Astrum (Intranet)

Once Astrum is deployed and ready per `README.md` (`GET /service/rest/v1/status/writable` returns 200), run on the intranet operator machine:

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

What the script does (all through Astrum's official REST API, safe to re-run):

1. Checks that Astrum is ready;
2. Ensures these repositories exist (existing ones are left unchanged):
   - `npm-hosted`, `npm-group` (group member: `npm-hosted`)
   - `pypi-hosted`, `pypi-group` (group member: `pypi-hosted`)
   - hosted repositories use `writePolicy: ALLOW`, so re-importing the same version overwrites instead of conflicting;
3. For each `seed/npm/*.tgz`, calls `POST /service/rest/v1/components?repository=npm-hosted` (multipart field `npm.asset`);
4. For each `seed/pypi/*.whl`, calls `POST /service/rest/v1/components?repository=pypi-hosted` (multipart field `pypi.asset`);
5. With `--enable-anonymous`, calls `PUT /service/rest/v1/security/anonymous` to enable anonymous read (the `as-anonymous` role has browse/read/search only, no upload or modification).

### Manual curl Equivalents (fallback when scripts are unavailable)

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

After upload the hosted repositories are readable directly; pointing clients at `npm-group` / `pypi-group` is recommended so client URLs stay unchanged if proxies are added in front later.

## 4. Point Clients at Intranet Astrum (HTTP)

Read addresses (HTTP only):

- npm: `http://<host>:8081/repository/npm-group/`
- PyPI: `http://<host>:8081/repository/pypi-group/simple`

### Method A: Enable Anonymous Read (zero client configuration; intranet read-only)

Enable under **Settings → Security → Anonymous Access**, or pass `--enable-anonymous` when importing.

npm client `.npmrc` (project root or `~/.npmrc`):

```ini
registry=http://<host>:8081/repository/npm-group/
```

pip client `pip.conf` (Windows: `%APPDATA%\pip\pip.ini`; Linux/macOS: `~/.config/pip/pip.conf` or `/etc/pip.conf`):

```ini
[global]
index-url = http://<host>:8081/repository/pypi-group/simple
trusted-host = <host>
```

`trusted-host` allows the plain-HTTP index (otherwise pip may ignore the non-HTTPS index or warn).

### Method B: Read-Only Account / Access Token (when auditing or limiting anonymous access is required)

Create a local read-only user in the Astrum UI (role `as-anonymous`, which only has browse/read/search and cannot upload or modify), or use an administrator Access Token. Then:

npm `.npmrc` (first ensure **Settings → Security → Realms → npm Bearer Token Realm** is enabled for access tokens; use `_auth` for username/password):

```ini
registry=http://<host>:8081/repository/npm-group/
//<host>:8081/repository/npm-group/:_authToken=<access token or npm login token>
```

For username/password instead of a token, use `//<host>:8081/repository/npm-group/:_auth=<base64(user:password)>`.

pip configuration (replace `<user>`/`<password>` with the read-only user or `admin` and an access token; URL-encode special characters):

```ini
[global]
index-url = http://<user>:<password>@<host>:8081/repository/pypi-group/simple
trusted-host = <host>
```

Note: this setup is HTTP-only with no TLS, so passwords/tokens travel in plaintext; use it only on a controlled intranet and do not use the administrator password on clients.

### Verify Clients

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

If clients return 401, anonymous access is off and no credentials were sent; if 404, check the repository name and confirm the package was uploaded (the search endpoints above list components).

## 5. Bundled Dependency Manifests (offline/manifests/)

The deployment bundle carries real pinned manifests extracted from the AI workspace image and the desktop primary-runtime lock; the `.example` files are format samples only.

| Manifest | Target and contents | Export command |
|---|---|---|
| `workspace-python-py312-linux.txt` | AI workspace image Python dependencies (Linux amd64, Python 3.12; 56 exact distributions from `pip freeze` of `dataops-ai-workspace:final-20261216-rc2-trixie`) | on a Linux x86_64 host with Python 3.12: `./offline/export-packages.sh --out seed-workspace --skip-npm --pip-requirements offline/manifests/workspace-python-py312-linux.txt --native` |
| `workspace-npm-globals.txt` | npm packages installed directly by the AI workspace image build: pnpm 11.28.5, npm 12.0.2, tsx 4.23.1, playwright 1.57.0, `@sparkelf/dsh-plus` 0.2.9-alpha.288, `@xmanrui/dsh-im` 5.10.0, `@deepseek-ai/dsh-web-search-exa` 0.2.2-rc.1 | `./offline/export-packages.sh --out seed-workspace --npm-list offline/manifests/workspace-npm-globals.txt --skip-pip` |
| `workspace-npm-lock.txt` | complete npm closure of the DSH source and profile lockfiles inside the workspace image (2212 unique `name@version` entries including transitive dependencies) | `./offline/export-packages.sh --out seed-workspace-npm --npm-list offline/manifests/workspace-npm-lock.txt --skip-pip` |
| `desktop-primary-runtime-win-x64.txt` | desktop primary-runtime Python distributions for Windows x64 / Python 3.12 (numpy, pandas, Pillow, lxml and pure-Python packages such as python-docx, python-pptx, openpyxl, XlsxWriter, pypdf) | `./offline/export-packages.sh --out seed-desktop --skip-npm --pip-requirements offline/manifests/desktop-primary-runtime-win-x64.txt --platform win_amd64 --python-version 3.12` |
| `desktop-primary-runtime-win-x64.json` | exact wheel URLs and SHA-256 hashes for the Windows x64 target plus Node 24.22.3 and Python 3.12.14 archive hashes (from `scripts/primary-runtime/lock.json`) | verify exported wheels and fetch the Node/Python archives with these URLs and hashes |
| `workspace-build-binaries.txt` | non-npm/non-PyPI build inputs: base images, LibreOffice 25.8.7, OfficeCLI 1.0.147, Playwright Chromium, DSH source/Plus/vendor tarballs, Debian apt packages | fetch externally and bring in with the build context or offline image tar |
| `desktop-runtime-binaries.txt` | Windows desktop binaries outside npm/PyPI: ego-lite installer `egoliteSetup.exe` (0.6.4.31 pinned, sha256 `fdd3b0ea...`), portable Node 24.22.2 for Browser Bridge, optional Chrome fallback/@playwright/mcp; ego-lite is self-contained and needs no npm/Python dependencies | ship `binaries/egoliteSetup.exe` (included in the bundle when present) with the desktop installer; verify its SHA-256 |

Notes:

- The AI workspace image runs Node 26.13.1 and Python 3.12 on Debian trixie; the wheels from `workspace-python-py312-linux.txt` are Linux manylinux wheels, not Windows wheels.
- Desktop Windows targets use `--platform win_amd64 --python-version 3.12`, matching `scripts/primary-runtime/lock.json`.
- Point intranet workspace image builds at Astrum with the build arguments `NPM_CONFIG_REGISTRY=http://<host>:8081/repository/npm-group/` and `PIP_INDEX_URL=http://<host>:8081/repository/pypi-group/simple` (plus `PIP_TRUSTED_HOST=<host>` for plain HTTP).
- To include exported payloads in the deployment archive, pass `--seed-dir <seed>` to `make-bundle.sh`; it copies the seed directory into the bundle as `seed/`.

## 6. Hosting Binaries (raw-hosted) and Intranet ego-lite Setup

Astrum can host arbitrary binaries through a **raw hosted repository**. `import-packages.sh` creates `raw-hosted` (`writePolicy: ALLOW`, `contentDisposition: ATTACHMENT`) and uploads every regular file under `seed/binaries/` or the bundle-root `binaries/` directory (other than checksum/README files) to `/downloads/<filename>`. The download URL is `http://<host>:8081/repository/raw-hosted/downloads/<filename>`; anonymous read requires `--enable-anonymous` or a read-only account/token. The complete deployment bundle includes `binaries/egoliteSetup.exe`, `binaries/Firefox-Latest-Windows-x64.exe` and `binaries/DSH-Browser-Bridge-Setup-Windows-x64-v0.2.0.exe` (and can carry other browser installers the same way).

The desktop **ego-lite** browser is self-contained and has **no npm or Python dependencies**: it is a signed Windows GUI Chromium installer, shipped as `egoliteSetup.exe` (0.6.4.31 pinned in this bundle, sha256 `fdd3b0ea6066a8dca609c5f70c35589e3ee686f627614a226f440e44d8b2bbc3`; Windows 10+ x64/arm64; UAC confirmation; onboarding registers `ego-browser` on PATH). In Browser Bridge `ego-lite` mode the Companion has zero npm dependencies and only needs a Node runtime plus `egoliteSetup.exe`; `@playwright/mcp@0.0.85` and Chrome for Testing are only needed if the optional `chrome` fallback is kept.

Manual upload equivalent (or use `import-packages.sh` with `seed/binaries/egoliteSetup.exe`):

```shell
curl -u "admin:$ASTRUM_PASSWORD" \
  -F "raw.directory=/downloads" \
  -F "raw.asset1=@egoliteSetup.exe" \
  -F "raw.asset1.filename=egoliteSetup.exe" \
  "http://<host>:8081/service/rest/v1/components?repository=raw-hosted"
curl -u "admin:$ASTRUM_PASSWORD" --upload-file egoliteSetup.exe \
  "http://<host>:8081/repository/raw-hosted/downloads/egoliteSetup.exe"
```

Configuring intranet DSH to install the ego-browser skill:

1. Put `egoliteSetup.exe` (and optional Firefox/Chrome installers) in `seed/binaries/` and run `import-packages.sh` (or upload manually as above). Confirm the download URL returns the installer and its SHA-256 matches.
2. On each Windows client, either preinstall ego-lite by downloading the installer from Astrum and completing onboarding, or patch the ego-browser skill's `scripts/install.ps1`: change `$SetupUrlX64` from `https://cdn.ego.app/setup/windows/x64/egoliteSetup.exe` to `http://<host>:8081/repository/raw-hosted/downloads/egoliteSetup.exe` (and `$DownloadPageUrl` to the intranet URL), then distribute the skill/script with the installer. After installation the skill only invokes the local `ego-browser` command; it needs no external network.
3. Copy the ego-browser skill directory into the DSH skills directory (or install it through the intranet skill center/plugin package if your build packages it). Verify with `ego-browser nodejs -e "console.log('ego-browser ready')"` and `ego-browser skill`.
4. If the Browser Bridge is used, ship the portable Node runtime (Node 24.22.2 win-x64 for the standalone bridge, or Electron's bundled Node for Desktop) together with the companion scripts and `egoliteSetup.exe`; keep Chrome for Testing and `@playwright/mcp@0.0.85` only when `browserKind=chrome` fallback is required.
5. Browser Bridge release artifact distribution: the prebuilt `DSH-Browser-Bridge-Setup-Windows-x64-v0.2.0.exe` already bundles Node 24.22.2, Chrome for Testing 158.0.8127.36 and `@playwright/mcp@0.0.85`, so the intranet runtime needs no npm registry. Upload it through the same `raw-hosted` `/downloads/` path (done automatically by `import-packages.sh` from bundle-root `binaries/`), then set the workspace environment `DSH_BROWSER_BRIDGE_INSTALLER_URL=http://<host>:8081/repository/raw-hosted/downloads/DSH-Browser-Bridge-Setup-Windows-x64-v0.2.0.exe` (the existing Nginx `/downloads/` URL remains an alternative; choose one). The workspace route `GET /api/dsh-skill-center/browser-bridge/installer` redirects/streams the configured installer.
