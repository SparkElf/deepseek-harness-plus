# Agent Note：根 tsdown workspace 按 manifest 枚举包

Status: implemented

[English](2026-12-02-root-tsdown-workspace-enumerates-packages-by-manifest.md) | 中文

## 问题

根 `tsdown.config.ts` 用目录 glob（`vendor/*`、`packages/*/*`）选择 workspace 成员。0.2.3 base 对齐把 `vendor/im/` 加成容纳五个包的组目录，于是 `vendor/*` 匹配到组目录本身：它没有 `package.json` 也没有 `lib/types`，tsdown 把根 entry glob 交给它，而它的 manifest 查找向上走到了仓库根。Host pass 报 `[@deepseek-ai/dsh-root] Cannot find entry: ["lib/types/{index,invariant,startup}.js"]` 失败。同一个 glob 永远到不了 `vendor/im/*`，五个 IM 包从未被 workspace pass 构建，磁盘上没有 `lib/index.js`。

`apps/desktop` 仍是并发 workspace pass 的成员。它的主 bundle 从 workspace devDependencies 的 `lib/` 输出内联代码，而 pass 不会把这些包排在它前面，于是 desktop bundle 在依赖包尚未构建的 bare import 上失败。

## 决定

根配置改为按 manifest glob 发现成员——`vendor/*/package.json`、`vendor/im/*/package.json`、`packages/*/*/package.json`——经过 `scripts/workspace-package-globs.ts`，与仓库各 gate（`verify-client-packages`、`verify-runtime-closure`、`gen-official-bundle-catalog`）同一套枚举。没有 manifest 的组目录永远不会作为包进入构建。

`apps/desktop` 退出 workspace pass。`build:lib:host` 在 pass 之后运行 `pnpm --filter @deepseek-ai/dsh-desktop run bundle`，这正是 `apps/desktop/tsdown.config.ts` 已写明、upstream 也采用的顺序。

## 备选方案

**用 tsdown workspace 的 `exclude` 选项或取反 glob 排除 `vendor/im`。** 否决：tinyglobby 在爬取时会剪掉被忽略目录的整棵子树，`vendor/im/*` 成员会和组目录一起消失。

**给组目录放一个 skip 配置或 manifest。** 否决：它不是包。manifest 会让 pnpm 把它当成 workspace 包，skip 配置则让五个真包继续不被构建。

## 后果

Host 与 Client pass 构建五个 IM 包：`core` 保留自己的双 entry 配置（`lib/index.js`、`lib/testing.js`），其余四个继承根 entry。desktop bundle 每次 `build:lib:host` 运行一次，在所有 workspace `lib/` 输出存在之后。

## 验证

`scripts/workspace-package-globs.spec.ts` 覆盖 Windows 与 POSIX manifest 路径。`pnpm run build:lib:client` 与 `pnpm run typecheck`（Host tsc、Host tsdown、desktop bundle、contracts-ready tsc）通过，`vendor/im/*/lib/index.js` 已产出。

## 相关

- [TypeScript 项目布局](../../../../docs/development.zh.md#typescript-project-layout) — workspace pass 消费的源平面与产物平面。