# Agent Note: task-bus React 19 single copy and fork /client module-table entries

Status: implemented

English | [中文](2026-12-11-taskbus-react19-and-fork-client-face-externals.zh.md)

## Problem

Two debts remained on the CI-green path after the fork test-layer alignment ([fork runtime test layer realigned to the current base](2026-12-10-fork-runtime-test-layer-aligned-to-current-base.md)):

- `@sparkelf/dsh-task-bus` typecheck reported 21 errors in `src/client/index.tsx`: its devDependencies pinned React 18 (`react ^18.2.0`, `@types/react ~18.3.1`) while the workspace packages it imports ship React 19 declarations. 20 were TS2786 ("cannot be used as a JSX component") from the two React type copies (React 19 `ReactNode` includes `bigint`, and its `ReactPortal` is a `ReactNode`); one was a genuine TS2322 — `SegmentedTabs` inferred `Value = string`, so `onChange={setTab}` (`Dispatch<SetStateAction<TaskTab>>`) did not match `(value: string) => void`.
- The better-sidebar and genui fork `tsdown` builds failed the client-bundle purity gate on `@deepseek-ai/dsh-client-ui-primitives/client`. The fork sources import the primitives package through `/client` (the repository naming rule for the hand-written package roots, [client packages as immediately dynamic plugins](../../archived/architecture/2026-11-27-client-packages-as-immediately-dynamic-plugins.md)), while the fork whitelists listed only the package root and matched specifiers exactly. The official preset covers `<row>/client` through `coversRequest`, and the runtime module table resolves it to the same row (`resolveModuleId` strips the suffix).

## Decision

- task-bus joins the base's React 19 single copy: devDependencies pin `react`/`react-dom` 19.3.1 and `@types/react` 19.3.2 / `@types/react-dom` 19.3.0, the same copies the forks use. The React 19 consequences are fixed at the source: the `JSX` namespace is imported from `react` (React 19 types remove the global `JSX` namespace), and `SegmentedTabs` receives the explicit type argument `<TaskTab>` so `onChange` keeps the narrowed tab union. The package tsconfig and its strictness are unchanged.
- The `/client` face of the primitives row becomes an explicit whitelist entry in every mirror of the root row: better-sidebar's `tsdown.config.ts` `CLIENT_EXTERNALS`, its runtime chunk require table `CHUNK_EXTERNALS` (`src/client/chunk-loader.ts` — the built editor chunk requires the `/client` specifier), the two test pins (`tests/chunk-loader.spec.ts` externals contract, `tests/manifest-consistency.spec.ts` `CLIENT_REQUIRE_ALLOWED`), and genui's `tsdown.config.ts` `EXTERNALS` plus `scripts/check-client-externals.mjs` `ALLOWED` ([genui sync dropped the twitter-text plugin](2026-12-09-genui-sync-dropped-twitter-text-plugin.md) owns that gate).
- Judgment: the rejected value import is host-external semantics — `/client` names the same module-table row as the root, answered by the loader's `require` — so the whitelists gain the entry instead of rewriting the fork import sites to the root spelling. The purity gates keep their exact-match semantics: every other `@deepseek-ai` value import, including other subpaths of whitelisted rows, still fails the build.

## Alternatives considered

**Rewrite the fork imports to the package-root spelling.** Rejected: repository code names `ui-slots`/`ui-primitives`/`ui-dockkit` through `/client`; the root spelling is the compatibility face for code outside the repository. Rewriting the import sites would move the forks off the repository convention to satisfy a stale whitelist.

**Teach the fork gates a suffix-coverage predicate (mirror `coversRequest`).** Rejected for this round: it changes gate logic and needs its own rejection tests; the explicit entries keep the hand-written mirrors exact-match and fail-closed with the smallest diff. A future `/client` import of another whitelisted row fails the build loudly and gains its own entry.

**Loosen task-bus strictness or dedupe React to 18.** Rejected: the errors are version drift, not strictness; the base and the forks render on React 19, and a root-wide dedupe to 18 would drag the base client suites off their copy (the [fork runtime test layer](2026-12-10-fork-runtime-test-layer-aligned-to-current-base.md) note records the same choice).

## Consequences

task-bus typechecks with zero errors on both tsrs and the package's own `tsc` script, and its tsdown build passes. The better-sidebar and genui build chains (tsc + tsdown + genui's externals gate) pass; the built editor chunk's `require("@deepseek-ai/dsh-client-ui-primitives/client")` is answered by the chunk loader's table with the same module identity the core bundle uses. The whitelist mirrors stay exact-match: the `/client` face of any other row needs an explicit entry when a fork first imports it.

## Verification

Worktree `dsh-plus-taskbus-purity` (origin/master plus256-source-base). Baseline reproduced before the change: task-bus `tsc-compat --noEmit -p tsconfig.json` 21 errors (20 TS2786 + 1 TS2322); standalone `tsdown` in each fork red on the purity gate. After the change: task-bus typecheck exit 0 (tsrs and `pnpm run typecheck`), `tsdown` exit 0, package `vitest run` 3 passed; better-sidebar `pnpm run build` exit 0, `tsc-compat --noEmit` exit 0, chunk-artifact 3 passed (package cwd against the built lib), chunk-loader 21 + manifest-consistency 9 + primitives-exports 4 passed (root lane); genui `clean.mjs` + `tsc-compat -p tsconfig.json` + `tsdown` + `check-client-externals.mjs` exit 0 (5 external rows including the `/client` face), dom-fence + genui-diff-labels + fence-content-preservation passed; `scripts/client-bundle-purity.spec.ts` passed (official preset unchanged); worktree aggregate `pnpm run typecheck` 5 gates passed.
