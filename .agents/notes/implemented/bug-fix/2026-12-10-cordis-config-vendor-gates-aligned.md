# Agent Note: Cordis-config profile declaration surface and vendor contract alignment

Status: implemented

English | [中文](2026-12-10-cordis-config-vendor-gates-aligned.zh.md)

## Problem

Two CI checks stayed red on master after the [three-red close](2026-12-10-ci-baseline-three-reds-aligned.md), recorded there as remaining baseline debt. `verify-cordis-config` reported eleven errors: seven `packages/bundle/plus/cordis.patch.yml` rows named packages absent from the bundle's `dependencies`/`optionalDependencies`, the `github-review` CLI example named two webhook packages absent from the app resolution surface, an E2B composition fixture imported `@deepseek-ai/dsh-brand` without declaring it, and `@sparkelf/dsh-bot-agent` had no `tsconfig.base.json` paths mapping. `rescope-vendor:check` reported the `root-agents-vendored-name-contract` exact edit as neither pending nor cleanly applied: the root `AGENTS.md` vendored-name sentence had drifted to a third form claiming vendored packages are `private: true`, while `vendor/cordis` publishes with `publishConfig.access: public` and no private flag.

## Decision

The Plus distribution owns its patch-row packages through `dshPlus.profile.dependencies`, the apply-owned profile install table, not through the bundle's npm `dependencies`. `verify-plus-governance` pins every profile entry to an exact version and forbids a package from owning both the bundle and the profile surface at once, so the seven rows are already declared on a governed surface. `verify-cordis-config` now accepts that table as a second declaration surface for a bundle whose manifest carries `dshPlus.profile.dependencies`: `bundlePluginDependencyErrors` merges the profile package names into the accepted set and names the surface in its diagnostic. This is the third gate-semantics coordination after the [three-red close](2026-12-10-ci-baseline-three-reds-aligned.md) admitted `workspace:*` in `verify-plus-governance` and grew `OPTIONAL_CAPABILITY_PACKAGES` for the experimental-isolation exception; the guard still rejects a row declared on neither surface, and a spec asserts both the accepted profile-declared row and the rejected undeclared row.

The root `AGENTS.md` vendored-name sentence aligns to the `root-agents-vendored-name-contract` exact edit's recorded post-state, restoring the published-vendor fact the drift had reversed. The `github-review` example retires from `apps/cli/config/examples/`: the [experimental-package composition upgrade guide](../../../../docs/upgrade-guide/v0.2.1-alpha.1/experimental-package-composition/guide.md) directs readers to the adapter-distributed example, `packages/experimental/webhook-github/examples/github-review/` already carries the newer overlay and rule module, and `packageFileExtras` publishes that adapter example. The user guide points at the adapter path and states the CLI omits the webhook pair. The E2B fixture declares `@deepseek-ai/dsh-brand` as a `workspace:*` devDependency, `tsconfig.base.json` maps `@sparkelf/dsh-bot-agent` and its `/client` subpath to source, and the vendoring cookbook's dependency-tree example names the rescoped packages consistently.

## Alternatives considered

**Declare the seven rows in the Plus bundle's `dependencies`.** Rejected: `verify-plus-governance` refuses a package with two dependency owners, and the two experimental-directory packages (`dsh-tool-session-query`, `dsh-client-ui-office-frame-forwarding`) would also trip the experimental-isolation check, whose Plus offering list is pinned by spec to the capability interview's mounts.

**Move the seven rows from `dshPlus.profile.dependencies` into the bundle `dependencies`.** Rejected: it changes the profile install ownership and the release chain, and the two experimental packages still trip isolation.

**Run `rescope-vendor --apply` to clear the residue the exact-edit fix exposes.** Rejected: the codemod's generic pass would rewrite product data and legitimate upstream references — an agent-preset id `'cordis'`, a comment contrasting the public `schemastery` package, a historical design document — and rename the better-sidebar fork's registry-range devDependencies to scoped names whose ranges no longer match the workspace version. The eleven better-sidebar residue files belong to the fork runtime-alignment work, which owns the preset-id/package-name disambiguation and the `workspace:~` devDependency alignment; this change clears only the cookbook example and the root contract.

## Consequences

`verify-cordis-config` passes on a clean tree without depending on built `lib/`. The Plus bundle's two declaration surfaces stay mutually exclusive under governance, and the cordis-config guard now reads both. `rescope-vendor:check` clears the root contract exact edit and the cookbook residue; the better-sidebar fork residue clears with the fork runtime-alignment change, and the check is fully green once both land. The CLI no longer ships a webhook example whose packages its installation omits.

## Verification

`verify-cordis-config` reports 496 config files passed; `verify-cordis-config.spec.ts` 18/18 including the profile-surface positive and negative cases; `verify-plus-governance`, `verify-doc-budgets`, and the `github-review` and cookbook translation pairs pass; `check-workspace-constraints` adds no error beyond the local untracked build-residue directories. `rescope-vendor:check` residue converges to the eleven better-sidebar files owned by the fork runtime-alignment change.

## Related

- [CI baseline three reds close](2026-12-10-ci-baseline-three-reds-aligned.md) — the companion that disclosed these two reds and owns the first two gate coordinations.
- [Monorepo baseline debts aligned](2026-12-10-monorepo-baseline-debts-aligned.md) — the downstream alignment authority the fork residue follows.