# Agent Note：Plus edition bundle 拼写跟随 redirect 安装键

Status: implemented

[English](2026-12-07-plus-edition-bundle-alias-spelling.md) | 中文

## 问题

`src/manifest.ts` 的 `projectEdition` 把依赖表经 `dependencyKey` 映射（跟随 redirect alias：`dsh-better-sidebar` 安装 `npm:@sparkelf/dsh-better-sidebar@…`），却把 edition 的 `bundles` 列表原样透传。于是命名真实包 `@sparkelf/dsh-better-sidebar` 的 edition 投影出一个在 profile 安装树里无对应目录的 bundle 行——树里只有 alias 键。boot 跳过该 bundle，没人 insert sidebar 插件行；profile 用户层的裸行 `- id: better-sidebar` override 匹配不到任何条目，成为 no-op。sidebar 的 host 与 client 两半都没挂载。`dsh-video-preview` 的 client 半 inject 被跳过 bundle 永不提供的 `betterSidebar` 服务，其 client fiber 一直 pending，插件页常驻 `client-modules: dsh-video-preview is waiting for activation` 红 banner，而 sidebar UI 静默退回官方版。personal edition 还漏了 `@sparkelf/dsh-system-patrol`，守护 profile 层的裸 `system-patrol` 行同样 no-op。

## 决策

**依赖与 bundle 都拼写安装键。** `projectEdition` 把每个 bundle 名经依赖投影所用的同一个 `dependencyKey` 映射，映射后再去重；声明名校验在映射之前跑，edition bundle 仍按 distribution 与 edition 声明校验。edition 以真实包命名的 bundle 在 redirect 安装的 alias 下可解析；已拼写安装键的 edition 不变。personal edition 在 `packages` 与 `bundles` 声明 `@sparkelf/dsh-system-patrol`，受审巡检挂载，profile 层的 `system-patrol` config 落到 bundle insert 的行上。出厂 edition 拼写已对齐 alias；投影映射是通用守卫，使未来以真实包命名的 edition bundle 仍可解析。

## 备选

**只对齐 edition 表拼写。** 必要但不充分：修好出厂 edition，却仍让投影缝隙对任何「真实包名 + alias 安装」的 edition 误投影。映射使该契约不论 edition 如何拼写都成立。

**让 base `client-modules` 扫描接受 alias 命名的行。** 否决：扫描仅在行包 specifier 等于安装 manifest name 时发布 client face，且 bundle 行仍须拼写 loader 能 import 的名。为一个 redirect 改 base 解析语义，波及面大于在已拥有 alias 的投影缝隙处拼写安装键。

**让 profile 用户层以 alias 名 insert sidebar。** 否决：alias 命名的行能 import host 半，但不发布 client face（manifest name 不匹配），恰好仍困住 video-preview client 半。bundle insert 的行保留真实名以发布 client face；用户层按真实名 override 该行。

## 后果

- edition `bundles` 可以真实包命名并仍从 profile 树解析；投影出的 profile manifest 拼写安装键。
- personal edition 挂载 `@sparkelf/dsh-system-patrol`；team 与 intranet-team 组合不变。
- profile 用户层的 `better-sidebar` override 须拼写 `@sparkelf/dsh-better-sidebar` 以匹配 bundle insert 的行。该行是部署配置，由 build 的 `--layer-source` 携带，非仓库文件。

## 测试

`packages/bundle/plus/tests/sidebar-alias-edition.spec.ts` 在不装依赖树的情况下物化出厂 edition：personal 与 team 以 `dsh-better-sidebar` 挂载 sidebar bundle、绝不含 `@sparkelf/dsh-better-sidebar`，依赖为 alias spec；personal 挂载 `@sparkelf/dsh-system-patrol`。一个 edition 以真实包命名的合成 distribution 证明 `projectEdition` 把 bundle 映射到安装键。

## 相关

[distribution Agent Note](../architecture/2026-08-29-ranged-plus-patchset-distribution.zh.md) 拥有包形态与物化；[bundle-lock roster Agent Note](2026-12-07-plus-lock-bundle-workspace-roster.zh.md) 拥有 bundle lock 版本解析。