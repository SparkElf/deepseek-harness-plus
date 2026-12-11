# Agent Note: Skill src compiled artifacts hijack source resolution

Status: implemented

[English](2026-12-07-skill-src-artifacts-hijack-source-resolution.md) | 中文

## 问题

#579 用 Vite 8 原生 `resolve.tsconfigPaths` 替换 `vite-tsconfig-paths` 之后，node22/24 static/darwin/linux CI  lane 约一分钟内失败：收集 `packages/workflow/workflow-ptc/tests/source-runtime.compat.spec.ts` 时在 `packages/skill/skill/src/index.ts:13` 抛出 `Failed to resolve entry for package "@deepseek-ai/cordis"`。CI 新鲜树没有构建产物 `vendor/cordis/lib`，而包 `exports` 正指向它。

`packages/skill/skill/src` 在 TypeScript 源码旁提交了编译产物（`index.js`、`index.d.ts` 及各自 map，还有 `error.*` 对应文件），由 #500 base 重做引入。`tsconfig.base.json` 里 `@deepseek-ai/dsh-skill` 的 paths 映射指向 `src` 目录，Vite 的目录入口解析优先 `.js` 而非 `.ts`，于是导入加载了编译出的 `src/index.js`。原生 `tsconfigPaths` 只对 tsconfig 项目内的导入者应用路径映射；`.js` 导入者落回 node 解析，其包 `exports` 解析到 `lib/`。该编译文件的首个裸导入（`@deepseek-ai/cordis`）因此在任何没有构建 `lib/` 的树上失败。此前的 `vite-tsconfig-paths` 插件对任意扩展名的导入者都应用 base paths 映射，掩盖了这些产物。

## 决策

从 `packages/skill/skill/src` 移除八个已提交的构建产物，只保留 `index.ts` 与 `error.ts`。目录映射现在解析到 `src/index.ts`，compat 链路上的每个导入者都是 paths 映射覆盖的 TypeScript 源码，`@deepseek-ai/cordis` 在干净树上无需先构建即解析到 `vendor/cordis/src`。vitest 配置不变：#579 的原生 `tsconfigPaths` 保留。

## 考虑过的替代方案

- **在 vitest 配置里把 `@deepseek-ai/cordis` alias 到 `vendor/cordis/src/index.ts`。** alias 只修第一个失败的说明符：编译 JS 导入者的其余裸导入（`@deepseek-ai/dsh-scope`、`@deepseek-ai/schemastery`、`@deepseek-ai/dsh-util-values`）仍经 node `exports` 落到缺失的 `lib/`，只是把失败挪了位置。给每个工作区包都加 alias 等于在测试配置里复制一份 paths 映射。
- **恢复 `vite-tsconfig-paths`。** 回退 #579 的原生解析意图，并继续掩盖源码目录里的产物污染。
- **重排 `resolve.extensions` 优先 `.ts`。** 改变所有 `node_modules` 包的解析语义，不止工作区源码；影响面是全仓。

## 后果

Node 兼容矩阵冒烟重新能在新鲜树上运行，skill 包发布的 `files` 不再携带 `src` 内的陈旧编译产物。该包的源码面/产物面分离恢复成立。

## 遗留

其他包的 `src` 内仍有已提交编译产物（如 `packages/client/ui-primitives`、`packages/client/ui-dockkit`、`packages/web/tool-web`、`packages/plus/bot-agent`）；每一处都是同一劫持的潜在实例，需各自清理。增加拒绝 `src` 内提交构建产物的 hygiene 门禁可防复发。

## 测试

干净树复现（临时移走 `vendor/cordis/lib`）：移除前收集失败，报错与 CI 逐字一致；移除后 `source-runtime.compat.spec.ts` 3/3 通过。受影响套件（`packages/workflow/workflow-ptc`、`packages/skill/*`、`packages/sandbox/sandbox-local`、`packages/sandbox/sandbox-windows-acl`）本地通过：438 通过、72 跳过。

## 相关

暴露本缺陷的原生解析迁移：[vitest/oxlint 原生与镜像优化](../process/2026-12-07-vitest-oxlint-native-mirror-optimizations.zh.md)。
