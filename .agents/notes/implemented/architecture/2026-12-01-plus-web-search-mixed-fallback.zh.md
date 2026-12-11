# Agent Note: Plus 经由 mixed AnySearch 优先提供方路由 web 搜索

Status: implemented

[English](2026-12-01-plus-web-search-mixed-fallback.md) | 中文

## 问题

Plus 此前用一个加载期选择器路由 `web_search`：`process.env.EXA_API_KEY ? 'exa' : 'deepseek-search-api'`，Exa 行无条件挂载（见 [Exa 挂载笔记](../../archived/architecture/2026-11-16-plus-mounts-exa-search-provider.md)）。产品决定退役 Exa 并优先 AnySearch，profile 已经通过 `@anysearch/anysearch-dsh` 挂载它。AnySearch 无 Key 时按匿名配额服务，配置 `ANYSEARCH_API_KEY` 可提高配额，但配额耗尽、宕机或缺凭据不能打断搜索：官方 DeepSeek Search API 仍是兜底。

web seam 每次操作只选择一个 provider id，没有失败回落，且其注册表没有公开按 id 解析已注册提供方对象的途径——`listProviders()` 只返回选择器条目。因此回落路由器需要 seam 查找接口，而不是 import 它所路由的后端。

## 决定

seam 增加最小的 Host-only 查找，由一个 Plus 自有提供方来组合它：

- `WebRuntime.getSearchProvider(id)` / `getFetchProvider(id)` 返回已注册的活提供方或 `undefined`，包括不可用的提供方，并随注册销毁而失效。该变更以 `web-provider-lookup` dsh-source 补丁条目交付，republish `@sparkelf/dsh-web@0.2.3-alpha.3`；查找不是 Remote 方法。
- `@sparkelf/dsh-web-search-mixed`（`packages/plus/web-search-mixed`）注册提供方 `anysearch-deepseek`。`primaryId` / `fallbackId` 是 volatile 配置字段，默认 `anysearch` / `deepseek-search-api`。每次搜索对 id 快照一次，经查找解析委托，主提供方已注册且可用时运行它，主提供方未注册、不可用或抛错时回落。已中止的 signal 或 `WEB_ABORTED` 直接传播、不做回落尝试；相同 id 不重试；没有可运行的备用提供方时，`WEB_PROVIDER_UNAVAILABLE` 点名两个 id 并把主提供方失败作为 `cause`。任一委托可用时 `available()` 回答 true；`ready()` 先问可用的主提供方，再问备用提供方。
- bundle patch 插入 `web-search-mixed` 行并钉住 `web.searchProvider: anysearch-deepseek`，重述 `fetchProvider: http`。Exa insert 行及其 `dshPlus.profile.dependencies` pin 被移除；`packages/web/web-search-exa` 源码保留在树中、不再挂载。
- 装机 capability interview 把 `exa` 换成 `anysearch`：答案只向部署 env 文件写 `ANYSEARCH_API_KEY`，不写 profile 行，因为 bundle 挂载提供方、distribution 挂载路由器。`EXA_API_KEY` 仍是受拥有的 env 名，重写时移除已退役的赋值。`dsh-plus start` 在 launcher 读取用户层之前丢弃其中已退役的 `web-search-exa` insert 行，因为 profile 不再安装该包。

## 考虑过的替代方案

**在路由器内 import AnySearch 包。** 否决：把 Plus 路由器耦合到第三方实现并重复其凭据处理；seam 查找把委托保持在已发布的扩展点上，调用时按 id 解析。

**像 Exa 那样保留加载期 env 选择器。** 否决：表达式只求值一次，无法在逐搜索失败时回落，而这正是全部需求。

**把回落补丁进 `WebRuntime.search`。** 否决：把一个部署的路由硬编码进官方 seam；注册型提供方让选择保持可配置、可组合，seam 变更保持只读查找。

**保留 Exa 挂载但置为惰性。** 否决：退役意味着 profile 既不安装也不挂载它；惰性行仍要付出依赖 pin 与兼容面的成本。

## 后果

AnySearch 配额耗尽、宕机或缺 Key 时，搜索经 DeepSeek Search API 仍然可用；没有 AnySearch bundle 的部署也经备用提供方搜索。查找是 seam 新的公开 Host 接口；已归档的观测接口决定对 Remote 消费方仍然成立。republish 把 `@sparkelf/dsh-web` 加入派生 override 集合，下次 release 发布该构建。运营者或早期 release 写入的用户层 `web` 选择器行在被移除前仍覆盖 distribution pin；退役清理只丢弃已退役的 Exa insert 行，不动运营者路由。抓取路由不变（`http`）。

## 测试

`packages/plus/web-search-mixed/tests/mixed.spec.ts` 在真实 seam 上覆盖路由、取消、就绪、配置变更与销毁；`composition.spec.ts` 经真实 Loader 与 profile 启动 seam、路由器和两个脚本化后端。`packages/web/web/tests/web.spec.ts` 覆盖查找；`packages/bundle/plus/tests/capabilities.spec.ts` 覆盖 interview 替换、退役 Key 清理与退役行丢弃。`pnpm run verify:plus-governance` 接受 mixed 行 ownership 与新补丁条目。

## 相关

- [Web capability seam](2026-06-24-web-capability-seam.zh.md)——本提供方所组合的 seam。
- [Plus mounts Exa as its search provider](../../archived/architecture/2026-11-16-plus-mounts-exa-search-provider.md)——被取代的挂载决定，随本变更归档。