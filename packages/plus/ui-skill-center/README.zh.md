---
description: "侧边栏技能中心：以分类色块市场浏览已加载技能、切换模型调用、新建、删除，并添加 GitHub 仓库中的技能。"
kind: "package-reference"
---

# @sparkelf/dsh-client-ui-skill-center

[English](README.md) | 中文

<a id="summary"></a>
## 概述

dsh Web 侧边栏的技能中心：把已加载技能作为按来源分组、带逐技能种子头像的市场行浏览，启用或停用模型调用，新建技能，把技能删除到可恢复的回收站，添加某个 GitHub 仓库持有的技能，并以品牌行加详情页列出连接器。窄屏折叠为单列，配底部标签栏与汉堡筛选抽屉。

<a id="what-it-does"></a>
## 功能

- **侧边栏入口**「技能中心」打开一个面板，它通过官方 `sidebar.panellist` 槽位与键控的 `main` 页面槽位注册 —— 与「插件」面板用的是同一批槽位，因此行、标签与选中态由外壳负责。
- **市场行**：按发现来源分组（系统内置 / 运行时 / `~/.agents/skills` / `~/.dsh/skills` / 项目 `.agents/skills` / 项目 `.dsh/skills` / 自定义目录）。每行以逐技能种子头像开头 —— 暗色 tile 上的彩色形状加双眼 —— 随后是名称与单行简介，技能旁有翻译时用译文，否则用注册表的描述。分组之间以 hairline 分隔，「查看全部」开关位于组头；分组预览六行，选中分类 pill 或输入搜索词会把分组浏览折叠为单一完整列表。
- **分类色表**：每个技能解析到一个市场分类（ai / coding / git / devops / search / security / data / writing / design / browser / general）：优先取显式 `category` 前置块，否则按名称与路由文本做关键词分类，再否则归入 `general`。分类拥有一个 hue 与一个自写的 lucide 风格 glyph，用于筛选 pill 与详情分类标签；hue 与路径均为原创，未抄 LobeHub。行头像本身按技能名在形状集与采样调色板上取种子，因此同分类的两个技能仍然彼此可辨。
- **搜索**：经共享 `TextSearchIndex` 的防抖本地优先查询（名称与译文标题模糊匹配，路由文本与路径子串匹配）。粘贴 `github.com` 仓库地址会浮现一张添加卡，其「+」执行安装路由后变为已添加。
- **详情**：行打开一个弹窗，含统计头（色块、名称、已安装 pill、分类）、技能事实，以及以滚动区块展示的技能自己的 `SKILL.md` 正文。正文在弹窗打开时才读取，因此长技能在没人点开前不产生任何开销。
- **行操作**：模型调用开关与上架主按钮保持内联；「⋯」溢出菜单容纳详情、取消共享与危险删除操作。
- **连接器市场**：连接器以分类组的两列品牌行列出 —— 暗色 tile 上的厂商 logo 取自 `@lobehub/icons`（MIT）或 `simple-icons`（CC0-1.0），两集都未收录的厂商用自写首字 tile —— 行尾为连接控件。行主体打开详情页，启用开关、逐能力开关与写明开发者、集成方、分类、网站的信息卡都归详情页所有。
- **GitHub 添加**：`POST /api/dsh-skill-center/install-github` 通过可注入的 clone 运行器浅克隆仓库，扫描其可能持有技能的约定目录，把每个技能拷入用户技能根目录，并总是清理临时检出。
- **启用 / 停用**：改写技能 YAML 前置块里的 `disable-model-invocation`。该字段是就地编辑而非重新序列化，因此注释、键顺序与正文都原样保留。
- **新建**：在用户级或项目级根目录下写入一个标准的 `SKILL.md`。
- **删除**：把技能移入同级的 `.trash` 目录，可从中恢复。
- **窄屏（≤860px）**：单列行，标签条变为带安全区让位的固定底部栏，分类筛选折叠为覆盖 scrim 的汉堡抽屉，触控目标增大到 44px，仅 hover 的填充获得 focus 与 active 等价态。

<a id="table-of-contents"></a>
## 目录

- [功能](#what-it-does)
- [设计](#design)
- [安装](#install)
- [模型体验](#model-experience)
- [已知限制和延期工作](#known-limitations-and-deferred-work)

-----

<a id="design"></a>
## 设计

读取走官方的 `ctx.skills` 注册表，因此目录与其热更新属于 harness 本身，而不是第二套扫描器。注册表的摘要有意省略文件路径 —— 它们是调用无关元数据 —— 所以写操作在真正需要触碰文件时通过 `ctx.skills.get()` 解析路径。这些调用共享的目录由 `collect()` 缓存，因此该解析不是第二次全量扫描。

三个写操作在官方没有等价物；注册表是只读的。正文路由先解析面板列出的文件，再走 `ctx.skills.get()`，最后走配置的 `translationRoot`：内置技能的正文安装在已安装的包内，注册表要么报告路径、要么提供者抛错，因此任何单一来源都不能是唯一答案。

每一个颜色、边框与标签字重都来自共享别名 token（`--dsw-alias-*`），侧边栏图标是 `@deepseek-ai/dsh-client-ui-primitives` 的 `IconSkillOutline16`，因此面板与其行与旁边的官方面板一致。

市场布局、分类色表、分组预览与添加状态机在设计上参考了 LobeHub 技能市场，但全部自写；未抄任何 LobeHub 应用层代码。帧宽实测 880px 且贴边、列距 16px、行 flat 且 padding 8px、名称 15px/600 配 13px 单行简介、分类组以 hairline 分隔 —— 数值采样自参考截图。移动框架（`TabBar`、`SafeArea`、`Burger`）目前为包内组件：把它提升到 `ui-primitives` 并应用到智能体市场是需协调的后续项，因为 feature 插件不得 import 另一 feature 插件的组件。

<a id="install"></a>
## 安装

host 半边挂载 `/api/dsh-skill-center` 路由族；client 半边注册侧边栏入口与页面。两者都通过 profile 组合挂载。

<a id="model-experience"></a>
## 模型体验

无，因为本包是一个 Web GUI 表面：它注册一个侧边栏入口与一个面板，不贡献任何工具、系统提示段或会话事件。

#### KV Cache effect

无；本包拥有的任何字符串都不会抵达模型请求，因此请求的可缓存前缀不受该面板任何行为的影响。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制和延期工作

No runtime invariant companion is published. 本包不拥有任何持久化的包内状态：路由处理器读取技能注册表并写入技能文件，每一个可观察结果都由路由测试覆盖。

- **删除会拒绝符号链接的技能**：通过符号链接发现的技能没有唯一归属目录可移动，因此对它不提供删除操作。
- **列表省略文件路径**：注册表提供的行没有路径，因此面板既无法为它提供删除，也无法按路径读取它的正文；这两者是否适用，只有真正执行该操作时才知道。
- **分组跟随发现来源标签，而不是文件路径**：报告了无法识别的来源的提供者会落到自定义分组。
- **GitHub 添加需要 host 上有 git**：安装路由外调 `git clone --depth 1`；没有 git 的 host 会报告可读的克隆失败并不安装任何技能。
- **移动框架为包内组件**：全局底部导航（会话 / bot / 技能 / 我的）属于外壳框架，共享提升与智能体市场应用延期到需协调的后续项。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>Working context for maintainers, click to expand</summary>

This Dev Note is working context for maintainers; shipped behavior, limits, and rationale live in the sections above.

- host 路由位于 `src`，面板位于 `src/client`。host 半边通过 `ctx.skills` 读取目录，只在某个写操作需要时才解析文件路径，因为注册表的摘要属于调用无关元数据，不携带路径。
- No runtime invariant companion is published because the package owns no durable package-local state; the route tests observe the reads and writes directly.

</details>
