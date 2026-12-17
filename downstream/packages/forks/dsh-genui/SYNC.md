# Syncing `@sparkelf/dsh-genui`

- Upstream: `omdsh-dev/dsh-genui`, tag `v0.18.2` (commit `23b5a282e8b3a7cedbd459eb71bba4efdf1976b6`).
  npm upstream package is `@changfenhuang/dsh-genui`; the unrelated `lhuans/dsh-genui`
  (`dsh-genui` on npm, 0.3.x line) is NOT this fork's upstream.
- Published target: 0.18.2-sparkelf.1.
- Version-line mapping: `0.17.0-sparkelf.x` ↔ upstream `v0.17.0`;
  `0.18.0-sparkelf.x` ↔ upstream `v0.18.0`; `0.18.2-sparkelf.1` ↔ upstream `v0.18.2`.

## Fork delta (kept)

- `qrcode` component with the session scan trigger (fork-only until upstream accepts it):
  `src/client/blocks/qrcode.tsx` + CSS, `src/plugin/qr-scan.ts`, the two scan
  routes in `src/plugin/index.ts`, `qrcode.react` dependency, and its tests/docs.
- Package scope rename `@changfenhuang/dsh-genui` -> `@sparkelf/dsh-genui`.
- `package.json`: name/version 0.18.2-sparkelf.1, repository (SparkElf/deepseek-harness-plus +
  directory), dependencies pinned to the plus host React line (`react` 19.3.1), and
  devDependencies `@deepseek-ai/*` kept on the monorepo `workspace:` protocol.
  peerDependencies: upstream v0.18.2 package set and supported range verbatim
  (18 DSH peers incl. optional `dsh-session-store`, no `dsh-client-store`;
  `^0.3.0-alpha.1 <0.4.0-0` covers the deployed `0.3.0-rc.2`), with
  `@deepseek-ai/cordis` kept as `workspace:~`; engines.dsh is upstream v0.18.2
  verbatim. `files` lists `README.zh.md` (not the deleted upstream `README.zh-CN.md`).
- `scripts`: `build` / `check` use `tsc-compat` and end with the fork-private
  `scripts/check-client-externals.mjs` gate; `scripts/check-host-api.mjs` keeps the
  monorepo `typescript-compiler` entry on top of upstream v0.18.2's executor detection.
- `vitest.config.ts` environment-only fixes for the monorepo workspace: alias the
  primitives package root/`client` to its shipped client source (the root is a Host
  stub), esbuild automatic JSX for that aliased TSX, and `testTimeout` 30s.
- Input-lag fix (plus PR #608): identity-stable computed resolution so a keystroke
  in an unrelated field does not rebuild the component tree.
  - `src/client/computed.ts`: return the original subtree/spec when no reference changed.
  - `src/client/GenuiBlock.tsx`: cache the last resolved spec by (source, values+formatted+locale) signature.
  - `src/client/blocks/forms.tsx`: register a non-blank initial value once at mount.
  - `tests/genui-input-lag.spec.tsx`: fork-private regression test.
- Single-item envelope fix: `src/client/spec.ts` `adoptSingleItemEnvelope` plus
  `tests/fence-single-item-envelope.spec.ts`.
- Monorepo overlays: `README.zh.md` + `README.i18n.yaml` pairing (upstream ships
  `README.zh-CN.md`, which stays deleted), root `i18n/zh.json`, `AGENTS.md`,
  `upstream.json`, this file, `scripts/{map,sidechat}-acceptance/README.zh.md`
  + pairing headers, and the fork-private `tests/fence-single-item-envelope.spec.ts`.
- Prose gate fix in `scripts/sidechat-acceptance/tests/independent-review.test.mjs`
  ("durable source evidence" for the concrete-terms gate).
- Internal screenshots stay local: `assets/demo-thumb.png` and the internal
  `docs/screenshots/*` are not re-added from upstream.
- `scripts/check-client-externals.mjs` (fork-private build gate, wired into
  `build` and `check`): the client bundle's factory requires must stay within
  the host module table; any foreign external reds the build.
- `tsdown.config.ts` EXTERNALS and `scripts/check-client-externals.mjs` ALLOWED
  also list `@deepseek-ai/dsh-client-ui-primitives/client`: the loader resolves
  `<row>/client` to the same module-table entry, and the monorepo sources import
  primitives through `/client`.

## Fixed in 0.18.0-sparkelf.2 (still required)

The v0.18.0 sync kept the fork's 0.17 `tsdown.config.ts` instead of taking
upstream's, dropping upstream's `twitterTextPlugin` / `TWITTER_TEXT_PACKAGES`
and the lib-half `deps`/`plugins` wiring. Without the plugin, twitter-text's
IDNA `require('punycode')` resolved to Node's deprecated builtin and stayed
external in `lib/client.js`; the host module table has no `punycode` row, so
the whole client import failed (`1 entry did not activate`) and every dsh-ui
fence fell back to a raw code block. sparkelf.2 restored the upstream config
verbatim (scope rename only): punycode pinned to twitter-text's own npm
dependency and bundled, core-js 2 polyfills emptied, standalone and lib halves
wired the same way. Upstream v0.18.2 did not touch `tsdown.config.ts`; the
externals gate makes the next drift fail the build instead of the conversation.

## Retired at v0.18.0 (now upstream)

- `tools?.schemas(scope)` -> `tools?.getAll(scope)` one-liner: upstream v0.18.0
  ships `tools?.getAll?.(scope) ?? tools?.schemas?.(scope)` (commit 743b0992).
- `tsdown.config.ts` bare `react-dom` external: upstream v0.18.0 EXTERNALS already
  lists `react-dom` and `react-dom/client` (commit 3945757e).
- `@floating-ui/react` devDep addition: upstream v0.18.0 now declares it.

## Deferred

- `site/` (the marketing showcase, 135 tracked files) is NOT shipped in the npm
  `files` list and is left at its current state this sync; its U18 content refresh
  plus pairing/security overlays is a separate follow-up.

## Sync steps

1. Fetch upstream tag tree (`omdsh-dev/dsh-genui` v0.18.2).
2. Scratch git repo: branch at base tag v0.18.0, overlay the monorepo fork tree
   (excluding `node_modules`, `lib`, `site`, lockfiles) as "ours", then merge the
   new upstream tag; resolve conflicts.
3. Keep the fork overlays above, sweep the scope, update version / CHANGELOG /
   `upstream.json` / README pair.
4. Copy the merged tree back to the monorepo worktree fork dir (site untouched).
5. `pnpm install` (workspace links pick up changed devDeps), then `pnpm --filter
   @sparkelf/dsh-genui run build` (runs `tsc-compat`, `tsdown`, and
   `check-client-externals`) and the focused vitest suite.
- Do not copy `node_modules/`, `pnpm-lock.yaml`, or `pnpm-workspace.yaml` from upstream.
