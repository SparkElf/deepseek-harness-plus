# Agent Note: fork 同步必须整体取上游构建配置——遗漏 twitterTextPlugin 使 punycode 悬空外置

Status: implemented

[English](2026-12-09-genui-sync-dropped-twitter-text-plugin.md) | 中文

## 问题

`@sparkelf/dsh-genui` 的 v0.18.0 同步（发布 0.18.0-sparkelf.1）从上游替换了 `src`、`tests`、`scripts`，却保留了 fork 0.17 版的 `tsdown.config.ts`。上游 v0.18.0 在该配置里新增了 `twitterTextPlugin`：把 twitter-text IDNA 路径的 `require('punycode')` 钉到包自带的 npm 依赖（punycode@1.4.1），把 core-js 2 polyfill 导入置空，并把同样的解析接进独立运行时与 lib 两半。缺了这个插件，tsdown 把 `punycode` 当作 Node 已废弃的内置模块，在 `lib/client.js` 里保留为外置 require。宿主模块表（`packages/client/modules` 的 `PLATFORM_MODULES`）没有 punycode 行，工厂 require 在启动时抛错：浏览器控制台报 `@sparkelf/dsh-genui: import failed: client-modules: require("punycode") missed the module table` 与 `web boot: warning: 1 entry did not activate`。bundle 本身 HTTP 200 可达、`node --check` 通过、boot 清单也带该行——故障纯粹是模块表缺行，于是 plus-173/alpha.226 上所有 `dsh-ui` 围栏退回原始代码块，而插件表面上安装挂载一切正常。

## 决定

0.18.0-sparkelf.2 按上游原样恢复 `tsdown.config.ts`（仅 scope 改名）：`twitterTextPlugin`、`TWITTER_TEXT_PACKAGES`、client/standalone 插件接线、lib 半边的 `deps`/`plugins`。新增 fork 私有构建门禁 `scripts/check-client-externals.mjs`，接进 `build` 与 `check`（因此 `prepack`/发布也会跑）：从 `lib/client.js` 提取工厂 require 的模块名，出现六个平台行之外的外置即构建失败。同步规则就此明确：根级功能文件（含 `tsdown.config.ts`）整体取上游，fork delta 在其上重放，绝不靠保留旧文件来携带。

## 考虑过的替代方案

- **给宿主模块表加 punycode 行。** 否决：为一个插件的构建缺陷改宿主平台契约，且其他宿主（上游 DSH、隔离靶机）依旧会挂。
- **在 fork 配置里把 punycode 别名到私有浏览器 polyfill。** 否决：重新造一个上游已拥有的 fork delta；恢复上游插件让 fork 配置保持逐字一致，后续同步干净。
- **砍掉 twitter-text 功能。** 否决：x-post 计数是上游 v0.18.0 的产品行为，移除等于分叉产品面。

## 后果

客户端 bundle 与上游已发布的 0.18.0 tarball 一致，内联 punycode v1.4.1 及 twitter-text 其余部分；lib 半边以无 polyfill 方式打包 twitter-text，供 dsh-go 原生投影使用。外置门禁让未来任何悬空非表行 require 的构建直接红灯。plus 运行 pin 在同一 PR 升到 0.18.0-sparkelf.2；部署推进仍是 lead 负责的独立批次。

## 测试

修复前证据（:3080，ego-browser，verify-kit）：启动警告点名 `require("punycode") missed the module table`；服务返回的 bundle HTTP 200、`node --check` 通过，工厂 require 恰为六个平台行加 `punycode`——把故障隔离到模块表缺行。修复后：隔离 npm install，`tsc` + `tsdown` + `check-client-externals` 全绿；重建 bundle 的工厂 require 恰为平台行，且带内联的 `punycode v1.4.1` 横幅；门禁对旧 sparkelf.1 bundle 负例拒绝并点名 punycode。focused vitest：11 文件 / 243 测试全绿（dom-fence ×7、social-post、input-lag、choices、partial-render）。`verify-pack --prebuilt` 全绿（tarball 4.22 MB / 346 文件）；0.18.0-sparkelf.2 以 `--tag alpha` 发布。推进后的围栏渲染与 choices/input/gantt 交互复验在 lead 批次后的 :3080 上执行。

## 相关

- [内联安全的客户端连线层必须内联，不得悬空为外置 require](2026-12-08-client-inline-safe-external-strand.zh.md)——基座仓客户端 bundle 上同类故障（模块表缺行的外置 require）。