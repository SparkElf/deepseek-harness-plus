# Agent Note：hygiene 门禁拒绝包 src 下的编译产物

Status: implemented

[English](2026-12-07-src-no-artifacts-gate.md) | 中文

## 问题

源码面与产物面从不混放，但此前没有任何东西强制这条边界：编译器配置错误可以把 `.js`、`.d.ts`、`.map` 排放进 `packages/<group>/<pkg>/src/`、落在 `.ts` 源码旁边，而且排放可以被提交。目录入口解析优先 `.js` 文件，干净树因此加载过期编译入口而非 TypeScript 源码，且 `.js` 导入者会脱离 tsconfig `paths` 门面落到 Node 解析。skill 包曾携带已提交的 `index.js`/`error.js` 产物及其声明与 source map；没有构建 `lib/` 的新鲜 CI 树在第一个裸 cordis 导入上失败。

## 决策

`verify-src-no-artifacts`（`pnpm run verify-src-no-artifacts`，`pnpm run hygiene` 与 CI 静态聚合的 `src-no-artifacts` 叶子）扫描 Git index 加未被忽略的工作区文件，拒绝包 `src/` 下的每个 `.js`、`.cjs`、`.mjs`、`.d.ts`、`.map`，只放行两种声明过的源码形态：

- 旁边没有同名 `.ts`、`.tsx`、`.js`、`.cjs`、`.mjs` 的环境 `.d.ts` 声明——CSS module 与无类型依赖的模块声明；
- `HAND_WRITTEN_HOST_ENTRIES` 里的手写 Host 入口（ui-dockkit、ui-primitives、ui-slots 的 `src/index.js`），各是 `immediately` Client 行的空 `apply`，其目录没有 `index.ts`，tsx 因此把包根解析到该 `.js` 文件，Host Loader 从不求值只有浏览器 bundle 能加载的 `client/index.ts`；tsdown 把该文件构建进 `lib/index.js`。入口旁边出现同名 TypeScript 源码即取消放行。

`.map` 文件一律是产物。扫描拒绝空清单、没有 TypeScript 包源码的清单、过期的 Host 入口清单，以及遗漏磁盘上包源码的 pathspec。skill 包的构建把声明排放进 `lib/types`（tsc）、bundle 进 `lib/`（tsdown），包 exports 指名的正是这两处；其 `src/` 只含 TypeScript 源码。

## 考虑过的替代方案

**按精确路径白名单放行每个合法文件。** 否决：client 各包的每个环境声明都需要一条表项，且每个新 client 包的 `css-modules.d.ts` 都会让门禁红到被白名单为止。同名兄弟检测在结构上放行环境声明形态；精确路径清单只留给三个以书面前提为依据的 JavaScript 入口。

**`src/` 下每个 `.js`/`.d.ts`/`.map` 一律红、不放行。** 否决：三个 Host 入口对源码启动的 Host 是承重的，环境声明是 TypeScript 源码而非产物。

**靠 `.gitignore` 把产物挡在 `src/` 外。** 否决：ignore 模式能隐藏未跟踪的排放，但无法取消已提交产物的跟踪。扫描读 `--cached --others --exclude-standard`，已跟踪产物即使后来被 ignore 模式指名也会被抓住，未提交的排放则在跟踪前被抓住。

## 后果

把产物排放进 `src/` 的 tsc 或 tsdown 配置错误会在合并前让 hygiene 聚合与 CI 静态 lane 失败，并点名每个文件及其产物类别。`src/` 下新增手写 JavaScript 入口须带着书面前提加入 `HAND_WRITTEN_HOST_ENTRIES`；移除已列条目要在同一改动里修剪清单，否则扫描拒绝过期清单。

## 测试

`scripts/verify-src-no-artifacts.spec.ts` 覆盖每种被拒形态（`.ts`/`.tsx` 源码旁的编译 JavaScript 与声明、source map、`.cjs`/`.mjs`、嵌套入口、获得 TypeScript 兄弟的 Host 入口、未列名 JavaScript）、每种放行形态与非候选路径。一次性 Git 仓库证明已提交产物、未提交排放、先跟踪后被 ignore 的产物都被抓住而干净树通过，语料守卫拒绝空、收窄或过期的扫描。当前树断言把仓库保持在零违规。

## 相关

- [skill src 产物劫持源码解析](../bug-fix/2026-12-07-skill-src-artifacts-hijack-source-resolution.zh.md)——本门禁防止复发的事故与移除。
- [dsh 源码启动经 tsx 的 ESM-only hook](../architecture/2026-07-29-dsh-source-launch-tsx-esm.zh.md)——手写 Host 入口服务的源码启动契约。
