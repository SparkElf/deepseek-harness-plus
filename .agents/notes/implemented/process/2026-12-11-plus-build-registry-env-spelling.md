# Agent Note: Plus build registry override exports both pnpm env spellings

Status: implemented

English | [中文](2026-12-11-plus-build-registry-env-spelling.zh.md)

## Problem

`dsh-plus-build`, `build-personal-release.sh`, and `dsh-plus-mirror` export `DSH_PLUS_REGISTRY` (default `https://registry.npmmirror.com`) as `npm_config_registry` and rely on that export to steer every `pnpm install` in a release build. The repository pins pnpm 11.28.5, which reads settings from `PNPM_CONFIG_*` environment variables and ignores `npm_config_registry`. Measured against a local registry that logs requests and answers 404: with only `npm_config_registry` set, `pnpm config get registry` returns the user `~/.npmrc` value, and installs resolve from there without requesting the override registry. On the mainland promotion host `~/.npmrc` names `registry.npmjs.org`, which stalls intermittently; the plus-177 promotion failed this way, and a host-only script rescued it by writing project `.npmrc` files while the repository scripts stayed broken.

## Decision

The three deploy scripts export `PNPM_CONFIG_REGISTRY="$DSH_PLUS_REGISTRY"` alongside `npm_config_registry`. Both spellings stay exported: pnpm 10.32.1 reads `npm_config_registry` and ignores `PNPM_CONFIG_REGISTRY`, pnpm 11.28.5 and 12.21.0 do the reverse, and the plus CLI's [`registryOrder`](../../../../packages/bundle/plus/src/profile.ts) reads `npm_config_registry` from `process.env` to choose the registry for `install` and `apply`. The CLI's own profile install passes `--registry` explicitly and needs no change. Environment variables propagate to child processes, so the override also reaches pnpm invocations nested inside build scripts.

Measured mechanism matrix (local 404 probe registry; its request log is the ground truth):

| Mechanism | pnpm 10.32.1 | pnpm 11.28.5 | pnpm 12.21.0 |
|---|---|---|---|
| `npm_config_registry` env | honored | ignored | ignored |
| `PNPM_CONFIG_REGISTRY` env | ignored | honored | honored |
| project `.npmrc` `registry=` | honored | honored | honored |
| `--registry` CLI flag | honored | honored | honored |

pnpm 12 also resolves its own `packageManager` pin from the configured registry: with the probe configured, it fails with `ERR_PNPM_BAD_CONFIG_DEP` naming the probe's 404 for `pnpm`. `systemd-run --scope`, which `serial-heavy.sh` wraps builds in, passes the environment through unchanged; the loss is inside pnpm's config loading, not the resource gate.

## Alternatives considered

**Write project `.npmrc` files, the plus-177 host workaround.** Rejected: it writes untracked files into the mirror and profile checkouts, the profile is its own project root so every install directory needs its own write, and pnpm invocations outside those roots still miss the override. The environment reaches every child process without touching the checkout.

**Pass `--registry` on each install invocation.** Rejected: six call sites across the three scripts, and only direct invocations receive the flag; a pnpm spawned inside a build script still falls back to `~/.npmrc`. The flag remains the CLI's mechanism where a per-install fallback order is wanted.

**Replace `npm_config_registry` with `PNPM_CONFIG_REGISTRY`.** Rejected: pnpm 10 reads only the npm spelling, and `registryOrder` and npm consumers read `npm_config_registry`; dropping it regresses those paths.

## Consequences

- `DSH_PLUS_REGISTRY` steers mirror-root and profile installs on the pinned pnpm 11 and on pnpm 12; pnpm 10 behavior is unchanged.
- An explicit `DSH_PLUS_REGISTRY` override takes effect instead of silently doing nothing, and a default-mirror promotion no longer depends on `registry.npmjs.org` being reachable at build time.
- The host copies under `/root/.dsh/` receive the fix through `install-deploy-tools.sh` after merge.

## Verification

The probe matrix and the before/after negative control are recorded under `/root/.dsh/evidence/backlog-registry-env/` (host-local, not published). The negative control points `DSH_PLUS_REGISTRY` at the local 404 probe and runs the real `dsh-plus-build` on a scratch mirror: before the fix both installs resolve past the probe from `~/.npmrc` (zero probe requests); after the fix the first install requests the probe and fails with its 404, proving the override reaches pnpm.

A full `build-personal-release.sh` promotion build through the fixed scripts on the disposable `plus-registry-verify` mirror (tag `plus258-source-base`, heavy tier) completes green: run-gates 10/10, 453 client artifacts with the official brand, release link integrity healthy, `check-target` 25 bundles, pin guard 37 packages PASS. The profile install resolves 921 packages in 12 s and writes 420 npmmirror-keyed metadata files with zero npmjs-keyed files in the install window; an earlier run's install log names `https://registry.npmmirror.com/...` requests explicitly. A re-run of the fixed `dsh-plus-build` on the completed mirror repeats install, link integrity, build, and brand checks green.
