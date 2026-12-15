# Agent Note: CI baseline three reds close with workspace alignment and restored native pack projection

Status: implemented

English | [中文](2026-12-10-ci-baseline-three-reds-aligned.zh.md)

## Problem

Three CI checks were red on master, none introduced by the current round. `pnpm run constraints` reported 746 errors: downstream packages incorporated by the [29-package sync](2026-12-10-monorepo-baseline-debts-aligned.md) still named published versions of workspace members, upstream-derived manifests carried `workspace:^` ranges and short `files` payloads, the five Landlock manifests named a different GitHub organization than the public source home, `code-runtime-python` kept private metadata and an independent version after its policy exceptions were removed, and `@sparkelf/dsh-plus` held an experimental capability package in its install sections. `native/system/test/release-packing.test.js` failed two tests because the official-layer redo replaced `pack-release.mjs` with the upstream form, dropping the workflow identity validation and repository projection the tests describe. The dsh `Pack npm tarballs` job refused `@deepseek-ai/dsh-code-runtime-worker-thread` because `pnpm pack` expanded its `workspace:^` dependency to a caret range while `validatePackedManifest` requires the exact shared release version.

## Decision

The paired official base stays the alignment authority, following the [baseline-debt decision](2026-12-10-monorepo-baseline-debts-aligned.md); no guard is loosened to admit the debt.

- Every workspace-member dependency range aligns to the protocol the gate requires: `workspace:*` for the dsh family, `workspace:~` for vendored and native members, a workspace form for other members. 728 ranges across 52 manifests convert; the lockfile regenerates offline, replacing the old published-version copies with workspace links.
- Nine manifests carry the canonical publication payload (`lib/types/**/*.d.ts.map`, `lib/**/*.js.map`, `src` beside the runtime entries). `code-runtime-python` publishes its Python sources through a `packageFileExtras` entry, the same mechanism other native payloads use.
- The five Landlock manifests name the official public source home. `pack-release.mjs` restores the plus packing mechanism: workflow identity validation refuses an invalid `GITHUB_REPOSITORY`/`GITHUB_SERVER_URL` before any output is deleted, repository URLs project only into a disposable staging workspace whose LICENSE mirrors the repository root, and staging is removed after packing or a prepack failure. Source manifests never change. `native/system/docs/packaging.md` carries the paragraph again.
- `code-runtime-python` completes the default-public direction the [gate-machinery alignment](../process/2026-12-01-gate-machinery-mirror-alignment.md) recorded: its directory returns to `LEGACY_PREFIXED_EXPERIMENTAL_PACKAGE_DIRECTORIES` (the package still carries the prefix the [naming decision](../../archived/architecture/2026-11-04-unprefixed-experimental-package-names.md) reserves for promotion), and its manifest takes public metadata and the shared family version. It joins the dsh publication set; the families spec's expected list grows by one. The README's private wording aligns in both languages.
- The experimental-isolation exception grows one declared offering beside the launcher's `OPTIONAL_BUNDLES`: `OPTIONAL_CAPABILITY_PACKAGES` in the Plus bundle's capabilities module names the experimental packages the capability interview mounts only when selected. The gate accepts a declared package in `@sparkelf/dsh-plus` `dependencies` and `optionalDependencies` — installed but unmounted, the same shipped-switched-off principle the [optional-bundles decision](../process/2026-09-15-shipped-optional-bundles.md) owns — and still rejects peer edges and undeclared names. A spec asserts the declaration matches every experimental package the interview can mount.
- `verify-plus-governance` accepts `workspace:*` beside an exact version for the distribution's official dependencies. The two gates otherwise contradict each other on the same edges: the constraints check requires the workspace protocol, while governance required a literal version. `workspace:*` preserves the generation-pinning rationale — pnpm resolves it to the local member, never the registry, and the plus release expands it to that exact version before publishing — and caret, tilde, and minimum ranges still fail.

## Alternatives considered

**Restore the mirror's lenient gate machinery.** The 2026-12-01 alignment described a constraints check that admitted published-version pins and legacy payloads. Rejected: the official-layer redo shipped the strict gate, the baseline-debt decision aligns consumers to it, and restoring the lenient form would loosen every guard the debt violates.

**Update the release-packing fixtures to the upstream URL.** Rejected: the fixtures already name the public source home; the two failures assert workflow projection the script lost. Restoring the mechanism keeps the tests byte-identical.

**Drop the experimental capability dependency from the Plus bundle.** Rejected: personal and team editions install the CUA packages through that edge, and the capability interview writes rows without a fresh resolution; removing it breaks enabling computer-use.

**Keep literal version pins in the distribution and exempt it from the workspace-protocol check.** Rejected: that loosens the constraints guard for the one manifest whose pins drifted, while accepting the exact-expanding workspace form in governance keeps both guards' semantics.

**Rename `code-runtime-python` to the unprefixed form now.** Rejected for this change: the rename cascades through catalogs, docs, and plugin records, while the legacy list exists precisely for prefixed packages awaiting promotion. **Return it to the private list instead.** Rejected: that reverses the recorded default-public decision and the spec that pins the private list empty.

## Consequences

The three checks pass. The next dsh release publishes `@deepseek-ai/dsh-experimental-code-runtime-python` for the first time on the shared version line. Downstream runtime tests now resolve host packages through workspace links, so they consume built `lib/` like every artifact-plane consumer; a fresh worktree without a build reports entry-resolution failures rather than silently testing stale published copies. The Plus bundle's offered capability packages are declared in one typed list the gate and the interview share.

## Verification

`pnpm run constraints` exit zero; native `entry`/`flock`/`package-matrix`/`release-packing` 54/54 (the launcher leg needs musl-gcc, which CI builds); `check-workspace-constraints`, `release/families`, `release/pack`, bundle `capabilities`/`editions`/`edition-bundles-resolve`, and `code-runtime-python` specs 334/334; a real single-member pack of `code-runtime-worker-thread` passes `validatePackedManifest` with the exact expanded version; `verify-package-dependencies` (120 packages), `verify-package-meta`, and `verify:plus-governance` pass, and a negative probe confirms governance still refuses `workspace:^` on an official distribution dependency. `verify-cordis-config`, `rescope-vendor:check`, and the downstream README pairing records carry pre-existing baseline errors whose sets are byte-identical to master, recorded here as remaining debt outside this change.

## Related

- [Monorepo baseline debts aligned](2026-12-10-monorepo-baseline-debts-aligned.md) — the companion decision that converted the first pin wave and owns the alignment authority.
- [Shipped optional bundles](../process/2026-09-15-shipped-optional-bundles.md) — the shipped-switched-off principle this change extends to the Plus capability offering.
- [Gate machinery mirror alignment](../process/2026-12-01-gate-machinery-mirror-alignment.md) — whose lenient constraints description the official-layer redo superseded.
- [Unprefixed experimental package names](../../archived/architecture/2026-11-04-unprefixed-experimental-package-names.md) — the promotion path `code-runtime-python` awaits.
