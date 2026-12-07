# Agent Note: A hygiene gate rejects compiler output under package src

Status: implemented

English | [中文](2026-12-07-src-no-artifacts-gate.zh.md)

## Problem

The source plane and the artifact plane never mix, but nothing enforced the boundary: a compiler misconfiguration can emit `.js`, `.d.ts`, and `.map` into `packages/<group>/<pkg>/src/` beside the `.ts` sources, and the emit can be committed. Directory-entry resolution prefers the `.js` file, so a clean tree loads the stale compiled entry instead of the TypeScript source, and a `.js` importer falls out of the tsconfig `paths` facade onto Node resolution. The skill package carried committed `index.js`/`error.js` output with declarations and source maps; a fresh CI tree without built `lib/` failed on the first bare cordis import.

## Decision

`verify-src-no-artifacts` (`pnpm run verify-src-no-artifacts`, the `src-no-artifacts` leaf of `pnpm run hygiene` and the CI static aggregate) scans the Git index plus unignored worktree files and rejects every `.js`, `.cjs`, `.mjs`, `.d.ts`, and `.map` under a package `src/` except two declared source forms:

- an ambient `.d.ts` declaration with no same-stem `.ts`, `.tsx`, `.js`, `.cjs`, or `.mjs` beside it — CSS-module and untyped-dependency declarations;
- the hand-written Host entries in `HAND_WRITTEN_HOST_ENTRIES` (the `src/index.js` of ui-dockkit, ui-primitives, and ui-slots), each the empty `apply` of an `immediately` Client row whose directory has no `index.ts`, so tsx resolves the package root to the `.js` file and the Host Loader never evaluates the browser-only `client/index.ts`; tsdown builds the file into `lib/index.js`. A same-stem TypeScript source beside an entry voids the admission.

A `.map` file is always output. The scan refuses an empty listing, a listing without TypeScript package sources, a stale Host-entry list, and a pathspec that leaves out package sources on disk. The skill package's build emits declarations into `lib/types` (tsc) and bundles into `lib/` (tsdown), which the package exports name; its `src/` carries only TypeScript sources.

## Alternatives considered

**Whitelist every legitimate file by exact path.** Rejected: every ambient declaration across the client packages would need an entry, and each new client package's `css-modules.d.ts` would red the gate until whitelisted. The same-stem sibling test admits the ambient form structurally; the exact-path list stays for the three JavaScript entries whose admission rests on a documented premise.

**Flag every `.js`/`.d.ts`/`.map` under `src/` with no admission.** Rejected: the three Host entries are load-bearing for the source-launched Host, and ambient declarations are TypeScript source, not output.

**Rely on `.gitignore` to keep output out of `src/`.** Rejected: an ignore pattern hides an untracked emit but cannot untrack a committed artifact. The scan reads `--cached --others --exclude-standard`, so a tracked artifact is caught even when an ignore pattern later names it, and an uncommitted emit is caught before it is tracked.

## Consequences

A tsc or tsdown misconfiguration that emits into `src/` fails the hygiene aggregate and the CI static lane before merge, naming each file and its output kind. A new hand-written JavaScript entry under `src/` joins `HAND_WRITTEN_HOST_ENTRIES` with its premise documented; removing a listed entry prunes the list in the same change, or the scan refuses the stale list.

## Testing

`scripts/verify-src-no-artifacts.spec.ts` covers each rejected form (compiled JavaScript and declarations beside `.ts`/`.tsx` sources, source maps, `.cjs`/`.mjs`, nested entries, a Host entry that gains a TypeScript sibling, unlisted JavaScript), each admitted form, and the non-candidate paths. Disposable Git repositories prove a committed artifact, an uncommitted emit, and a tracked-but-later-ignored artifact are all caught while a clean tree passes, and the corpus guards refuse an empty, narrowed, or stale scan. The current-tree assertion holds the repository at zero violations.

## Related

- [Skill src artifacts hijack source resolution](../bug-fix/2026-12-07-skill-src-artifacts-hijack-source-resolution.md) — the incident and removal this gate keeps from recurring.
- [dsh source launch runs through tsx's ESM-only hook](../architecture/2026-07-29-dsh-source-launch-tsx-esm.md) — the source-launch contract the hand-written Host entries serve.
