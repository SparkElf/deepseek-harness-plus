# Agent Note: Reconcile the Plus registry install path for republished bases

Status: implemented

English | [中文](2026-12-13-plus-registry-install-reconciliation.zh.md)

## Problem

A registry consumer who runs `dsh-plus install --edition` on a republished base could not boot, while the production mirror and the prior alpha.1 acceptance stayed green. Three pre-existing gaps in the standalone install path compounded, and two acceptance shortcuts hid them: the production profile is a mirror whose `node_modules` symlinks the source tree (every package and typert manifest already names `@deepseek-ai`), and the alpha.1 Phase-5 acceptance projected the manifest then ran `pnpm install` directly, bypassing `installProfilePackages` and its `assertProfileBundles`. A real registry consumer goes through `dsh-plus install`, so the gaps surface only there.

## Decision

Reconcile the three gaps in the install path rather than weaken the acceptance. `alignOfficialVersions` keeps a republish alias (`npm:@sparkelf/…`) at the `republishVersion` it was published as, instead of realigning it to the unpublished `runtimeVersion`; the decision is a pure exported `realignedOverride` so the plain official family still realigns. `alignReplacedPackageNames`, when it renames a republished package to its install directory name for the client module loader, also rewrites the typert owner `package:` field in `lib/typert.host.js` and `lib/typert.remote-client.js`, because the typert loader requires the manifest owner to equal the exporting package name while the client loader requires the package name to equal its directory — the two loaders must agree. The reviewed `profile.dependencies` gains `@deepseek-ai/dsh-web-app`, which every edition mounts but no dependency installed; `assertEditionBundlesResolve` drops its blanket exemption for `@deepseek-ai/dsh` rows so an official bundle mounted without a reviewed dependency now reds the projection.

## Alternatives considered

Bypassing `alignOfficialVersions`/`alignReplacedPackageNames` with a direct `pnpm install` (the alpha.1 shortcut) was rejected: it ships a distribution whose own install command fails for registry consumers. A source-base mirror boot as the pre-publish gate was rejected because the mirror is not the registry caliber a consumer resolves. Granting an exact-version exemption for the misnamed packages was rejected because the name disagreement is a loader contract, not a peer-range risk.

## Consequences

The republish generation (`-sparkelf.N`) and the official runtime version are distinct version lines: the alias override and the typert owner must travel with the republish generation, while the plain official closure pins the runtime version. The reviewed dependency table must spell every mounted bundle's install key, including official runtime-closure bundles such as `dsh-web-app`; a blanket scope exemption in the resolution gate hides exactly the mount-without-dependency defect. The production mirror is unaffected because its source tree already names both the package and the typert manifest `@deepseek-ai`. The police edition's `dsh-cert-login` row resolves through its `file:` source projection, not a registry dependency, so it is not a mount-without-dependency gap.