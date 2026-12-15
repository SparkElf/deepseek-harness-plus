# Agent Note: task-bus React 19 单副本与 fork /client 模块表条目

Status: implemented

[English](2026-12-11-taskbus-react19-and-fork-client-face-externals.md) | 中文

## 问题

fork 测试层对齐（[fork 运行时测试层整体重新对齐到当前 base](2026-12-10-fork-runtime-test-layer-aligned-to-current-base.zh.md)）之后，CI 全绿路径上仍余两宗债：

- `@sparkelf/dsh-task-bus` typecheck 在 `src/client/index.tsx` 报 21 错：其 devDependencies 钉在 React 18（`react ^18.2.0`、`@types/react ~18.3.1`），而它导入的工作区包发布的是 React 19 声明。20 个是两份 React 类型副本导致的 TS2786（"cannot be used as a JSX component"；React 19 的 `ReactNode` 含 `bigint`，其 `ReactPortal` 属于 `ReactNode`）；1 个是真实 TS2322——`SegmentedTabs` 推断出 `Value = string`，于是 `onChange={setTab}`（`Dispatch<SetStateAction<TaskTab>>`）与 `(value: string) => void` 不匹配。
- better-sidebar 与 genui 两个 fork 的 `tsdown` 构建在 client-bundle purity 门上拒绝 `@deepseek-ai/dsh-client-ui-primitives/client`。fork 源码按仓库对手写包根的命名规则经 `/client` 导入 primitives（[client 包作为 immediately 动态插件](../../archived/architecture/2026-11-27-client-packages-as-immediately-dynamic-plugins.md)），而 fork 白名单只列了包根且按 specifier 精确匹配。官方 preset 经 `coversRequest` 覆盖 `<row>/client`，运行时模块表也把它解析到同一行（`resolveModuleId` 剥掉后缀）。

## 决策

- task-bus 并入 base 的 React 19 单副本：devDependencies 钉 `react`/`react-dom` 19.3.1 与 `@types/react` 19.3.2 / `@types/react-dom` 19.3.0，与 fork 用同一副本。React 19 的后果在源码处修复：`JSX` 命名空间改从 `react` 导入（React 19 类型移除了全局 `JSX` 命名空间），`SegmentedTabs` 显式传类型实参 `<TaskTab>`，让 `onChange` 保持收窄后的 tab 联合类型。包 tsconfig 及其严格度不变。
- primitives 行的 `/client` 面在包根的每一处镜像里成为显式白名单条目：better-sidebar 的 `tsdown.config.ts` `CLIENT_EXTERNALS`、其运行时 chunk require 表 `CHUNK_EXTERNALS`（`src/client/chunk-loader.ts`——构建出的 editor chunk 确实 require `/client` specifier）、两处测试钉（`tests/chunk-loader.spec.ts` externals 契约、`tests/manifest-consistency.spec.ts` `CLIENT_REQUIRE_ALLOWED`），以及 genui 的 `tsdown.config.ts` `EXTERNALS` 加 `scripts/check-client-externals.mjs` `ALLOWED`（该门由 [genui 同步丢失 twitter-text 插件](2026-12-09-genui-sync-dropped-twitter-text-plugin.zh.md) 持有）。
- 判定：被拒的 value-import 属宿主外置语义——`/client` 与包根命名同一模块表行，由 loader 的 `require` 应答——因此补白名单条目，而不是把 fork 的导入点改回包根拼写。purity 门保持精确匹配语义：其余一切 `@deepseek-ai` value-import（含白名单行的其他子路径）仍然构建失败。

## 考虑过的备选

**把 fork 导入改回包根拼写。** 拒绝：仓库代码经 `/client` 命名 `ui-slots`/`ui-primitives`/`ui-dockkit`；包根拼写是仓库外代码的兼容面。改写导入点等于让 fork 脱离仓库约定去迁就一份过期白名单。

**给 fork 门加后缀覆盖谓词（镜像 `coversRequest`）。** 本轮拒绝：它改门逻辑、需要自带的拒绝用例；显式条目让手写镜像保持精确匹配、fail-closed，diff 最小。将来某个 fork 首次导入另一白名单行的 `/client` 面时，构建会响亮失败并补上自己的条目。

**放宽 task-bus 严格度或把 React dedupe 到 18。** 拒绝：错误是版本漂移而非严格度问题；base 与 fork 都渲染在 React 19 上，全仓 dedupe 到 18 会把 base client 套件拖离它的副本（[fork 运行时测试层](2026-12-10-fork-runtime-test-layer-aligned-to-current-base.zh.md) 笔记记录了同一选择）。

## 后果

task-bus 在 tsrs 与包自带 `tsc` 脚本下均 0 错，tsdown 构建通过。better-sidebar 与 genui 的构建链（tsc + tsdown + genui externals 门）通过；构建出的 editor chunk 的 `require("@deepseek-ai/dsh-client-ui-primitives/client")` 由 chunk loader 的表应答，与核心 bundle 用同一模块身份。白名单镜像保持精确匹配：任何其他行的 `/client` 面在 fork 首次导入时需要显式条目。

## 验证

工作树 `dsh-plus-taskbus-purity`（origin/master plus256-source-base）。改前复现基线：task-bus `tsc-compat --noEmit -p tsconfig.json` 21 错（20 TS2786 + 1 TS2322）；两 fork 独立 `tsdown` 均红在 purity 门。改后：task-bus typecheck exit 0（tsrs 与 `pnpm run typecheck`）、`tsdown` exit 0、包内 `vitest run` 3 过；better-sidebar `pnpm run build` exit 0、`tsc-compat --noEmit` exit 0、chunk-artifact 3 过（包 cwd 对构建 lib）、chunk-loader 21 + manifest-consistency 9 + primitives-exports 4 过（根 lane）；genui `clean.mjs` + `tsc-compat -p tsconfig.json` + `tsdown` + `check-client-externals.mjs` exit 0（5 个外置行含 `/client` 面）、dom-fence + genui-diff-labels + fence-content-preservation 过；`scripts/client-bundle-purity.spec.ts` 过（官方 preset 未触）；工作树聚合 `pnpm run typecheck` 5 门过。
