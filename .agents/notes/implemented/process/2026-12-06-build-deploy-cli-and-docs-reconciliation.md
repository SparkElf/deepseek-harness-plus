# Agent Note: Reconcile Plus build, release, and deployment scripts and documentation

Status: implemented

English | [中文](2026-12-06-build-deploy-cli-and-docs-reconciliation.zh.md)

## Problem

Repeated build and port-3080 deployment failures stemmed from drift across the CLI, release gates, skills/runbooks, and host tools:

1. [`registryOrder`](../../../../packages/bundle/plus/src/profile.ts) inspected only `LANG`, `LC_ALL`, and `Intl.DateTimeFormat().resolvedOptions().locale`, missing `npm_config_registry` and mainland China timezones (`Asia/Shanghai`, `PRC`) when containers defaulted `LANG` to `C.UTF-8`, routing initial profile installs through the origin npm registry instead of the mainland mirror. Meanwhile [`ensureProfile`](../../../../packages/bundle/plus/src/profile.ts) omitted the `.pnpmfile.cjs` `xlsx` redirect that `dsh-plus apply` wrote inline, stalling cold installs on SheetJS CDN timeouts.
2. [`package-patched-official.mjs`](../../../../scripts/release/package-patched-official.mjs) kept retired workspaces (`packages/bundle/web-app`, `packages/client/connection`) while [`package-patched-official.spec.ts`](../../../../scripts/release/package-patched-official.spec.ts) still read removed `dshPlus.patchPackages` and `patches/npm/*`.
3. [`publish-plus.mjs`](../../../../scripts/release/publish-plus.mjs) published without building `lib/`, validating tarball payload integrity, or offering `--dry-run`. [`bump-plus.mjs`](../../../../scripts/release/bump-plus.mjs) failed on retired `patches/npm/*` globs. [`verify-plus-mirror-promotion.ts`](../../../../scripts/verify-plus-mirror-promotion.ts) targeted retired `patches/npm` and had no `verify:plus-mirror-promotion` root script entry.
4. Skills and runbooks contradicted themselves or documented removed flags (`--family plus` on `release:ship`/`bump.ts`, `--unit` on `dsh-3080-restart`, duplicate pre-0.2.9 blocks in `dsh-promote-deployment/SKILL.md`), while host `/root/.dsh/` tools had hotfixes not synced back to `scripts/deploy/` and still hardcoded Node `v24.18.0`, dead `plus-rc*` checks, or bare `127.0.0.1` probes incompatible with `--trusted-host localhost:3080`.

## Decision

- Extract shared [`.pnpmfile.cjs` generator](../../../../packages/bundle/plus/src/profile-pnpmfile.ts) used by both `ensureProfile` and `apply.ts` (writing `.pnpmfile.cjs` whenever the vendored `xlsx` tarball exists on disk, with an `existsSync` guard inside the hook). Update `registryOrder` to honor `npm_config_registry` / `NPM_CONFIG_REGISTRY` and mainland IANA timezones before falling back to `https://registry.npmjs.org`.
- Remove retired `packages/bundle/web-app` and `packages/client/connection` from `PATCHED_WORKSPACES` and rewrite `package-patched-official.spec.ts` to derive active workspaces from `dshPlus.patchSet.entries` (`dsh-source`) while asserting every `.patch` `diff --git` workspace header is declared in its entry's `target.packages`.
- Upgrade [`publish-plus.mjs`](../../../../scripts/release/publish-plus.mjs) with `--dry-run`, `--skip-build`, `tsc-compat` + `tsdown` build execution, `npm pack` inspection (required payload files, all declared `.patch` files, `node --check` on `lib/**/*.js`, and rejection of unexpanded `workspace:` ranges). Fix `bump-plus.mjs` glob discovery, align `verify-plus-mirror-promotion.ts` with `packages/bundle/plus/patches`, and expose `verify:plus-mirror-promotion` in root `package.json`.
- Update `.agents/skills/{dsh-repo-release-pr,dsh-base-upgrade,dsh-promote-deployment,dsh-supervisor-restart}/SKILL.md`, [`scripts/PLUS_PROFILE_PROMOTION.md`](../../../../scripts/PLUS_PROFILE_PROMOTION.md), [`BUILD.md`](../../../../BUILD.md), and `downstream/README.md` to reflect the active 0.2.9+ tooling, supervisor-only restarts, and workspace-image vs. host-release boundaries.
- Reconcile [`scripts/deploy/`](../../../../scripts/deploy/README.md) with host `/root/.dsh/`: standardize Node `v24.22.3`, support `Host: localhost:<port>` + `Origin: http://localhost:<port>` probes across `ws-check.mjs`, `dsh-plus-status`, `dsh-plus-switch`, and `dsh-3080-restart`, enforce `check-deploy-pins.mjs` on switch, remove hardcoded `plus-rc*` / `.22` assumptions, and add parameterized `build-personal-release.sh` using offline `dsh-plus manifest` and `origin/master` guardrails.

## Alternatives considered

**Keep `/root/.dsh/` fixes host-only and patch around release scripts individually.** Rejected: host tools already drifted away from `scripts/deploy/` (including worker syntax gates and supervisor-only fixes), so leaving the repository scripts behind guaranteed the next host install would overwrite live operational fixes.

**Reintroduce `PlusFamily` into `scripts/release/families.ts`.** Rejected: the monorepo consolidation intentionally removed standalone family packages in favor of `@sparkelf/dsh-plus` + `dshPlus.patchSet` + `republish-patched-official.mjs`; hardening those dedicated scripts and aligning skills matches the architecture without reviving deprecated package topologies.

## Consequences

- Fresh `dsh-plus install` profiles in China/containerized hosts default to `npmmirror` and pre-wire `/opt/dsh-vendor/xlsx-0.20.3.tgz` automatically when present.
- `package-patched-official.spec.ts`, `publish-plus.mjs --dry-run`, `bump-plus.mjs`, and `verify:plus-mirror-promotion` match `dshPlus.patchSet` and catch missing build outputs or workspace range leaks before npm publish.
- Skills, docs, `scripts/deploy/`, and `/root/.dsh/` share one verified operational contract (`install-deploy-tools.sh --check --mode copy`).

## Verification

Verified on 2026-12-06 on `/root/projects/fix-build-deploy-wt`: `packages/bundle/plus/tests/*.spec.ts`, `scripts/release/package-patched-official.spec.ts`, `pnpm run verify:plus-governance`, `node scripts/release/bump-plus.mjs ... --dry-run`, `node scripts/release/publish-plus.mjs --dry-run`, `pnpm run doc-sync`, `pnpm run hygiene`, `pnpm run typecheck`, `install-deploy-tools.sh --check --mode copy`, and bash/Node syntax checks on `scripts/deploy/`.
