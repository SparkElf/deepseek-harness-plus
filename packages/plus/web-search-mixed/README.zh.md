---
description: "Plus 的 ctx.web 回落搜索提供方：先尝试主注册提供方，主提供方缺失、不可用或失败时回落到备用提供方。"
kind: "package-reference"
---

# @sparkelf/dsh-web-search-mixed

[English](README.md) | 中文

## 摘要

使用 `dsh-web-search-mixed`，一个钉住的 `searchProvider` 就能让每次搜索经过两个已注册后端：主提供方已注册且可用时由它服务，主提供方未注册、不可用或失败时由备用提供方服务。Plus profile 钉住 `anysearch-deepseek`，以 [AnySearch](https://github.com/anysearch-team/anysearch-dsh) 为主、官方 DeepSeek Search API 为备用，因此 AnySearch 没有配额、没有 Key 或宕机时搜索仍然可用。委托对象在调用时通过 `ctx.web.getSearchProvider()` 按 id 解析；本包不 import 任何后端包。

## 目录

- [使用本包](#use-this-package)
  - [何时选择它](#when-to-choose-it)
  - [最小配置](#minimal-configuration)
  - [回落语义](#fallback-semantics)
  - [失败与恢复](#failures-and-recovery)
- [理解实现](#understand-the-implementation)
- [延伸探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)

<a id="use-this-package"></a>
## 使用本包

<a id="when-to-choose-it"></a>
### 何时选择它

当部署希望一个搜索后端优先、另一个兜底，且不需要逐搜索选择时选择它。它是构建于官方 [web seam](../../web/web/README.zh.md) 之上的 Host 插件；不注册 Client 半，也没有自己的设置项。

<a id="minimal-configuration"></a>
### 最小配置

```yaml
- insert:
    - id: web-search-mixed
      name: '@sparkelf/dsh-web-search-mixed'

- id: web
  config:
    searchProvider: anysearch-deepseek
    fetchProvider: http
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `primaryId` | `anysearch` | 先尝试的搜索提供方注册 id。 |
| `fallbackId` | `deepseek-search-api` | 主提供方无法服务搜索时使用的注册 id。 |

两个字段都是 volatile：设置变更作用于下一次搜索，无需重新挂载。委托对象本身由它们自己的行或 bundle 挂载；本包只在已注册的对象之间路由。

<a id="fallback-semantics"></a>
### 回落语义

- 主提供方已注册且其 `available()` 回答 true 时由它运行；其结果原样返回。
- 主提供方未注册、不可用或其搜索抛错时运行备用提供方。主提供方失败会在回落尝试前记录日志。
- 已取消的搜索不会重试：已中止的 signal 或 `WEB_ABORTED` 失败直接传播，不做回落尝试。
- 任一委托可用时 `available()` 回答 true；`ready()` 在主提供方可用且就绪时由它回答，否则由备用提供方回答。
- 两个 id 指向同一提供方时，不会重试已失败的提供方。

<a id="failures-and-recovery"></a>
### 失败与恢复

两个委托都失败时，传播备用提供方的错误。没有可运行的备用提供方时，抛出 `WebError` `WEB_PROVIDER_UNAVAILABLE`，消息点名两个 id，主提供方有失败时将其作为 `cause`。seam 仍对返回的结果强制执行 `request.maxResults`。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 函数插件：`name`/`inject`/`Config`/`apply`，向 `ctx.web` 注册一个 `MixedSearchProvider` |
| [`src/provider.ts`](src/provider.ts) | `MixedSearchProvider`：调用时委托查找、可用性、就绪判断与回落搜索路由 |

提供方在每次操作入口对委托 id 快照一次，因此一次搜索不会混用两份配置。注册是插件 fiber 的 effect：销毁 fiber 即注销提供方。

</details>

<a id="further-exploration"></a>
## 延伸探索

- [Web seam](../../web/web/README.zh.md)——提供方注册、选择，以及本包所组合的按 id 查找。
- [dsh-tool-web](../../web/tool-web/README.zh.md)——构建于 seam 之上的面向模型 `web_search` 工具。
- [Plus 发行版](../../bundle/plus/README.zh.md)——钉住本提供方的 profile 层。

<a id="model-experience"></a>
## 模型体验

间接地，通过 `dsh-tool-web`，它渲染 seam 的规范化搜索结果；本提供方不贡献自己的 prompt 或 schema。

#### KV Cache effect

无直接失效；请求前缀变化由点名的消费方拥有。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与延期工作

- **仅搜索**——本包注册搜索提供方；抓取路由仍由配置的抓取提供方决定，抓取回落需要另一个注册。
- **单级回落**——路由是主-然后-备用，不是链；第三个后端属于 profile 层组合，而不是配置字段。
- **抛出的 code 点名最终失败**——两个委托都失败时，按错误 code 路由的消费方看到的是备用提供方的 code；仅当没有可运行的备用提供方时，主提供方失败才作为 `cause` 传递。
