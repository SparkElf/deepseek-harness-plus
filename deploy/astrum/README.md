# Astrum Intranet Deployment Bundle

English | [中文](README.zh.md)

This bundle deploys **Astrum Repository** (a Rust package repository server for npm and PyPI hosted repositories/proxies) on an intranet host so desktop clients and intranet build machines can download dependencies. Decisions baked into this kit:

- **HTTP only**, with no TLS configuration.
- **Reuses an existing PostgreSQL 16+**; no new PostgreSQL container is started.
- The Astrum image and dependency packages are prepared on an external-network machine and carried into the intranet (offline deployment).
- The server listens on container port `8081`; state lives in the host directory passed as `--data-dir` (default `/data/astrum`), mounted at `/astrum-data` in the container.
- On first start Astrum creates the `astrum` schema, runs database migrations, and creates the `pg_trgm` extension; the first administrator password is written to `/astrum-data/admin.password`.

## Bundle Contents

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

## 1. Preparation (Pre-Deployment Checklist)

| Item | Requirement | How to confirm |
|---|---|---|
| Target host | Linux x86_64, reachable over SSH | `ssh user@<host> uname -m` prints `x86_64` |
| Docker | Target host has `docker` and the SSH user may run it (root or docker group) | `ssh user@<host> docker version` |
| Port | Target host port `8081` (or `--port`) is free and the intranet firewall allows clients | `ssh user@<host> ss -ltnp \| grep 8081` |
| Existing PostgreSQL | PostgreSQL 16 or newer reachable from the target host (container network) | Test with `psql` or a database client on the target host |
| Database role | A database and login role exist; the role owns the database (or can create schemas/tables and `pg_trgm`). Astrum stores tables in schema `astrum` | See "Prepare the database" below |
| Data directory | Enough disk space (image ~300 MB plus cache data); the directory must be owned by `uid:gid 200:200` | `deploy.sh` creates/chowns it; for manual deployment see below |
| Operator machine | Has `bash`, `ssh`, `sha256sum` (or `shasum`); with `--local` also `docker` and `curl` | `command -v bash ssh sha256sum` |
| Clients | Intranet clients can reach `http://<host>:8081`; npm/pip configured per section 6 | `curl http://<host>:8081/service/rest/v1/status` |

### Prepare the Database (run once on the existing PostgreSQL)

Connect as a database administrator and create a dedicated role and database (skip if they already exist):

```sql
CREATE ROLE astrum LOGIN PASSWORD 'change-me';
CREATE DATABASE astrum OWNER astrum ENCODING 'UTF8' TEMPLATE template0;
\c astrum
CREATE SCHEMA IF NOT EXISTS astrum AUTHORIZATION astrum;
CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA astrum;
```

- Replace `change-me` with a strong password. Characters such as `@`, `:`, `/`, `#`, `?`, and `%` must be URL-encoded in `--pg-url` (for example `@` becomes `%40`).
- On first start Astrum creates schema `astrum` and creates `pg_trgm` inside the `astrum` schema (the migration connection's `search_path` contains only `astrum`); the SQL above merely verifies permissions early so container startup cannot fail on database privileges. When `psql` exists on the target, `deploy.sh` performs the same checks and creation.
- **Important**: `pg_trgm` must live in schema `astrum`. If a shared PostgreSQL already has `pg_trgm` in schema `public`, Astrum migrations fail with `operator class "gin_trgm_ops" does not exist for access method "gin"`. Have the DBA confirm that other applications do not depend on `public`'s `pg_trgm` and run `ALTER EXTENSION pg_trgm SET SCHEMA astrum;`, or give Astrum its own database.
- The connection URL looks like `postgres://astrum:password@db.internal:5432/astrum`.
- **Note**: the database hostname in `--pg-url` is resolved **inside the Astrum container**. If PostgreSQL runs on the same host as Astrum, do not write `127.0.0.1` (inside the container that is the container itself); use `host.docker.internal` (both `deploy.sh` and Compose map `host.docker.internal:host-gateway`). For a separate database server, use its intranet IP or hostname.
- The database role must be allowed to create tables in schema `astrum`. The simplest setup is for the `astrum` role to own the `astrum` database (`OWNER astrum`), which matches Astrum's official requirement.

## 2. Prepare the Image and Packages on an External-Network Machine

The intranet cannot reach the public Internet. Prepare the image and npm/PyPI packages first, then copy them into the intranet. Detailed commands are in [offline/README.md](offline/README.md).

### 1. Export the Image Externally

On a machine with Internet access and Docker:

```shell
docker pull --platform linux/amd64 docker.io/globalartltd/astrum-repository:latest
docker save -o astrum-repository.tar docker.io/globalartltd/astrum-repository:latest
sha256sum astrum-repository.tar > astrum-repository.tar.sha256
```

Without Docker, use the equivalent `skopeo` command:

```shell
skopeo copy --override-os linux --override-arch amd64 \
  docker://docker.io/globalartltd/astrum-repository:latest \
  docker-archive:astrum-repository.tar:docker.io/globalartltd/astrum-repository:latest
```

Or run the bundled script (produces the tar, `.sha256`, and `image-info.txt`):

```shell
./offline/export-image.sh --output image/astrum-repository.tar
```

### 2. Export npm / PyPI Packages Externally (optional, needed for desktop dependencies)

Skip this step if only the repository service is needed for now.

- npm: prepare a project directory with `package-lock.json` (recommended), or a plain list with one `name@version` per line (see `offline/npm-packages.txt.example`).
- Python: prepare `requirements.txt` (see `offline/requirements.txt.example`) and export wheels for Windows (`win_amd64`) and each supported Python 3.x version.
- Real pinned manifests for the AI workspace image build and the desktop primary runtime are bundled in `offline/manifests/`; see `offline/README.md` section 5.
- Binary installers (ego-lite, Firefox, Browser Bridge Setup) are uploaded by `import-packages.sh` from `seed/binaries/` or bundle-root `binaries/` to `raw-hosted` under `/downloads/`, e.g. `http://<host>:8081/repository/raw-hosted/downloads/egoliteSetup.exe`; ego-lite has no npm/Python dependencies. See `offline/README.md` section 6 for intranet DSH ego-browser skill setup and the `DSH_BROWSER_BRIDGE_INSTALLER_URL` option.

Export both in one command:

```shell
./offline/export-packages.sh --out ./seed \
  --npm-lock ./package-lock.json \
  --pip-requirements ./requirements.txt \
  --python-version 3.12 --python-version 3.13 \
  --platform win_amd64
```

The output `seed/` directory contains `npm/*.tgz`, `pypi/*.whl`, and per-directory `SHA256SUMS`. Notes:

- Python uses `pip download --only-binary=:all: --platform win_amd64 ...` and exports binary wheels only. If a package ships neither a `win_amd64` wheel nor a pure-Python wheel, the script fails; pick another version or prepare the wheel beforehand instead of carrying sdists that require compilation.
- npm with `--npm-lock` exports the complete dependency closure (including transitive dependencies); `--npm-list` exports only the listed packages.

### 3. Build the Bundle Archive (optional)

If the bundle was not built yet, run from `deploy/astrum`:

```shell
./make-bundle.sh --version 3.2.0 --image-tar image/astrum-repository.tar
```

This produces `dist/astrum-deploy-bundle-3.2.0.tar.gz` plus its `.sha256` file, containing the scripts, Compose file, documentation, and image tar. The version string may be customized (letters, digits, dots, underscores, hyphens).

## 3. Copy into the Intranet

Copy these into the intranet operator machine (which can SSH to the target or is the target itself):

1. The bundle archive `astrum-deploy-bundle-<version>.tar.gz` (or the entire `deploy/astrum/` directory);
2. If the archive has no image: the separate `astrum-repository.tar` (place in `image/` or pass it via `--image-tar`);
3. For seeding packages: the externally exported `seed/` directory.

Verify and unpack on the intranet operator machine:

```shell
sha256sum -c astrum-deploy-bundle-3.2.0.tar.gz.sha256
tar -xzf astrum-deploy-bundle-3.2.0.tar.gz
cd astrum-deploy-bundle-3.2.0
```

## 4. Run the Deployment

Choose one method; do not manage the same container name `astrum` with both.

### Option A: `deploy.sh` (recommended; SSH or local)

The script performs these steps in order:

1. If needed, streams the local image tar over SSH and runs `docker load` on the target (skips loading when the same tar is already loaded; without a tar it tries `docker pull`, which requires external network);
2. Creates the data directory (default `/data/astrum`) and sets its owner to `200:200` (the astrum user inside the container);
3. When `psql` exists on the target, checks database connectivity and checks/creates `pg_trgm` and schema `astrum`; without `psql` it skips prechecks and lets Astrum migrate on first start;
4. Creates and runs container `astrum` (`docker.io/globalartltd/astrum-repository:latest`, data directory mounted, `ASTRUM_DATABASE_URL` environment variable, port mapping `<port>:8081`); keeps an existing running container with matching configuration instead of recreating it;
5. Polls `GET /service/rest/v1/status/writable` until HTTP 200 (up to 180 seconds by default); on failure prints the tail of container logs;
6. After health passes, reads and prints the initial `admin` password from `/astrum-data/admin.password` (if already changed, that file is absent and the script tells you to use the saved password).

#### SSH Remote Deployment (run from the operator machine)

```shell
./deploy.sh \
  --host user@10.0.0.20 \
  --pg-url 'postgres://astrum:change-me@db.internal:5432/astrum' \
  --port 8081 \
  --data-dir /data/astrum \
  --image-tar ./image/astrum-repository.tar
```

- `--host`: SSH target (`user@host`); the user must be able to run `docker` and create/write the data directory parent. A root or sudo-capable deployment account is recommended (the script tries `chown`, and uses `sudo -n chown` for non-root users when available).
- `--pg-url`: connection URL for the existing PostgreSQL. Quote it in single quotes so shell interpretation cannot touch password characters.
- `--port`: public HTTP port, default `8081`. Docker binds it on all interfaces; restrict access with a firewall.
- `--data-dir`: target host data directory, default `/data/astrum`.
- `--image-tar`: path to the image tar on the local operator machine (streamed over SSH to `docker load`). When omitted, `./image/astrum-repository.tar` is used if present; if the target already has the image, no tar is needed.

#### Local Deployment (on the target host; `--local`)

```shell
./deploy.sh --local \
  --pg-url 'postgres://astrum:change-me@host.docker.internal:5432/astrum' \
  --port 8081 \
  --data-dir /data/astrum \
  --image-tar ./image/astrum-repository.tar
```

With `--local` the script runs the deployment locally without SSH; it requires local `docker`, `curl` (or `wget`), and optionally `psql`.

#### Re-running / Upgrading

- **Re-run**: invoke the same command again. The data directory and PostgreSQL data persist; `docker load` is skipped when the image tar SHA-256 is unchanged; a running container with matching configuration is kept; `/astrum-data/admin.password` exists only before the first password change.
- **Upgrade the image**: export a new tar externally, copy it in, and run `deploy.sh` again with the new `--image-tar`. When the image ID or tar checksum changes, the script recreates the container (`docker rm -f` then `docker run`) while keeping the data directory and PostgreSQL. Astrum runs migrations on startup (forward-only); back up PostgreSQL and the data directory before upgrading.
- Changing the port, data directory, or `--pg-url` also recreates the container; data is preserved.

### Option B: docker-compose (reusing external PostgreSQL)

Prepare `.env` in the unpacked directory:

```shell
cp .env.example .env
# Edit .env: at minimum set ASTRUM_DATABASE_URL; adjust ASTRUM_PORT / ASTRUM_DATA_DIR as needed
```

Prepare the data directory (the container runs as uid/gid 200):

```shell
sudo mkdir -p /data/astrum
sudo chown 200:200 /data/astrum
```

Load the image and start:

```shell
docker load -i image/astrum-repository.tar
docker compose up -d
```

Notes:

- `docker-compose.yml` intentionally defines **no PostgreSQL service**; it only defines the `astrum` service, connecting to an existing PostgreSQL 16+ via `ASTRUM_DATABASE_URL`.
- Compose maps host `${ASTRUM_PORT:-8081}` to container `8081`; HTTP only, no TLS.
- Show the initial administrator password:
  ```shell
  docker compose exec astrum cat /astrum-data/admin.password
  ```
- Status and logs:
  ```shell
  docker compose ps
  docker compose logs --tail 100 astrum
  ```
- Compose has no `psql` precheck; prepare `pg_trgm` and schema `astrum` with the SQL above, or confirm migration success in logs after the first start. Astrum tries to create the extension and schema on first start itself.
- Stop without deleting data: `docker compose down` (do not add `-v`).

## 5. Verification

Check each item after deployment:

| Check | Command | Expected |
|---|---|---|
| Container is running | `docker ps --filter name=^/astrum$` | `Up`, port mapping `0.0.0.0:8081->8081/tcp` |
| Readiness status (database available) | `curl -i http://<host>:8081/service/rest/v1/status` | HTTP 200 |
| Writable status (health check endpoint) | `curl -i http://<host>:8081/service/rest/v1/status/writable` | HTTP 200 |
| In-process check | `docker exec astrum astrum check` | exit code 0 |
| Administrator password file | `docker exec astrum test -f /astrum-data/admin.password && echo present` | prints `present` before first password change; gone after changing password in UI |
| First-run setup page | Open `http://<host>:8081`, sign in as `admin` with the printed password | "Set up Astrum Repository" asks for a new password; choose anonymous access and repositories as needed |
| Data on disk | `ls -la /data/astrum` | `admin.password` (before change), `blobs/`, `etc/`, etc. |
| Database tables | On PostgreSQL: `\dt astrum.*` or `SELECT count(*) FROM information_schema.tables WHERE table_schema='astrum';` | tables created (count > 0) |
| Extension | `psql "$ASTRUM_DATABASE_URL" -Atc "SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='pg_trgm'"` | prints `astrum` |

Logs: `docker logs --tail 100 astrum` (or `docker compose logs --tail 100 astrum`).

### Seeding Verification (after importing offline packages)

After running `offline/import-packages.sh` on the intranet operator machine (see [offline/README.md](offline/README.md)):

```shell
# Confirm repositories exist
curl -s -u admin:$ASTRUM_PASSWORD http://<host>:8081/service/rest/v1/repositories

# Confirm uploaded components are searchable
curl -s "http://<host>:8081/service/rest/v1/search?repository=npm-hosted" | head -c 1000
curl -s "http://<host>:8081/service/rest/v1/search?repository=pypi-hosted" | head -c 1000
```

With anonymous read enabled (or credentials configured), verify with real clients:

```shell
npm view <package> version --registry=http://<host>:8081/repository/npm-group/
pip download --no-deps --index-url http://<host>:8081/repository/pypi-group/simple \
  --trusted-host <host> -d /tmp/pypi-check <package>
```

## 6. Client Configuration

The common base address is `http://<host>:8081`; **HTTP only**.

### 1. npm

Point clients at the group repository: `http://<host>:8081/repository/npm-group/`.

Add to project `.npmrc` (or `~/.npmrc`):

```ini
registry=http://<host>:8081/repository/npm-group/
```

- If anonymous access is enabled, the line above is all that is needed.
- Otherwise credentials are required. Create a read-only local user (role `as-anonymous`, which only grants browse/read/search), use an access token, and enable `npm Bearer Token Realm` under **Settings → Security → Realms**:
  ```ini
  registry=http://<host>:8081/repository/npm-group/
  //<host>:8081/repository/npm-group/:_authToken=<access token>
  ```
  If using username/password instead of a token (do not distribute the admin password to clients):
  ```ini
  //<host>:8081/repository/npm-group/:_auth=<base64(user:password)>
  ```

### 2. pip

`pip.conf` locations: `%APPDATA%\pip\pip.ini` on Windows; `~/.config/pip/pip.conf` or `/etc/pip.conf` on Linux/macOS. Contents:

```ini
[global]
index-url = http://<host>:8081/repository/pypi-group/simple
trusted-host = <host>
```

- `trusted-host` is required for plain HTTP; otherwise pip may refuse or ignore the index.
- No credentials are needed when anonymous access is enabled.
- Without anonymous access, embed the read-only user/token in the URL (URL-encode special characters):
  ```ini
  index-url = http://<user>:<password>@<host>:8081/repository/pypi-group/simple
  ```
  Prefer an Astrum access token as `<password>`; do not use the admin password.

> Security reminder: HTTP has no TLS, so credentials travel in plaintext. This bundle intentionally provides HTTP only; restrict port 8081 to the trusted intranet, or add an intranet reverse proxy/gateway later if TLS is required (this bundle does not include nginx rate limiting). Per-user accounts vs. shared read-only tokens remain an open design decision; this bundle supports both.

### 3. Publishing/Uploading by Operators

Normally performed by `offline/import-packages.sh`. Manual alternatives:

- npm: `npm publish --registry=http://<host>:8081/repository/npm-hosted/` (requires `npm Bearer Token Realm`) or the multipart curl request shown in `offline/README.md`;
- PyPI: `twine upload --repository-url http://<host>:8081/repository/pypi-hosted/ -u admin -p "$ASTRUM_PASSWORD" dist/*`;
- Direct upload endpoint: `POST /service/rest/v1/components?repository=npm-hosted` (field `npm.asset`) or `repository=pypi-hosted` (field `pypi.asset`).

## 7. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Script reports `psql 无法连接 --pg-url` (cannot connect) | Check host/port/database/user/password and `pg_hba.conf`; URL-encode special characters (`@` → `%40`). Confirm the target host/container can reach the database. |
| Script cannot create `pg_trgm` | The database role lacks permission. Ask the DBA to run `CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA astrum;`, or make the role the owner of the `astrum` database, then retry. |
| Script cannot create schema `astrum` | The role lacks CREATE permission on the database; ask the owner to run `CREATE SCHEMA astrum AUTHORIZATION astrum;` or set the database owner to the role. |
| Container stays unhealthy and logs mention data directory permissions | The data directory must be owned by uid/gid `200:200` (the container's astrum user). Run `sudo chown 200:200 /data/astrum` and rerun; when SELinux is Enforcing the script adds `:Z` to the mount automatically. |
| Port already in use | Use another `--port` (and update firewall/client URLs), or stop the process using 8081. |
| Target host has no `psql` | Deployment still works; prechecks are skipped and Astrum's startup migration tries to create `pg_trgm`. If migration reports insufficient extension privileges, have the DBA run the SQL above and rerun. |
| Container log shows `operator class "gin_trgm_ops" does not exist` / script says pg_trgm is in another schema | Astrum migrations use `search_path` containing only `astrum`, while `pg_trgm` lives in `public` or another schema. Ask the DBA to run `ALTER EXTENSION pg_trgm SET SCHEMA astrum;` (after checking other applications do not rely on `public` pg_trgm), then rerun; or use a dedicated database for Astrum. |
| Container logs `pool timed out` or cannot reach PostgreSQL while `psql` works on the host | The host in `--pg-url` must be reachable from inside the container: use `host.docker.internal` for same-host PostgreSQL (host-gateway is configured by the script/compose), use the intranet IP/hostname for remote PG, and check `pg_hba.conf` allows the container network. |
| First password file is missing | The password was already changed earlier (the file is removed after the change). Use the saved password; to reset, follow Astrum's administrator recovery documentation. |
| `docker load` or `docker run` permission denied | The SSH user is not in the docker group/has no root. Use a sudo/root account or add the user to the docker group and reconnect. |
| Web UI unreachable or 401 | Use `http://<host>:8081` (not https); check firewall rules; sign in as `admin` with the initial password; configure client credentials per section 6 if anonymous access is off. |
| Client download returns 404 | Confirm the package was imported: `curl -s "http://<host>:8081/service/rest/v1/search?repository=npm-hosted"` / `pypi-hosted`; default group names are `npm-group` and `pypi-group`. |
| Database password contains `@`, `:`, `#`, etc. | URL-encode it in the connection URL and quote the whole URL in single quotes in the shell. |

## 8. Backup, Upgrade, and Scope Boundaries

- **State location**: metadata in PostgreSQL plus the host data directory (default `/data/astrum`, mounted at `/astrum-data`, containing blob storage, `etc/secrets.key`, `admin.password`, logs). Back up both PostgreSQL (`pg_dump`) and the data directory; `secrets.key` must be backed up with the database, otherwise sealed secrets cannot be decrypted.
- **Upgrade**: export a new image tar externally → copy in → rerun `deploy.sh --image-tar ...` (or `docker load` then `docker compose up -d`). Astrum migrations are forward-only; back up before upgrading.
- **Scope boundaries**: this bundle provides HTTP-only deployment of a single Astrum container reusing an existing PostgreSQL 16+, plus offline package seeding. It does not include TLS certificates, nginx/reverse-proxy rate limiting, scheduled backups, or monitoring alerts. The client authorization model (per-user accounts vs. shared read-only tokens) remains open per the design; confirm with the administrator before rollout.
- For detailed Astrum configuration (repositories, roles, access tokens, proxies, backups), see the Astrum documentation site or the `docs/` directory in the Astrum source repository.
