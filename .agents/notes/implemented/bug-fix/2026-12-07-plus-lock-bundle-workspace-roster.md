# Agent Note: Plus lock bundle versions resolve from the workspace roster

Status: implemented

English | [中文](2026-12-07-plus-lock-bundle-workspace-roster.zh.md)

## Problem

`dsh-plus apply` writes one `.dsh-plus/patchset.lock.json` row per mounted bundle. A bundle the profile manifest does not declare — an official package the source checkout supplies, such as an edition's client-only `@deepseek-ai/dsh-client-ui-brand-official` — resolved its lock version from the `apps/cli` dependency tree. `apps/cli` does not declare every official bundle, and pnpm's strict linking exposes only declared dependencies, so the resolution threw `MODULE_NOT_FOUND` and the apply failed after the profile install and source build had already run. Listing the package in the edition's `packages` table avoids the branch but misstates the composition: a client-only official bundle is not a profile dependency.

## Decision

**The lock's bundle rows resolve from two authorities only: the profile's installed graph for declared bundles, and the official workspace roster for every other bundle.** `projectBundleVersions` in `src/apply.ts` reads the roster directory's manifest for an undeclared bundle and records its `version`. `linkOfficialPackages` returns the same `pnpm -r list --json --depth -1` roster it links into the profile's official scope, so one apply lists the workspace once and the lock records the exact directories the profile mounts. The roster is the authority `materializeOfficialPackageScope` links from, where workspace entries replace clean CLI copies, so the lock version matches the bytes the profile boots. A bundle present in neither authority throws an error naming the bundle and both authorities.

## Alternatives considered

**Keep `apps/cli` as the fallback root and declare every edition bundle there.** Rejected: the official CLI dependency list is upstream composition, not a Plus registration surface; requiring a declaration there couples every edition bundle to an upstream manifest edit, and a client-only package has no reason to be a CLI dependency.

**Try `apps/cli` first and fall back to the roster on resolution failure.** Rejected: it keeps the undeclared-dependency assumption as the primary path and hides a composition error inside a swallowed resolution failure. The roster is the complete authority for source-supplied bundles, so the fallback order buys nothing.

**Read the manifest through the profile's linked `node_modules/@deepseek-ai` scope.** Rejected: the scope is a derived symlink union, and reading through it makes the lock depend on link traversal. The roster names the exact source directories and is already listed for the link step.

## Consequences

- Edition bundle lists may name client-only official packages without adding them to `dshPlus.profile.dependencies`; the lock records the workspace version.
- A bundle present in neither authority fails with a message naming the bundle instead of a module-resolution stack trace.
- `RuntimePackage` is exported from `src/apply.ts` as the lock row type.

## Testing

`packages/bundle/plus/tests/apply.spec.ts` pins the projection: an undeclared bundle locks from the roster manifest with no profile tree present; a bundle in neither authority throws an error naming it; a declared bundle locks the profile-installed version even when the roster carries another one; mixed rows preserve mount order; a roster manifest without a semantic version is rejected.

## Related

The [distribution Agent Note](../architecture/2026-08-29-ranged-plus-patchset-distribution.md) owns the apply phases and the lock file contract.