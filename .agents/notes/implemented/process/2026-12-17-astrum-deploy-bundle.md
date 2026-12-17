# Agent Note: Astrum intranet deployment bundle

Status: implemented

English | [中文](2026-12-17-astrum-deploy-bundle.zh.md)

## Problem

The desktop dependency supply decision ([DSH Plus desktop Astrum](../../../../docs/design/dsh-plus-desktop-astrum.md)) requires an operator-runnable, offline-capable deployment bundle for an intranet Astrum Repository: HTTP only, reusing an existing PostgreSQL 16+, with scripts, Compose, a Chinese runbook, image/package export tooling, and the offline linux/amd64 image tar. Operators need to rerun deployment without losing data and seed npm/PyPI packages from a fixed manifest.

## Decision

Add `deploy/astrum/` with `deploy.sh`, `docker-compose.yml`, `.env.example`, `README.zh.md`, `offline/` export/import scripts and examples, and `make-bundle.sh`. `deploy.sh` supports `--host user@host` (SSH) and `--local`, plus `--pg-url`, `--port`, `--data-dir`, and `--image-tar`. It loads the offline image tar or pulls when available, creates the data directory owned by uid/gid 200, checks PostgreSQL via `psql` when installed, runs `docker.io/globalartltd/astrum-repository:latest` with `ASTRUM_DATABASE_URL`, waits for `GET /service/rest/v1/status/writable` HTTP 200, and prints the initial password from `/astrum-data/admin.password`. It keeps an unchanged running container, restarts a stopped one with unchanged settings, and recreates the container when image or settings change; the bind-mounted data directory and PostgreSQL data persist. `docker-compose.yml` defines only the Astrum service against an external PostgreSQL and maps `host.docker.internal` to the host gateway. `offline/export-image.sh` exports the image with docker save or skopeo. `offline/export-packages.sh` exports npm tarballs from a lock file or pinned list and wheels by Python version or `--native` host platform; `offline/import-packages.sh` creates npm/PyPI hosted (`ALLOW`) and group repositories, a raw hosted repository (`raw-hosted`, `ATTACHMENT` disposition), and uploads files through `POST /service/rest/v1/components` with the `npm.asset`, `pypi.asset`, and `raw.asset1`/`raw.directory` fields (`seed/binaries/*` lands under `/downloads/`). Clients read `http://<host>:8081/repository/npm-group/` and `.../pypi-group/simple` through `.npmrc` and `pip.conf`; binary installers read `http://<host>:8081/repository/raw-hosted/downloads/<name>`. `offline/manifests/` carries pinned manifests derived from the deployed AI workspace image (`dataops-ai-workspace:final-20261216-rc2-trixie`: 56 Linux/amd64 Python 3.12 distributions, workspace npm globals, and the 2212-entry DSH source/profile npm closure) and from the desktop primary-runtime lock (Windows x64 Python 3.12 distributions), plus non-npm/non-PyPI build-input lists; the Windows ego-lite installer `binaries/egoliteSetup.exe` (0.6.4.31, sha256 `fdd3b0ea...`) and Firefox installer travel as binary assets because ego-lite is self-contained with no npm/Python dependencies. The runbook explains pointing the ego-browser skill's installer URL at the Astrum raw URL. `make-bundle.sh --seed-dir` optionally packs an exported `seed/` directory.

Astrum 3.2.0 runs its migrations with `search_path` set only to the `astrum` schema. `pg_trgm` must therefore live in schema `astrum`: `deploy.sh` checks the extension's schema, creates it as `CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA astrum` after creating `astrum`, and stops with the `ALTER EXTENSION pg_trgm SET SCHEMA astrum;` remediation when it finds `pg_trgm` in another schema such as `public`, where the content migration otherwise fails with missing operator class `gin_trgm_ops`.

## Alternatives considered

**Bundle a PostgreSQL container in Compose.** Rejected: the design reuses an existing PostgreSQL 16+ and does not introduce a second database.

**Seed packages by copying files into the blob store or running npm/twine on the Astrum host.** Rejected: multipart uploads to the REST components endpoint need only curl on the operator machine, match the format upload specifications (`npm.asset`, `pypi.asset`), and work with hosted repositories whose `writePolicy` is `ALLOW` so re-imports remain idempotent.

**Enable anonymous access automatically during deployment.** Rejected: the client credential model is still pending in the design. `import-packages.sh` enables anonymous read only behind an explicit `--enable-anonymous` flag, and the runbook documents both anonymous and read-only account/token configurations.

## Consequences

Operators get one self-contained `astrum-deploy-bundle-<version>.tar.gz` (about 77 MB with the image) that deploys over SSH or locally, reruns without losing data, and seeds both package formats over HTTP. The bundle is HTTP-only and excludes TLS, reverse-proxy rate limiting, and automatic backups. `--pg-url` must name a database host reachable from inside the Astrum container; same-host PostgreSQL uses `host.docker.internal`, which `deploy.sh` and Compose map through the host gateway. The `pg_trgm` schema check encodes Astrum 3.2.0's observed `search_path` behavior and needs review after an image upgrade.
