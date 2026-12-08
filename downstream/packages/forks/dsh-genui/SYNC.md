# Syncing `@sparkelf/dsh-genui`

- Upstream: `omdsh-dev/dsh-genui`, tag `v0.18.0` (commit `40a9050620778887ad8c62bd172e0d1244cf8e39`).
  npm upstream package is `@changfenhuang/dsh-genui`; the unrelated `lhuans/dsh-genui`
  (`dsh-genui` on npm, 0.3.x line) is NOT this fork's upstream.
- Published target: 0.18.0-sparkelf.1.
- Version-line mapping: `0.17.0-sparkelf.x` ↔ upstream `v0.17.0`;
  `0.18.0-sparkelf.1` ↔ upstream `v0.18.0`.

## Fork delta (kept)

- Package scope rename `@changfenhuang/dsh-genui` -> `@sparkelf/dsh-genui`.
- `package.json`: name/version, repository (SparkElf/deepseek-harness-plus +
  directory), and devDependencies `@deepseek-ai/dsh-*` pinned to the deployment
  base `0.2.3-alpha.3` (upstream pins `0.2.1-rc.3`). peerDependencies/engines and
  the new `twitter-text` / `@types/twitter-text` devDeps are taken from upstream
  v0.18.0 verbatim (their widened ranges admit `0.2.3-alpha.2+`, covering alpha.3).
- `vitest.config.ts` environment-only fixes for base alpha.3: alias the primitives
  package root to its shipped client source (the root became a Host stub), esbuild
  automatic JSX for that aliased TSX, and `testTimeout` 30s.
- Input-lag fix (plus PR #608): identity-stable computed resolution so a keystroke
  in an unrelated field does not rebuild the component tree.
  - `src/client/computed.ts`: return the original subtree/spec when no reference changed.
  - `src/client/GenuiBlock.tsx`: cache the last resolved spec by (source, values+formatted+locale) signature.
  - `src/client/blocks/forms.tsx`: register a non-blank initial value once at mount.
  - `tests/genui-input-lag.spec.tsx`: fork-private regression test.
- Monorepo overlays: `README.zh.md` + `README.i18n.yaml` pairing (upstream ships
  `README.zh-CN.md`), root `i18n/zh.json`, `AGENTS.md`, `upstream.json`, this file,
  `scripts/{map,sidechat}-acceptance/README.zh.md` + pairing headers, and the
  fork-private `tests/fence-single-item-envelope.spec.ts`.
- Prose gate fix in `scripts/sidechat-acceptance/tests/independent-review.test.mjs`
  ("durable source evidence" for the concrete-terms gate).
- Internal screenshots stay local: `assets/demo-thumb.png` and the internal
  `docs/screenshots/*` are not re-added from upstream.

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

1. Fetch upstream tag tree (`omdsh-dev/dsh-genui` v0.18.0).
2. Replace `src`, `tests`, `scripts`, shipped `docs`, `assets`, and root functional
   files from upstream; delete files absent upstream except the fork overlays above.
3. Sweep the scope; 3-way-merge the input-lag fix onto the new `src`
   (base = upstream v0.17.0, current = v0.18.0, other = fork).
4. Apply the `package.json` / `vitest.config.ts` overlays; update `upstream.json`.
5. Bring `README.zh.md` along with the upstream `README.md` delta; re-record pairing.
6. `pnpm install` (lockfile picks up twitter-text), then `tsc -p tsconfig.json && tsdown`
   and the focused vitest suite.
- Do not copy `node_modules/`, `pnpm-lock.yaml`, or `pnpm-workspace.yaml` from upstream.