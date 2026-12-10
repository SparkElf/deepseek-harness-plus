# Agent Note: fork 运行时测试层整体重新对齐到当前 base

Status: implemented

[English](2026-12-10-fork-runtime-test-layer-aligned-to-current-base.md) | 中文

## 问题

插件收编进 monorepo（#758）、downstream `tsc` sweep 对齐（#771）之后，根覆盖门内的 fork 套件仍带着按旧独立 fork base 写的运行时测试层。干净的根 `vitest run downstream/packages/forks` 513 文件败 342。这些失败是消费层漂移而非产品回归：fork 的 tsconfig 在根引用图之外，经 `node_modules` 解析 workspace 包，而其构建 `/client` 面是宿主加载器 chunk（`window.__ModuleLoader__.load`），不是可导入模块；fork 钉 React 18 而 base 出 React 19；`Session`/`SessionStore` 在 `@deepseek-ai/dsh-session` 变为 type-only、运行时类搬到 `@deepseek-ai/dsh-session-store`；DOM 套件依赖 fork 本地 vitest 的全局 jsdom 环境与 `setup.ts`（zh locale 钉、rAF/PointerEvent polyfill），根 lane 不加载这些；许多 fixture 从 `process.cwd()` 解析路径（独立仓里是 fork 根，门下是 monorepo 根）；若干 base 契约移动了（subagent descriptor 快照只记 identity、working-directory projection 读 `workspace-root/change`、jsdom 29 去掉 `AnimationEvent` 且拒绝 `rgba()` 内的 `calc()`）。

## 决策

把整个 fork 消费层重新对齐到 upstream 自洽机制，而不是给个别调用点打补丁，并补上让漂移存活的门机制缺口：

- 根 vitest 配置增 `clientSourceAliases`，把每个 `packages/client/*` 的 `/client` 子路径映射到其 shipped `src/client/index.ts`——与引用图 `paths` 给 `packages/*` importer 的目标一致——使 fork 套件渲染真实组件而非宿主加载器 chunk。`globalSetup`（`scripts/vitest-prepare-downstream.ts`）在 `--ignore-scripts` 安装跳过时经 fork 自有脚本生成 better-sidebar 的 gitignored mermaid frame 资产；该资产永不入 commit。
- genui 与 better-sidebar fork 移到 base 的 React 19 单副本（`react`/`react-dom`/`@types` 对齐，better-sidebar 的 `react`→`@types/react` tsconfig paths 删除，因为 Vite 在运行时也应用了它们）。React 19 后果在源头修：`inert` 改布尔 prop、`useRef` 带显式初值与 `RefObject<T | null>` 标注、`react-dom/test-utils` `Simulate` 改 `fireEvent`、genui 测试 setup polyfill `AnimationEvent`（React 19 先 feature-detect 它才挂委托的 `animationend` 监听）。
- 测试里的 Session 构造改走 `@deepseek-ai/dsh-agent-loop-testkit`（`createLiveSession`、`createUnpublishedSession`、`replaySessionFixture`） over 挂载的 `MemorySessionDataService`；agent-loop 组合挂载 `SessionProjectionRegistry`、`MemorySessionDataService` 与 native tool registry，工具执行用批量 `tools.execute({ calls })` 面。
- 每个 DOM 套件自带 `// @vitest-environment jsdom` pragma 并导入 fork `setup.ts`；`process.cwd()` fixture 经 `dirname(dirname(fileURLToPath(import.meta.url)))` 从包根解析（jsdom 全局 `URL` 不是 Node file URL），better-sidebar smoke 集成对受控 fixture git 仓运行而非 ambient monorepo checkout。
- 跟随 base 契约漂移：subagent descriptor 快照只带 identity（`mode`/`provider`/`label`），sidechat 边界 stamp `workspace-root/change`（active-worktree 对冷日志兼容两种拼写），`readMermaidThemeColor` 自行折叠 `calc()` 算术（jsdom CSSOM 拒绝 alpha 仍带 `calc()` 的颜色），mermaid frame 构建把 KaTeX alias 到 fork 的 secured 副本，quant 套件声明 30s `testTimeout`（插件入口转换重；`node:test` 原本无超时）。
- better-sidebar rescope-vendor 残留逐案关闭：真实包引用 rescope 到 `@deepseek-ai/cordis`/`@deepseek-ai/cordis-plugin-loader`，`cordis` agent-preset id 与 market 守卫 token 经 `GENERIC_SKIPS` 保留为产品数据，历史设计记录保写时拼写。host-runtime-import 守卫从盲禁整包收窄到只标记包运行时不导出的符号（branded type-only 符号），这才是宿主面真实危害。

## 考虑过的备选

**把 fork 加进根 tsconfig 引用图。** 否决：聚合会在 base strict 面下编译每个被引用项目，fork 源码过不去；alias 给 fork importer 同样的源目标，又不把 fork 强塞进 base typecheck 程序。

**fork 保持 React 18 并在根配置 dedupe React。** 否决：根级 dedupe 到 fork 的 React 18 会把 base client 套件拽离其 React 19 副本；把 fork 对齐到 base 的单 React 19 让整个程序一个 dispatcher，也符合 better-sidebar 自有"抬下限、不写运行时兼容层"规则。

**把生成的 mermaid frame 资产入 commit。** 否决：它是 3.3 MB 构建产物；门 prep 经 fork 现有脚本重生成，把 artifact 面挡在版本控制外。

**放宽失败的守卫（descriptor composition 字段、host-runtime-import 整包禁、smoke ambient 仓）。** 否决：每个守卫纠正到其真实意图——base 现在写的 descriptor 契约、宿主面实际承载的运行时导出危害、受控仓 fixture——而不是放宽断言去匹配漂移输出。

## 后果

根覆盖门的 fork 清单全绿：513 文件 511 过（2 跳），6154 例过。base client 套件不变（alias 目标与引用图已解析的源一致；ui-primitives/ui-slots 在有无本改动时呈现相同的 fresh-worktree 存量 CSS 基线）。fork 出 React 19 与当前 base session/descriptor/working-directory 契约。better-sidebar fork `tsc` 仍带与本轮无关的存量基线红（TS7 编译器下纯 `.css` 副作用声明、`@deepseek-ai/dsh-llm/brand` 子路径、`Uint32Array<ArrayBufferLike>` 与 `IntersectionObserver.scrollMargin` DOM-lib 漂移）；这些文件本轮未触碰，仍是独立的 fork 构建债。

## 验证

根 `vitest run downstream/packages/forks --maxWorkers=1`：511 过/2 跳，6154 例过/42 跳，exit 0（从 342 文件败基线）。base 零回归：`packages/client/ui-primitives/tests` + `ui-slots/tests` 在 master vitest 配置与本改动下均 33 败/2364 过（33 为 fresh-worktree 存量 CSS 基线）。`tsc-compat --noEmit -p downstream/packages/forks/dsh-genui/tsconfig.json` exit 0；better-sidebar `tsc` 残余经 `git diff` 确认为存量（出错文件本轮无改动）。
