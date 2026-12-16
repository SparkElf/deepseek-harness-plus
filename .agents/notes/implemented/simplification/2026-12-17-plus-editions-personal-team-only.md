# Agent Note: The Plus distribution ships only the personal and team editions

Status: implemented

English | [中文](2026-12-17-plus-editions-personal-team-only.zh.md)

## Problem

The Plus distribution declared four editions: `personal`, `team`, `intranet-team`, and `police`. Intranet deployments used `intranet-team` (profile `dataops-web`), which diverged from `team` only by omitting the market and video preview and by listing DataOps packages. The `police` edition existed only to carry `@sparkelf/dsh-cert-login` from a private checkout through an edition `sources` map, so the profile manifest, lockfile generator, and release rehearsal all carried `file:` and symlink handling for a private path that public releases never install.

## Decision

`dshPlus.editions` keeps only `personal` and `team`; intranet deployments use the `team` edition, whose profile is `plus`. The `sources` field on `ProfileEdition` is removed and a distribution that still declares `dshPlus.editions.<id>.sources` fails loud as retired. `assertEditionBundlesResolve` no longer grants a private-checkout exception, the profile lockfile generator no longer absolutizes relative `file:` specs, the release rehearsal audits only the carrier self-pin and unexpanded `workspace:` ranges, and the governance gate enumerates `personal` and `team` while still refusing cert-login rows and implementation files in the mobile injection directories. The `dsh-plus manifest` default edition becomes `team`. The workspace image build patches the `team` edition and moves the materialized `plus` profile to its existing `dataops-web` profile directory.

## Alternatives considered

**Keep `intranet-team` as an alias of `team`.** Rejected: the user decision leaves two shipped editions, and an alias would keep two edition declarations to maintain for the same deployment composition.

**Keep the `police` edition without a `file:` source.** Rejected: the police edition's purpose was the private cert-login checkout; shipping an edition without that bundle would be an empty edition, and local overlay delivery is out of the public distribution.

## Consequences

Any distribution that still declares edition `sources` fails to load with the retired-field error. Intranet deployments follow the `team` edition composition and profile `plus`; the workspace image keeps its runtime profile directory name `dataops-web` by relocating the materialized `plus` profile during the build.

## Verification

`pnpm exec vitest run packages/bundle/plus/tests/*.spec.ts` passes (33 files, 248 tests), including the shipped-edition projection tests and the retired-`sources` rejection. `pnpm exec vitest run scripts/release/generate-profile-lockfile.spec.ts scripts/release/rehearse-release.spec.ts scripts/release/publish-plus.spec.ts` passes (44 tests). `pnpm run verify:plus-governance` reports consistent profile composition, patch packages, source base, and curation.

## Related

- [Police edition file-source projection](../../archived/feature/2026-12-11-police-edition-file-source-projection.md) — superseded: the police edition and its `sources` handling are removed.
- [Intranet-team super-assistant edition parity](../../archived/bug-fix/2026-12-07-intranet-team-super-assistant-edition-parity.md) — superseded: the intranet-team edition is removed and intranet deployments use `team`.