# Agent Note: Dependency policy exempts the ranged-compatibility scope and retires Subagent Settings

Status: implemented

English | [中文](2026-12-07-ranged-compatibility-dependency-exemption.zh.md)

## Problem

The published dependency policy enforces one npm-section topology and `workspace:` ranges on every package under `packages/*/*`. The Plus `@sparkelf` packages publish a ranged-compatibility patchset: their workspace members are peers at published version ranges (`^0.1.6-alpha.1 || ^0.2.2-rc.2`) spanning the supported official base lines, so the official topology and workspace ranges contradict their publish model. The gate reported nine violations on the fork tree: four root-provided `@types` declarations and five unclassified Host runtime exports consumed only by Plus packages. One of the five, `dsh-subagent#settleRun`, names no export of the current base; its only importer `packages/plus/subagent-settings` is private, mounted by no profile, registered in no typecheck aggregate, and injects the `settingsScope` service the official base removed in 0.1.7-rc.1 — the profile-exclusion test in `packages/bundle/plus/tests/apply.spec.ts` already guards its absence.

## Decision

`RANGED_COMPATIBILITY_PACKAGE_SCOPE` (`@sparkelf/`) in `scripts/package-dependency-policy.ts` names the exempt scope. `collectPackageDependencyViolations` skips the section-topology and workspace-range checks for those manifests, and `repairPackageDependencyManifest` leaves them unchanged; Host runtime export classification, the `peerDependenciesMeta` orphan check, and the root-provided type-package rule still apply. The managed-runtime-edge reports exclude exempt consumers. Three exports join `SAFE_HOST_DEPENDENCY_EXPORTS` under explicit review: `cordis-plugin-include#parseEntryYaml` (pure YAML parsing, per-call state), `dsh-home-paths#resolveDshHome` (pure path resolution from caller config and env), and `dsh-storage-domain#domainTable` (plain declaration beside the already-safe `defineDomain`). The `packages/plus/{backup,bot-agent}` manifests drop their local `@types/react` / `@types/react-dom` devDependencies; the root provides them. `packages/plus/subagent-settings` is removed from the tree with its `tsconfig.base.json` path mappings, its `packages/plus` README rows, and its lockfile importer; `apply.spec.ts` keeps the profile-exclusion guards without reading the removed manifest. `discoverNpmBaselineManifests` excludes the Plus family's patterns, so `publish:npm-baseline` discovers only the official baseline. The synthetic published registry (`copyPublishedManifest` in `scripts/benchmark-npm-resolution.ts`) excludes `private: true` manifests: a private workspace never publishes, so `verify-npm-install-layout` does not demand the official release version from the private plus-line `code-runtime-python` package.

## Alternatives considered

**Move the Plus peers into dependencies at workspace ranges.** `pnpm pack` expands a workspace range to the current base version, collapsing the dual-compatibility range to one line; the patchset's consumers pin across base lines deliberately.

**Classify the five exports as peer-required.** The peer-dev expectation still demands workspace ranges, and the Plus publish model keeps concrete ranges; the exemption addresses the model mismatch directly. The reviewed exports are pure or plain-declaration values, which is the safe classification.

**Repair `subagent-settings` and register it in the aggregates.** `settleRun(SubagentRun)` and the current `settleRunResult(RunResultSettlement)` have different contracts, and the plugin injects a service the base no longer ships, so a repaired import still never activates. Completing the retirement is the smaller change.

## Consequences

The dependency-policy gate reports zero violations on the fork tree while the official packages keep the full topology and range enforcement. Plus manifests keep their published peer ranges under `--fix`. The Subagent Settings source stays recoverable from git history; the profile guards keep its name out of the composed profile. The baseline publisher no longer trips on the `@sparkelf` scope. The dual-release install-layout gate verifies the publishable set only.

## Related

- [Release family scope attribution](2026-12-07-release-family-scope-attribution.md)
- [Gate machinery mirror alignment](2026-12-01-gate-machinery-mirror-alignment.md)