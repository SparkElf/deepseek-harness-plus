# Agent Note: Plus edition bundles spell the redirect install key

Status: implemented

English | [中文](2026-12-07-plus-edition-bundle-alias-spelling.zh.md)

## Problem

`projectEdition` in `src/manifest.ts` mapped the dependency table through `dependencyKey`, which follows a redirect alias (`dsh-better-sidebar` installs `npm:@sparkelf/dsh-better-sidebar@…`), but passed the edition's `bundles` list through unchanged. An edition that named the real package `@sparkelf/dsh-better-sidebar` therefore projected a bundle row spelling a name with no directory in the profile's installed tree, where only the alias key exists. The boot skipped that bundle, so nothing inserted the sidebar plugin row; the profile user layer's bare `- id: better-sidebar` override then matched no entry and was a no-op. The sidebar's host and client halves never mounted. `dsh-video-preview`'s client half injects the `betterSidebar` service the skipped bundle never provides, so its client fiber stayed pending and the plugin page carried a permanent `client-modules: dsh-video-preview is waiting for activation` banner while the sidebar UI silently fell back to the official one. The personal edition also omitted `@sparkelf/dsh-system-patrol`, so the guardian profile layer's bare `system-patrol` line was likewise a no-op.

## Decision

**Both dependencies and bundles spell the install key.** `projectEdition` maps every bundle name through the same `dependencyKey` the dependency projection uses and deduplicates after mapping; the declared-name validation runs before the mapping, so an edition bundle is still checked against the distribution and edition declarations. A bundle an edition names by its real package resolves under the alias the redirect installs; an edition that already spells the install key is unchanged. The personal edition declares `@sparkelf/dsh-system-patrol` in `packages` and `bundles`, so the reviewed patrol mounts and the profile layer's `system-patrol` config reaches the bundle-inserted row. The shipped edition spelling was already aligned to the alias; the projection mapping is the generic guard that keeps a future real-named edition bundle resolvable.

## Alternatives considered

**Align only the edition table spelling.** Necessary but not sufficient: it fixes the shipped editions yet leaves the projection seam mis-projecting any edition that names a real package installed under an alias. The mapping makes the contract hold regardless of how an edition spells the name.

**Teach the base `client-modules` scan to accept an alias-named row.** Rejected: the scan publishes a client face only when the row's package specifier equals the installed manifest name, and the bundle row must still spell a name the loader can import. Changing base resolution semantics for one redirect has a larger blast radius than spelling the install key at the projection seam that already owns the alias.

**Make the profile user layer insert the sidebar under the alias name.** Rejected: an alias-named row imports the host half but publishes no client face (manifest name mismatch), which strands the video-preview client half exactly as before. The bundle-inserted row keeps the real name so the client face publishes; the user layer overrides that row by its real name.

## Consequences

- Edition `bundles` may name the real package and still resolve from the profile tree; the projected profile manifest spells the install key.
- The personal edition mounts `@sparkelf/dsh-system-patrol`; team and intranet-team composition are unchanged.
- The profile user layer's `better-sidebar` override must spell `@sparkelf/dsh-better-sidebar` to match the bundle-inserted row. That line is deployment config carried by the build's `--layer-source`, not a repository file.

## Testing

`packages/bundle/plus/tests/sidebar-alias-edition.spec.ts` materializes the shipped editions without a dependency tree: personal and team mount the sidebar bundle under `dsh-better-sidebar` and never `@sparkelf/dsh-better-sidebar`, with the alias dependency spec; personal mounts `@sparkelf/dsh-system-patrol`. A synthetic distribution whose edition names the real package proves `projectEdition` maps the bundle to the install key.

## Related

The [distribution Agent Note](../architecture/2026-08-29-ranged-plus-patchset-distribution.md) owns package forms and materialization; the [bundle-lock roster Agent Note](2026-12-07-plus-lock-bundle-workspace-roster.md) owns bundle lock version resolution.