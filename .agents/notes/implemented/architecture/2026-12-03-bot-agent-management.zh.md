# Agent Note：Bot 智能体是 storage-domain 实体，经每 bot 一个 preset 组成

Status: implemented

[English](2026-12-03-bot-agent-management.md) | 中文

## 问题

Plus 产品需要用户可配置的智能体（「bot」）：侧边栏入口（网格卡片 + 详情表单）、内置超级助手，以及运行所选 bot persona 并在会话列表显示其头像的会话。harness 已从 preset 组成会话的 agent，并在持久会话 header 记录 preset id，但没有 bot 实体、bot 管理界面，也没有逐行 agent 头像。

## 决定

**bot** 是 `storage-domain` `agents` 域（`bots` 表，zod 校验）中的持久配置实体，由 `packages/plus/bot-agent` 的 `@sparkelf/dsh-bot-agent` 拥有。该包放在 base fork 而非 `dsh-plugins-plus`，因为其 host 依赖（`dsh-storage-domain`、`dsh-agent-preset-registry`）是 workspace 包，其已发布 npm 版本滞后于 fork，且它与 `ui-workspace` 头像 seat 同步改动。

每个 bot 通过 `ctx.agentPresets.register` 注册**一个 agent preset**。组成为部署的基础 preset，经 `readDocument` 读取并以 `parseEntryYaml`（Loader 自身方言，因此 `!!js` 行与 group 无损往返）解析，仅将 persona 行的 prefix 替换为 bot 的 identity/duties/workStyle/replyStyle。这是 registry 的「复制后编辑」authoring 路径，而非新的组成机制。preset 注册以轮询等待基础声明，而非 await Loader，因此不会与插件自身激活死锁。

会话**通过运行其 preset 绑定 bot**：bot id 即 preset id，现有持久 `agentPreset` header 记录它。不新增会话格式字段；头像由 header 的 preset id 派生，而会话列表已将其作为 summary 投影携带。复用 header 保持 resume 正确性、已发布格式迁移链与 SDK 期望输出不变。

会话行头像是新的 `ui-workspace` seat `sidebar.session.row.avatar`（list、root、inline），渲染于 leading cell。当该 seat 渲染内容时，行的运行态变为叠加在头像上的右下角 badge，而非替换 cell；CSS 通过 renderer 稳定的 `data-slot`/`data-slot-item` seam 以 `:has(... :not(:empty))` 选中已填充的 seat，因此绝不依赖 occupant 的类名。非 bot 行保留旧式居中点。bot client 注册 occupant，并在管理页与每行之间共享一个 bot store。

头像是**自写 SVG 目录**（每 key 一个色相 + 字形），而非 CDN 图片：部署环境无可靠外网，离线安全的 tile 满足设计参考（圆角、hairline、顶部高光）且无运行时图片依赖。client bundle 将 React 外部化并仅用 React 18 兼容 API，因此即便 fork 源码在 React 19 类型下编译，它仍运行于已发布 base release 的 React 18 模块表。

## 后果

**绑定即 preset，因此运行中会话保留其 revision。** 编辑 bot 会重新注册其 preset；registry 保留旧 generation 直到运行中会话释放它，仅编辑后创建的会话组成新 persona。编辑绝不使运行中会话的 KV 缓存失效，且因 bot id 不变头像随之更新。

**内置是数据，而非组成平面的特例。** 超级助手是普通 `builtin: true` 记录，其人设为记忆优先的私人助理并带持久自画像（[bot 自画像](../feature/2026-12-05-bot-self-profile.zh.md)）；删除在路由处拒绝，配置走同一 update 路径。从子代理路由排除被推迟，故 P0 仅标记它。

**头像 seat 是 base-client 改动。** `ui-workspace` 声明该 seat 与 badge 布局。基于已发布 base 产物构建的 release 需要相应 base-client patch 才能渲染头像；仅 fork 源码改动不会到达 React 18 release。

**策略字段持久化，生效已在 P1c 交付。** `kbScope`、`skillPolicy`、`toolPolicy` 经 schema 与路由往返；[P1c](2026-12-04-bot-agent-p1c-policy-mention.zh.md) 在 agent 创建时经 harness 的作用域工具 seam 与 `tool-skill` 目录过滤施加它们，其中知识范围仅守卫显式文件 path。

## 曾考虑的替代

**向会话 header 新增 `agentId` 字段。** P0 拒绝：新持久 header 字段触及已发布格式 codec、持久 provider、查询索引与 SDK 期望输出，而现有 `agentPreset` header 已持久记录组成身份。bot id 作为 preset id 给出相同绑定且无需格式改动。

**从 host-plane prompt 段按会话注入 persona。** 拒绝：preset 是官方按会话组成 seam，host-plane 段若不重新实现 preset mount 已做之事就没有按 agent 作用域。

**从手工维护的模板复制基础组成。** 拒绝：它会与部署 preset 漂移。读取实时基础文档使 bot 组成在每次注册时保持同步。

**CDN 头像图片（@lobehub/fluent-emoji）。** 此处拒绝：环境无法到达 CDN，图片会加载失败。自写 SVG 离线安全且被明确允许；目录后续可在同一 `avatar` key 后增加 CDN 或上传来源。
