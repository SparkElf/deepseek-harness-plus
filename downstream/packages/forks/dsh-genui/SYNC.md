# Syncing `@sparkelf/dsh-genui`

- Upstream: `omdsh-dev/dsh-genui`, tag `v0.22.0` (commit `c61850303a8cadf5f47f31c1133ffc58ae27442b`).
  npm upstream package is `@changfenhuang/dsh-genui`; the unrelated `lhuans/dsh-genui`
  (`dsh-genui` on npm, 0.3.x line) is NOT this fork's upstream.
- Published target: 0.22.0-sparkelf.2.
- Version-line mapping: `0.18.2-sparkelf.x` ↔ upstream `v0.18.2`;
  `0.22.0-sparkelf.x` ↔ upstream `v0.22.0`.

## Fork delta (kept at v0.22.0)

- Package scope rename `@changfenhuang/dsh-genui` -> `@sparkelf/dsh-genui`, including the
  bundled asset route `/plugins/@sparkelf/dsh-genui/assets`, module ids, session source kind
  and documentation examples.
- `package.json`: name/version 0.22.0-sparkelf.2, repository (SparkElf/deepseek-harness-plus +
  directory), dependencies pinned to the plus host React line (`react` 19.3.1, `react-dom`
  19.3.1, `@types/react` 19.3.2, `@types/react-dom` 19.3.0), and devDependencies
  `@deepseek-ai/*` kept on the monorepo `workspace:` protocol. Upstream v0.22.0's new
  `@deepseek-ai/schemastery` dependency, DSH 0.4 peer range, optional `dsh-settings` /
  `dsh-client-ui-settings` peers and updated `files` (including `SKILL.compact.md`,
  `docs/usage.md`, `scripts/genui-usage.mjs`) are adopted; `README.zh.md` and
  `references/**/*` are kept in `files`, `README.zh-CN.md` stays deleted. `pnpm@11.7.0`,
  engines and `packageManager` stay on the fork/monorepo line.
- `scripts`: `build` / `check` use `tsc-compat`; `build` ends with fork-private
  `scripts/check-client-externals.mjs`; `check` runs that gate and upstream's
  `check-usage.mjs`; `typecheck` is `tsc-compat --noEmit`. `scripts/check-host-api.mjs`
  keeps the monorepo `typescript-compiler` entry (`compilerInvocation` /
  `resolveCommandCompiler`) on top of upstream v0.22.0's projection/agent peer probing.
- `vitest.config.ts` environment-only fixes for the monorepo workspace: alias the
  primitives package root/`client` to its shipped client source (the root is a Host
  stub), esbuild automatic JSX for that aliased TSX, and `testTimeout` 30s.
- Tool-group unlock gating (fork-private enhancement): `render_ui` and `validate_dsh_ui` carry
  `group: 'genui'` + `disclosure: { default: 'hidden', unlockBy: ['skill:genui'] }`;
  `src/plugin/index.ts` parses top-level `sections` from bundled skill frontmatter and
  exposes `metadata.sections`; both `SKILL.md` and `SKILL.compact.md` declare
  `references/tools.md` / `tools: [genui]`, with local unlock guidance and the
  `references/**/*` package payload. Upstream v0.22.0 has no equivalent gate.
- Input-lag fix: upstream v0.22.0's `src/client/computed.ts` adopted write-on-copy
  structure sharing (equivalent to and broader than the fork change, including
  `$computed` refs), so that file is taken from upstream. The fork keeps
  `src/client/blocks/forms.tsx`'s mount-only non-blank initial registration and
  `tests/genui-input-lag.spec.tsx` as the regression contract.
- Single-item envelope fix: `src/client/spec.ts` `adoptSingleItemEnvelope` plus
  `tests/fence-single-item-envelope.spec.ts`; `src/client/parse-partial.ts` calls it
  before bare-root wrapping. Upstream v0.22.0 still rejects `items` as a single object.
- Monorepo test/runtime adaptations: local jsdom environment + `tests/setup.ts` imports
  on suites that gained them for the workspace, `PKG_ROOT` path resolution for tests run
  from the repo root, `tests/setup.ts` AnimationEvent polyfill, and the Mermaid CSS
  `calc()` evaluator in `src/client/mermaid-colors.ts`.
- Monorepo overlays: `README.zh.md` + `README.i18n.yaml` pairing, root `i18n/zh.json`,
  `AGENTS.md`, `upstream.json`, this file, `scripts/{map,sidechat}-acceptance/README.zh.md`
  + pairing headers, `CHANGELOG_EN.md`, and `references/tools.md`.
- Internal screenshots stay local: `assets/demo-thumb.png` and the internal
  `docs/screenshots/*` are not re-added from upstream.
- `scripts/check-client-externals.mjs` (fork-private build gate, wired into `build` and
  `check`): the client bundle's factory requires must stay within the host module table;
  any foreign external reds the build. `tsdown.config.ts` EXTERNALS and the gate's
  ALLOWED list still include `@deepseek-ai/dsh-client-ui-primitives/client`.
- `src/plugin/prompt-order.ts` is taken from upstream v0.22.0: its fixed
  `GENUI_PROMPT_ORDER = 9900` is the DSH 0.4 replacement for the removed
  `systemPrompt.getSectionOrder('STRUCTURED_OUTPUT')` call. The earlier inline 9900
  adaptation in `dsh-go-native.ts` / `index.ts` is retired in favour of this shared
  constant.

## Fixed in 0.18.0-sparkelf.2 (still required)

The v0.18.0 sync kept the fork's 0.17 `tsdown.config.ts` instead of taking
upstream's, dropping upstream's `twitterTextPlugin` / `TWITTER_TEXT_PACKAGES`
and the lib-half `deps`/`plugins` wiring. Without the plugin, twitter-text's
IDNA `require('punycode')` resolved to Node's deprecated builtin and stayed
external in `lib/client.js`; the host module table has no `punycode` row, so
the whole client import failed (`1 entry did not activate`) and every dsh-ui
fence fell back to a raw code block. The fork keeps upstream v0.22.0's plugin
wiring (scope id only) so punycode stays bundled and core-js 2 polyfills are
emptied; standalone and lib halves remain wired the same way. The externals
gate makes the next drift fail the build instead of the conversation.

## Retired at v0.22.0 (now upstream or superseded)

- DSH 0.4 alpha prompt-order workaround (earlier fork adaptation): upstream v0.22.0
  ships `src/plugin/prompt-order.ts` with the same fixed 9900 allocation and
  volatile-config-safe `fenceOn()` wiring.
- Fork-only `qrcode` component/scan implementation and its old tests: upstream
  v0.19+ owns `src/client/blocks/qrcode.tsx`, `src/plugin/qr-scan.ts`, engine
  routes and tests, with owner mint confirmation, scan-page POST confirmation,
  read-only HEAD/preview, 10-minute default TTL, live `publicOrigin`/`qrScanTtlMs`
  and a bounded token store. `qrcode.react` remains a dependency.
- Fork-only `fenceSection: 'strict'`, `customPrompt` / `promptMode`, usage
  reporting/API/CLI and the settings page: upstream v0.19–v0.22 now ships these
  implementations and tests; the fork consumes them.
- Older retired items (tools?.getAll fallback, react-dom externals,
  @floating-ui/react devDep) remain upstream-owned since v0.18.0.

## Deferred

- `site/` (the marketing showcase) is NOT shipped in the npm `files` list and is
  left at its current state this sync; its content refresh plus pairing/security
  overlays is a separate follow-up.
- `README.md` / `README.zh.md` keep the fork's existing local demo-thumbnail workaround
  because `assets/demo-thumb.png` stays out of the repo; upstream v0.22.0's new
  configuration/usage sections are translated/ported and the pairing record is updated.

## Sync steps

1. Fetch upstream tag tree (`omdsh-dev/dsh-genui` v0.22.0; base v0.18.2).
2. Scratch git repo: branch at base tag v0.18.2, overlay the monorepo fork tree
   (excluding `node_modules`, `lib`, `site`, `.git`, lockfiles) as "ours", commit a
   synthetic "theirs" tree from the v0.22.0 archive, then merge; resolve conflicts.
3. Keep the fork overlays above, sweep the scope, update version / CHANGELOG /
   `CHANGELOG_EN.md` / `upstream.json` / README pair + `README.i18n.yaml`.
4. Copy the merged tree back to the monorepo worktree fork dir (`site` untouched).
5. `pnpm --config.verify-deps-before-run=false run typecheck`,
   `pnpm --config.verify-deps-before-run=false test` and
   `pnpm --config.verify-deps-before-run=false run build` in the package directory.
- Do not copy `node_modules/`, `pnpm-lock.yaml`, or `pnpm-workspace.yaml` from upstream.
