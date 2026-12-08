# Agent Note: Inline-safe client wire layers must inline, not strand as external requires

Status: implemented

English | [中文](2026-12-08-client-inline-safe-external-strand.zh.md)

## Problem

A client plugin bundle that imports an INLINE_SAFE wire layer (for example `@deepseek-ai/dsh-util-text-search`) could ship with that import left as a bare external `require(...)`. When the import does not resolve at the client build pass — its host bundle `lib/index.js` is not yet produced — rolldown emits an `UNRESOLVED_IMPORT` warning and keeps the specifier external instead of inlining it. The runtime loader module table does not provide that row for the package, so the `require` throws at boot, the plugin's client `apply` never completes, and its `sidebar.panellist` contribution never surfaces. The skill-center alpha.139 build lost the 技能 navigation entry this way while alpha.138 (which inlined the wire layer) kept it; the backend market route still answered, so the regression hid behind a working API.

## Decision

The browser client build carries an inline-safe artifact gate (`dsh-client-inline-safe-gate` in `packages/client/tsdown.client.ts`): `generateBundle` scans every emitted chunk and throws when an INLINE_SAFE module survives as an external `require`, naming the module and the artifact. A bundle that cannot inline a wire layer reds the build instead of shipping a plugin that strands at boot. The static-assembly `resolveId` and the browser `isRequested` predicate also honor INLINE_SAFE (return null / not-requested) so these layers inline consistently with the purity gate. The cure for the resolution failure itself is build order: an INLINE_SAFE util's host bundle must exist before the dependent client pass (or the client pass resolves it to source); the gate makes any violation loud rather than silent.

## Alternatives considered

- **Package-level bypass (vendor a private copy of the wire layer).** Loses: it duplicates runtime identity and hides the shared build defect; the lead explicitly forbade a package-level patch in favor of the mechanism root fix.
- **Rely on the purity gate alone.** Loses: the purity gate's `resolveId` returns null for INLINE_SAFE (lets rolldown resolve), but an unresolved import still falls through to an external require with only a warning. The artifact gate closes that silent path.
- **Preload every INLINE_SAFE row in the runtime module table.** Loses: INLINE_SAFE layers are meant to inline per package; preloading them all enlarges the shell baseline and contradicts the inline-safe contract.

## Consequences

A client build that strands an INLINE_SAFE import now fails loudly with the module and artifact named. The mirror/build order must produce INLINE_SAFE util host bundles before dependent client passes; the lead coordinates that chain. Inventory of plus-163 client artifacts found only skill-center affected. skill-center alpha.140 rebuilds with the wire layer inlined and the 技能 navigation entry restored (verified on the isolated :3091 plus target).

## Testing

`scripts/client-bundle-purity.spec.ts` adds the inline-safe artifact gate negative case (an INLINE_SAFE external require reds), the inlined positive case, and the non-INLINE_SAFE platform-external allowance. The full purity spec (66 tests) passes. The skill-center package suite (164 tests) passes; the isolated :3091 A/B shows alpha.138 nav present, alpha.139 absent, and the inlined alpha.140 bundle nav present.

## Related

- [Skill plaza public-market aggregation](../feature/2026-12-08-skill-plaza-public-market-aggregation.md) owns the plaza feature whose navigation this fix restores.