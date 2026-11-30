# Syncing `@sparkelf/dsh-genui`

- Upstream: `omdsh-dev/dsh-genui`, tag `v0.17.0`.
- Published target: 0.17.0-sparkelf.1.
- Fork delta is deliberately minimal: the package scope rename
  (`@changfenhuang/dsh-genui` -> `@sparkelf/dsh-genui`) and one line in
  `src/plugin/index.ts`: `tools?.schemas(scope)` -> `tools?.getAll(scope)`,
  because DSH 0.2.3-alpha.3 removed `ToolsService.schemas`.
- `tsdown.config.ts` EXTERNALS adds bare `react-dom` (upstream omits it; 0.17's
  `dom-fence.tsx` imports `flushSync` from it). Without it the bundle embeds
  react-dom, whose internals read crashes under the DSH module loader
  (`ReactCurrentBatchConfig` of undefined). The platform table seeds `react-dom`.
- Base devDependencies are pinned to 0.2.3-alpha.3 (upstream pins 0.2.1-rc.3);
  `@floating-ui/react` is added because upstream 0.17 imports it without declaring it.
- Test status on base 0.2.3-alpha.3: 2194 pass, 40 fail in four UPSTREAM files
  (`plugin-genui`, `dsh-go-native`, `fence-feedback-agentloop`, `install-script`).
  Their hand-built harnesses target base 0.2.1-rc.3 and lack the injects/services
  alpha.3 requires (`sessionProjections.register`, TypertRemote injects). Upstream
  tests are left untouched on purpose: the fork carries no test private delta.
- `vitest.config.ts` carries two environment-only fixes for alpha.3: the primitives
  package root became a Host stub, so tests alias it to the shipped client source;
  and esbuild uses the automatic JSX runtime for that aliased source.
- Sync steps:
  1. `git fetch upstream --tags`
  2. `git checkout <tag> -- src tests`, delete files absent upstream
  3. sweep the scope, re-apply the one-line fix, update `upstream.json`
  4. `tsc -p tsconfig.json && tsdown` (pnpm's prepack deps check does not run here)
- Do not copy `node_modules/`, `pnpm-lock.yaml`, or `pnpm-workspace.yaml`.
