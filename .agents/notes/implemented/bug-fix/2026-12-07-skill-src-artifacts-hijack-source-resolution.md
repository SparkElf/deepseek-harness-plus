# Agent Note: Skill src compiled artifacts hijack source resolution

Status: implemented

English | [中文](2026-12-07-skill-src-artifacts-hijack-source-resolution.zh.md)

## Problem

After #579 replaced `vite-tsconfig-paths` with Vite 8 native `resolve.tsconfigPaths`, the node22/24 static/darwin/linux CI lanes failed within about a minute: collecting `packages/workflow/workflow-ptc/tests/source-runtime.compat.spec.ts` threw `Failed to resolve entry for package "@deepseek-ai/cordis"` at `packages/skill/skill/src/index.ts:13`. Fresh CI trees carry no built `vendor/cordis/lib`, which the package `exports` point at.

`packages/skill/skill/src` shipped committed compiled artifacts (`index.js`, `index.d.ts`, their maps, and the `error.*` equivalents) next to the TypeScript source, introduced by the #500 base re-fork. The `tsconfig.base.json` paths mapping for `@deepseek-ai/dsh-skill` targets the `src` directory, and Vite's directory-entry resolution prefers `.js` over `.ts`, so the import loaded the compiled `src/index.js`. Native `tsconfigPaths` applies path mappings only to importers inside a tsconfig project; a `.js` importer falls through to node resolution, whose package `exports` resolve to `lib/`. The first bare import from that compiled file (`@deepseek-ai/cordis`) therefore failed on any tree without built `lib/`. The former `vite-tsconfig-paths` plugin applied the base paths map to every importer regardless of extension, which masked the artifacts.

## Decision

The eight committed build artifacts are removed from `packages/skill/skill/src`; only `index.ts` and `error.ts` remain. The directory mapping now resolves to `src/index.ts`, every importer in the compat chain is TypeScript source under the paths map, and `@deepseek-ai/cordis` resolves to `vendor/cordis/src` on a clean tree without a prior build. The vitest configuration is unchanged: #579's native `tsconfigPaths` stays.

## Alternatives considered

- **Alias `@deepseek-ai/cordis` to `vendor/cordis/src/index.ts` in the vitest config.** The alias fixes only the first failing specifier: the compiled JS importer still resolves its other bare imports (`@deepseek-ai/dsh-scope`, `@deepseek-ai/schemastery`, `@deepseek-ai/dsh-util-values`) through node `exports` to missing `lib/`, moving the failure instead of fixing it. Aliasing every workspace package duplicates the paths map inside the test config.
- **Restore `vite-tsconfig-paths`.** Regresses #579's native-resolution intent and keeps masking artifact contamination in source directories.
- **Reorder `resolve.extensions` to prefer `.ts`.** Changes resolution semantics for every `node_modules` package, not just workspace source; the blast radius is repository-wide.

## Consequences

The Node compatibility matrix smoke runs on fresh trees again, and the skill package's published `files` no longer ship stale compiled artifacts inside `src`. The source/artifact plane separation holds for this package.

## Deferred

Other packages still carry committed compiled artifacts inside `src` (for example `packages/client/ui-primitives`, `packages/client/ui-dockkit`, `packages/web/tool-web`, `packages/plus/bot-agent`); each is a latent instance of the same hijack and needs its own cleanup. A hygiene gate rejecting committed build artifacts inside `src` would prevent recurrence.

## Testing

Clean-tree reproduction (temporarily moving `vendor/cordis/lib` aside): before the removal, collection fails with the CI-verbatim entry error; after it, `source-runtime.compat.spec.ts` passes 3/3. The affected suites (`packages/workflow/workflow-ptc`, `packages/skill/*`, `packages/sandbox/sandbox-local`, `packages/sandbox/sandbox-windows-acl`) pass locally: 438 passed, 72 skipped.

## Related

The native-resolution migration that exposed this defect: [vitest/oxlint native and mirror optimizations](../process/2026-12-07-vitest-oxlint-native-mirror-optimizations.md).
