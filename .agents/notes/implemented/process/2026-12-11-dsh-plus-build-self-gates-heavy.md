# Agent Note: dsh-plus-build self-gates the heavy tier in the repository script

Status: implemented

English | [中文](2026-12-11-dsh-plus-build-self-gates-heavy.zh.md)

## Problem

On 2026-12-08 two worktrees ran oxlint/tsrs and an 8GB-heap `tsc -b` concurrently; load reached 217-340, WSL swapped, and the live 3080 service timed out. The fix wired the release build through `serial-heavy.sh --heavy` by adding a re-exec block to the host copy `/root/.dsh/dsh-plus-build`, but that wiring was never committed. The repository script — the authoritative record that `install-deploy-tools.sh` installs — lacked it, so installing the repository version would silently drop the gate, and a direct `dsh-plus-build` invocation bypassed the resource gate. The copies then drifted in both directions: the host gained the heavy gate while the repository gained the release link integrity gate (#593) that the host copy lacked.

## Decision

`scripts/deploy/dsh-plus-build` re-executes itself under `serial-heavy.sh --heavy` before doing any work, unless `DSH_HEAVY_GATED=1` (recursion guard) or `CI=true`. The gate resolves next to the script itself (`SCRIPT_DIR` via `readlink -f "$0"`), so a checkout, a linked install, and a copied install each find their own `serial-heavy.sh`; the host's hardcoded `/root/.dsh` path does not enter the repository. The release link integrity gate stays and reuses the same `SCRIPT_DIR`. The measured-cost comment from the host wiring is preserved.

## Alternatives considered

**Keep the gate host-only.** Rejected: `install-deploy-tools.sh` would overwrite it on the next install, recreating the record/executor drift the tool exists to prevent.

**Gate only the callers (`build-personal-release.sh`, `dsh-plus-mirror`).** Rejected: operators and scripts invoke `dsh-plus-build` directly; a caller-side gate leaves that entry ungated. Self-gating covers every entry point with one block.

**Hardcode `/root/.dsh/serial-heavy.sh` as the host copy does.** Rejected: the repository script must also run from a checkout, where the gate lives at `scripts/deploy/serial-heavy.sh`. Script-relative resolution serves both layouts.

## Consequences

- Every release build holds the exclusive heavy slot (kernel `flock`, memory admitted before locking per the [swap-aware threshold](2026-12-14-serial-heavy-swap-aware-threshold.md), cgroup caps) regardless of entry point; nested `serial-heavy.sh` invocations skip the lock through `DSH_SERIAL_HEAVY_ACTIVE_TIER`, and `DSH_HEAVY_GATED` prevents re-exec recursion.
- CI runs remain ungated (`CI=true` exemption), matching `serial-heavy.sh`'s own CI policy.
- After merge and `install-deploy-tools.sh`, the host copy and the repository script agree: heavy gate plus link integrity gate.

## Verification

`bash -n` passes. Probe-mirror runs show the `[serial-heavy] tier=heavy` banner on a plain invocation and no re-exec with `DSH_HEAVY_GATED=1` or `CI=true`. Composed with the registry-env fix (#833) on the disposable `plus-registry-verify` mirror, the gated script completes install, link integrity, official-brand build, and workspace-link checks green; the run is recorded under `/root/.dsh/evidence/backlog-registry-env/` (host-local, not published).
