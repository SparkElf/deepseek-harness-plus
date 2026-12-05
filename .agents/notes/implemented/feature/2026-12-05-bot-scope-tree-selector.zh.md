# Agent Note: bot 范围编辑器——可搜索名单与知识库文件树

Status: implemented

[English](2026-12-05-bot-scope-tree-selector.md) | 中文

## 问题

bot 详情页的范围卡（P1c）把知识库范围做成裸前缀 textarea，工具/技能策略做成不可搜索的勾选平铺。用户反馈白名单/黑名单卡片显示「加载失败」：在运行中的 plus-128 部署上诊断表明，被服务的客户端（alpha.133+）调用 composition 路由的空全集读取，而运行中的 host 进程仍持有部署前的 alpha.132 处理器，后者以 `missing id or templateId` 拒绝空读取。磁盘上的 host bundle 已含全集读取；23:58 的重启比 23:58:38 的定向部署早完成 23 秒，因此修复需要被推迟的统一 supervisor 重启，而非源码改动。

## 决策

知识库范围改为可勾选文件树（`client/KbTreeSelect.tsx` + `client/kbTree.ts`），读取 knowledge-base 插件自身的同源 API（`config`、`status`、`list`）——不建第二套文件 API，也不新增 host 路由。一次性加载整棵可见树使搜索覆盖每一层，并沿用知识树的显示口径：个人版顶格只显示属主子级（`personal/<callerId>` 由 KB status 解析），团队版保留受众桶；知识树隐藏的内部名称（`知识图谱`、`_trash`；点条目本就不会从 KB host 列表到达）被跳过。路径保持视图相对，与 `kbScope` 工具守卫比较的拼写一致。

选择语义移入 `src/paths.ts`，由 host 守卫（`policy.ts`）与浏览器树共享：勾选文件夹即选择其前缀并丢弃因此冗余的子孙选择；被所选上级覆盖的行显示为勾选且禁用，附覆盖提示；chips 显示存储路径（个人版显示时去掉属主前缀），支持单项移除与清空。工具/技能策略增加对可选名称的搜索框（经 `TextSearchIndex` 遵循客户端搜索规则）、可滚动勾选列表与同款 chips。全集与树读取失败均提供显式重试。

工具/技能名单即 `ui-primitives` 的共享 `CatalogPicker` 原语（搜索框、语义 icon + 名 + 描述 + 勾选行、已选 chips、清空），与技能中心共用同一图标来源：语义图标解析器与渐变 artwork 移入 `ui-primitives`（`SemanticFileIcon`、`semantic-file-icon-artwork`），技能中心的 `SkillFileIcon` 改为该共享来源的薄封装。composition 路由的全集读取携带 `{name, description}` 行（`toolUniverse`/`skillUniverse`），使选择器展示每个工具/技能的路由描述；该 host 字段在统一 supervisor 重启时生效。

## 备选方案

**复用 knowledge-base 的 `KnowledgeFileTree` 组件。** 被否决：它内联 better-sidebar 浏览器（不可勾选）、说绝对工作区路径，且位于另一仓库的客户端 bundle；选择器改为复用其数据面与显示口径。

**按层懒加载、搜索只覆盖已加载行。** 被否决：搜索会静默漏掉未展开文件夹，正是本次要消除的不友好行为；个人版树很小，团队版列表已经权限过滤。

**三态联动勾选。** 被否决：联动会枚举叶子，而存储模型是前缀——所选文件夹必须覆盖之后新增的文件而无需重新勾选。

## 后果

组件与辅助函数 spec 覆盖口径、覆盖态、chips、搜索与重试路径；host 守卫在共享 `paths.ts` 之上保留自己的 policy spec。共享选择器与图标来源位于 `ui-primitives`——一个启动时缓存的静态基线：动态插件 lib 可热服务，但导入新 `CatalogPicker`/`SemanticFileIcon` 导出的构建须在 supervisor 重启加载新基线后才能解析它们，composition 路由的 `{name, description}` 全集同样在该重启时生效。因此导入新基线的 bot-agent/skill-center lib 必须与基线重启一同部署，不能先于基线热部署。Playwright 系统用例跑在 release 的隔离 dev 实例（全新启动、新基线）上，绝不触碰生产 3080。
