# DSH Plus desktop dependency supply: installer builder + intranet Astrum

English | [中文](dsh-plus-desktop-astrum.zh.md)

- Date: 2026-12-17. Status: design.

## Goal

The desktop DSH Plus lacks the execution dependencies the 万相 container ships. Give desktop users a self-hosted intranet Astrum Repository (Rust, npm + PyPI proxy/hosted) and an installer that downloads/installs dependencies after installation, with progress in the sidebar.

## Decisions

- Package store: **Astrum Repository** (Rust, MIT) on an intranet host. HTTP only (no TLS) per deployment choice.
- Database: **reuse the existing PostgreSQL** (16+); no new PG per deployment.
- Binaries imagery: Astrum images and required binaries are copied from the external network into the intranet (no online pull at install time).
- Offline seeding: Astrum's npm/PyPI proxies are fed by a dependency manifest with pinned versions/hashes; tarballs/wheels are exported outside and loaded into Astrum hosted repositories.
- Desktop target: **Windows**, Node 24, Python 3.x (latest supported).
- Concurrency/rate limits: Astrum behind nginx (or its own limits if available): per-IP/user rate limit, bandwidth cap, upload/cache quotas.

## Components

1. **Installer builder** (intranet, operator): inputs Astrum URL + credentials (kept as a credential reference, not plaintext), dependency manifest, runtime versions; outputs a distributable installer. Must be reproducible and record manifest versions/hashes.
2. **Deployment bundle** (zip: scripts + deps): operator runs a script that SSHes to a target host and deploys Astrum (config, DB schema `astrum`, pg_trgm, admin password printed once) idempotently; includes off-line docker images/archives and the seed manifest.
3. **Installer (Windows)**: after install, completes asynchronously: starts dependency download/install (npm/PyPI/runtime + binaries such as ripgrep, ffmpeg) with resume, retry, skip, verification. Sidebar bottom-left shows step/progress; clicking opens details (log).
4. **Astrum seeding**: export npm tarballs / PyPI wheels (win_amd64, matching Python) + Node 24 / Python installers from outside; load into Astrum hosted repos; Windows clients point npm/pip to the Astrum HTTP endpoints.

## Open items

- Astrum role/user per desktop user, or one read-only token; credential storage in Windows Credential Manager.
- Rate-limit configuration (verify Astrum native capability; fallback nginx).
- Dependency manifest ownership + update procedure; cache pruning/quota.
- Silent/offline mode when the Astrum host is unreachable.
- Upgrade/backup of Astrum (PG dump + blob), rollback.
