# Agent Note: Merge the four deferred plugin packages onto the archived source line

Status: implemented

English | [中文](2026-12-10-four-package-source-line-merge.zh.md)

## Problem

The monorepo sync of the archived `SparkElf/dsh-plugins-plus` line (#758, source master `fa2d435`) deliberately deferred four packages whose monorepo copies carry team features the source line never had: `artifact-app` (external cockpit registry discovery and the Host Playwright login broker), `credential-manager` (the Host-only `credentialManager` service seam the broker reads), `dataops-managed` (the portal-branding Host authority, the `wanxiang-ai-admin` skill, one-time initial-password reveal, and administrator disclosure of `dataops_api_docs`), and `supervisor` (the Host recovery-endpoint wrapper the dataops-web profile mounts). Each package therefore had two diverged source lines, and the source repository is archived: no further upstream commits will arrive.

## Decision

Merge each package three-way with the archived source HEAD as the base and the monorepo copy as the feature owner, keeping every monorepo-only behavior and taking every source-line evolution. The merged versions are `artifact-app` 0.1.16, `credential-manager` 0.1.5, `dataops-managed` 0.4.7, and `supervisor` 0.1.23.

`supervisor` keeps both restart-continuation semantics, selected by the manifest field `sessionRecovery: "endpoint" | "auto-resume"`. `endpoint` preserves the controlled-restart capture/recover orchestration against the Host wrapper route; `auto-resume` is the source line's daemon-only runtime, where the Web profile's `session-auto-resume` bundle owns continuation. An absent field resolves to `endpoint` because the dataops-web manifest writer lives outside this repository and its existing manifests carry no field; an unknown value fails loud at load. The Host wrapper (`src/index.ts`, `src/invariant.ts`, `cordis.patch.yml`) stays published for the dataops-web composition. The source line's `portQuery` port-filter fix (the 16 KiB `ss` tail regression) and the systemd `KillMode=process` drop-in are synced.

`dataops-managed` keeps the monorepo branding line as the single authority: the Host reads the portal's public brand settings, the workspace renders its own `platform/workspace_brand_name` with the built-in default fallback, and the portal's `platform/brand_name` never names the workspace. The source line's `document.baseURI` per-tab routing is rewired into the branding client through `tabUrl`. The source line's two publish-gate specs (`publish-workspace-gate`, `package-main-gate`) join the package and run against the monorepo publish chain that [publishing downstream plugins from the monorepo](../process/2026-12-10-publish-downstream-plugins-from-monorepo.md) owns in `scripts/release/plugins/`; their imports and synthetic-monorepo fixture use the nested `packages/<group>/<pkg>` layout that chain scans.

`artifact-app` keeps the external cockpit registry tools, routes, panel, and broker, and takes the source line's copilot/ask/shares surface, the lossless-JSON grant answer, and the standalone copilot IIFE bundle. Its `tsconfig.json` enables `strictNullChecks` and `noImplicitAny`, the flags the source-line code was written under; the merged tree compiles clean.

## Alternatives considered

Keeping the forks preserves the team features but leaves two owners per package drifting against an archived line that still receives consumer pins. Taking the source HEAD verbatim drops the team features the dataops-web profile consumes. For supervisor, defaulting `sessionRecovery` to `auto-resume` breaks every existing dataops-web manifest, and probing the recovery endpoint at startup races plugin activation against the listening port; the explicit manifest field records the profile composition decision instead. For branding, keeping the source line's client-only preference would drop the portal-driven name and logo the workspace renders today.

## Consequences

- `downstream/release-manifest.json` records the merged versions in `localPackages` and `packages.plugins`; `profilePinStatus` becomes `mismatch` while the nominal npm pins stay at the source-line versions, the same convention #758 used. The dataops-web profile consumes these packages through `workspace:*` overrides, so no npm publication is required for the profile to pick the merge up.
- Publishing the merged versions to npm and moving the edition pins is a separate release-batch decision. A profile that consumes the merged supervisor with `session-auto-resume` must write `sessionRecovery: "auto-resume"` into its supervisor manifest; the personal-line manifest writer must add the field before any pin move.
- `downstream verify` still fails on two pre-existing master drifts (the `upstream.lock` revision versus `dshPlus.sourceBase`, and `release-manifest.plus.version` versus the bundle version); this merge adds no new failure, and the release batch owns those fields.
- The merge lands on top of the publish-chain rewire (#761): the package's `prepublishOnly` points at `scripts/release/plugins/prepublish-guard.mjs`, and the root entry is `publish:plugin`. The standalone-layout script port this merge first carried is superseded by that chain and removed.
- `dataops-managed` aligns `@types/react` to ~19.3.2 (the root and primitives type universe) and `artifact-app` declares a package-local `@testing-library/react` so its React 18 tests render with one React copy, following the `chart` package convention.

## Verification

Per package in an isolated worktree: `credential-manager` build + 23 vitest tests; `dataops-managed` build (tsc + tsdown) + 266 vitest tests including the publish-gate specs adapted to the monorepo chain; `artifact-app` build (index/client/copilot) + 135 vitest tests + green typecheck; `supervisor` build + `node --check` on all three entries + 15 node tests covering both recovery modes, the cross-mode reload, and the fail-loud unknown value + `pack:check` (29 files). `verify:plus-governance` is green; the `downstream verify` failure set is identical to the master baseline; the bilingual README pairs are re-recorded.

## Related

- [The DataOps variant declares its full plugin set](2026-10-30-dataops-variant-plugin-set.md) — the profile composition this merge keeps consumable.
- [Adopt dsh-plugins-plus packages into the monorepo](../process/2026-12-10-adopt-plugins-plus-into-monorepo.md) — the sync that deferred these four packages for this merge.
- [Plus mounts LiveShare and session auto-resume, and retires Supervisor recovery](2026-12-06-plus-liveshare-auto-resume-supervisor-recovery.md) — partially superseded: the Plus editions keep auto-resume as the sole continuation owner, while the merged supervisor package also ships the endpoint mode for dataops-web.
- [Publish the downstream plugins from the monorepo](../process/2026-12-10-publish-downstream-plugins-from-monorepo.md) — the publish chain the merged specs run against.
