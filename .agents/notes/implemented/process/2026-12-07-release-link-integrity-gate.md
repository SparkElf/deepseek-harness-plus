# Agent Note: Release link integrity gate on both mandatory paths

Status: implemented

English | [中文](2026-12-07-release-link-integrity-gate.zh.md)

## Problem

A profile `pnpm install` reconciles the profile's hoisted dependency graph against the union links that point into the release sources. When the profile manifest changed since the last install, that reconcile replaces a union symlink with the registry copy and deletes the linked release directory's own `node_modules`. The release then boots to a REFUSED interlock or fails every tool call on an unresolved import, while a running service survives in memory and hides the damage until the next restart.

This recurred across releases. plus-134 needed 1321 workspace links and 17 nested-copy links restored by hand before it could boot. The repair was a manual `python3 scripts/release/repair-release-links.py <release>`, run by a person after the fact. That script walked `packages/`, `vendor/` and `apps/` but skipped every path under `node_modules`, so it never repaired the nested installed copies of shipped packages (for example `packages/session/session-format-v1-to-v2/node_modules/@deepseek-ai/dsh-session-format-v0-to-v1`), and it never refused — it reported unresolved names and exited 0, leaving a broken release to fail later.

## Decision

`scripts/deploy/supervisor/repair-release-links.mjs` is the productized gate. It collects the release's workspace roster from the manifests under `packages/`, `vendor/` and `apps/`, then walks every workspace package and every nested real-directory copy whose manifest name the release also ships. For each declared dependency it restores a missing or broken link from the pnpm topology: the workspace source first (one module instance per shipped name), then the release root `node_modules`, then the profile `node_modules`, then the `.pnpm` virtual store. A real installed directory is left alone; a symlinked workspace dependency resolves through its source's own `node_modules`.

The gate refuses (exit 1) only when a hard `dependencies` entry of a platform-supported package has no source anywhere. Peer and optional dependencies are restored when a source exists but never refuse, because `autoInstallPeers: false` and platform-optional packages leave them legitimately absent. A package whose `os`/`cpu` excludes the host is skipped, matching what pnpm installed. `--check` reports without writing and exits 1 when links are missing; `--json` emits the report.

The gate runs on both mandatory paths. `preflight-start.mjs` runs it as step 0c, before the profile-scope check, on the tree about to start: it repairs, echoes the per-link detail to the journal, and refuses the start on exit 1. A missing or crashing checker is reported and passes, the same fail-closed-only-on-positive-defect doctrine as the other interlock steps. `dsh-plus-build` runs it after the root install and before the build, first proving through `release-in-use.mjs` that the mirror is not the one a running deployment uses; repair is only safe on an idle mirror. The gate itself does not check liveness, because the release a starting unit names is "in use" by its own ExecStart yet must still be repaired.

`scripts/release/repair-release-links.py` is retired. `install-deploy-tools.sh` ships the new module in its SUPERVISOR list, and `downstream/README.md` names the module as the manual fallback.

## Alternatives considered

**Extend `fix-nested-links.mjs` instead of a new module.** It restores only what the profile-scope checker names, and the checker walks the workspace sources, not the installed copies under `node_modules`. Widening it would change the scope-repair fallback's contract and still miss the nested copies. The gate is a separate, whole-release walk; the two keep their own triggers.

**Keep the `.py` and call it from the build.** It skips nested copies and never refuses, so it cannot be the gate. Productizing into the supervisor family (one CLI, `--check`/`--json`, topology-aware repair, REFUSED) replaces it without a second copy of the scan logic.

**Refuse on every unresolvable declared dependency.** Platform-optional packages and uninstalled peers are legitimately absent on a healthy release; refusing them would block every start. Only hard dependencies of platform-supported packages refuse.

## Consequences

A pruned release auto-heals before it serves, on both the build path and the start path, instead of depending on a person running a script after the fact. The nested installed copies the `.py` missed are now covered. The gate adds no false refusals on a healthy release: verified against plus-135 (healthy, 0 links) and plus-134 (17 nested-copy links to restore, 0 unresolvable hard dependencies). The cost is a whole-release walk on every start, bounded by the roster and the seen set, and a per-link journal line when a repair happens.

## Testing

`scripts/deploy/supervisor/repair-release-links.spec.ts` builds miniature release fixtures and spawns the CLI: healthy and `--check` modes, pruned-workspace auto-repair with idempotency, the nested-copy repair, broken-symlink replacement, leaving a non-shipped registry dependency to pnpm, REFUSED on an unresolvable hard dependency, soft absences not refusing, and platform-skipped packages. The fixture suite skips on Windows, where directory symlinks need elevation and the deployment is POSIX-only.
