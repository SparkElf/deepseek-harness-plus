# Agent Note: Fork runtime test layer realigned to the current base

Status: implemented

English | [中文](2026-12-10-fork-runtime-test-layer-aligned-to-current-base.zh.md)

## Problem

After the plugins were folded into the monorepo (#758) and the downstream `tsc` sweep was aligned (#771), the fork suites inside the root coverage gate still carried a runtime-test layer written against the old standalone fork base. A clean root `vitest run downstream/packages/forks` failed 342 of 513 files. The failures were consumer drift, not product regressions: the forks resolved workspace packages through `node_modules` (their tsconfigs sit outside the root reference graph) whose built `/client` face is a host-loader chunk (`window.__ModuleLoader__.load`), not an importable module; the forks pinned React 18 while the base ships React 19; `Session`/`SessionStore` became type-only in `@deepseek-ai/dsh-session` with the runtime class moved to `@deepseek-ai/dsh-session-store`; the DOM suites relied on the fork-local vitest's global jsdom environment and `setup.ts` (zh locale pin, rAF/PointerEvent polyfills) that the root lane does not load; many fixtures resolved paths from `process.cwd()` (the fork root in the standalone repo, the monorepo root under the gate); and several base contracts moved (the subagent descriptor snapshot records identity only, the working-directory projection reads `workspace-root/change`, jsdom 29 drops `AnimationEvent` and rejects `calc()` inside `rgba()`).

## Decision

Realign the whole fork consumer layer to the upstream self-consistent mechanisms instead of patching individual call sites, and close the gate-machinery gap that let the drift survive:

- The root vitest config gains `clientSourceAliases`, mapping every `packages/client/*` `/client` subpath to its shipped `src/client/index.ts` — the same target the reference-graph `paths` already give `packages/*` importers — so fork suites render real components instead of the host-loader chunk. A `globalSetup` (`scripts/vitest-prepare-downstream.ts`) generates better-sidebar's gitignored mermaid frame asset through the fork's own script when a `--ignore-scripts` install skipped it; the asset is never committed.
- The genui and better-sidebar forks move to the base's React 19 single copy (`react`/`react-dom`/`@types` aligned, better-sidebar's `react`→`@types/react` tsconfig paths removed because Vite applied them at runtime). React 19 consequences are fixed at the source: `inert` becomes a boolean prop, `useRef` carries an explicit initial value and `RefObject<T | null>` annotations, `react-dom/test-utils` `Simulate` becomes `fireEvent`, and the genui test setup polyfills `AnimationEvent` (React 19 feature-detects it before attaching the delegated `animationend` listener).
- Session construction in tests moves to `@deepseek-ai/dsh-agent-loop-testkit` (`createLiveSession`, `createUnpublishedSession`, `replaySessionFixture`) over a mounted `MemorySessionDataService`; the agent-loop composition mounts `SessionProjectionRegistry`, `MemorySessionDataService` and the native tool registry, and tool execution uses the batch `tools.execute({ calls })` face.
- Every DOM spec carries its own `// @vitest-environment jsdom` pragma and imports the fork `setup.ts`; `process.cwd()` fixtures resolve from the package root through `dirname(dirname(fileURLToPath(import.meta.url)))` (the jsdom global `URL` is not a Node file URL), and the better-sidebar smoke integrations run against a controlled fixture git repository rather than the ambient monorepo checkout.
- Base contract drift is followed: the subagent descriptor snapshot carries identity only (`mode`/`provider`/`label`), the sidechat boundary stamps `workspace-root/change` (active-worktree reads both spellings for cold logs), `readMermaidThemeColor` folds `calc()` arithmetic itself (jsdom's CSSOM rejects a color whose alpha still carries `calc()`), the mermaid frame build aliases KaTeX to the fork's secured copy, and the quant suites declare a 30s `testTimeout` (the plugin-entry transform is heavy; `node:test` ran without a timeout).
- The better-sidebar rescope-vendor residuals are closed per case: real package references rescope to `@deepseek-ai/cordis`/`@deepseek-ai/cordis-plugin-loader`, the `cordis` agent-preset id and the market guard token stay product data through `GENERIC_SKIPS`, and the historical design record keeps its write-time spelling. The host-runtime-import guard narrows from a blanket package ban to flagging only symbols the package does not export at runtime (the branded type-only symbols), which is the actual host-surface hazard.

## Alternatives considered

**Add the forks to the root tsconfig reference graph.** Rejected: the aggregates compile every referenced project under the base strict face, which the fork sources do not pass; the alias gives fork importers the same source target without forcing the forks into the base typecheck program.

**Keep the forks on React 18 and dedupe React in the root config.** Rejected: a root-wide dedupe to the fork's React 18 would drag the base client suites off their React 19 copy; aligning the forks to the base's single React 19 keeps one dispatcher across the program and follows better-sidebar's own "raise the floor, no runtime compat layer" rule.

**Commit the generated mermaid frame asset.** Rejected: it is a 3.3 MB build artifact; the gate prep regenerates it through the fork's existing script, keeping the artifact plane out of version control.

**Weaken the failing guards (descriptor composition fields, host-runtime-import package ban, smoke ambient repo).** Rejected: each guard is corrected to its real intent — the descriptor contract the base now writes, the runtime-export hazard the host surface actually carries, and a controlled repository fixture — rather than relaxing the assertion to match drifted output.

## Consequences

The root coverage gate's fork inventory is green: 511 of 513 files pass (2 skipped), 6154 tests pass. The base client suites are unchanged (the alias targets the same source the reference graph already resolves; ui-primitives/ui-slots show the identical pre-existing fresh-worktree CSS baseline with and without the change). The forks ship React 19 and the current base session/descriptor/working-directory contracts. The better-sidebar fork `tsc` still carries pre-existing baseline reds unrelated to this round (plain `.css` side-effect declarations under the TS7 compiler, the `@deepseek-ai/dsh-llm/brand` subpath, `Uint32Array<ArrayBufferLike>` and `IntersectionObserver.scrollMargin` DOM-lib drift); those files are untouched here and remain separate fork build debt.

## Verification

Root `vitest run downstream/packages/forks --maxWorkers=1`: 511 passed / 2 skipped, 6154 tests passed / 42 skipped, exit 0 (from a 342-file failure baseline). Base non-regression: `packages/client/ui-primitives/tests` + `ui-slots/tests` give 33 failed / 2364 passed both with the master vitest config and with this change (the 33 are the pre-existing fresh-worktree CSS baseline). `tsc-compat --noEmit -p downstream/packages/forks/dsh-genui/tsconfig.json` exits 0; the better-sidebar `tsc` residuals are confirmed pre-existing by `git diff` (the offending files carry no change in this round).
