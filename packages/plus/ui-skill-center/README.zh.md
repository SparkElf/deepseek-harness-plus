---
description: "侧边栏技能中心：以语义图标市场浏览已加载技能、切换模型调用、新建、删除、添加 GitHub 仓库中的技能，并在广场标签页浏览与安装公开市场技能。"
kind: "package-reference"
---

# @sparkelf/dsh-client-ui-skill-center

[English](README.md) | 中文

<a id="summary"></a>
## 概述

dsh Web 侧边栏的技能中心：把已加载技能作为按来源分组、带逐技能语义图标的市场行浏览，启用或停用模型调用，新建技能，把技能删除到可恢复的回收站，并添加某个 GitHub 仓库持有的技能。广场标签页浏览公开的 ClawHub 市场（以及配置了 token 的 skills.sh 索引），并在来源与风险确认后安装单个条目。连接器归官方「插件 / Connectors」页管理，不在此处。窄屏折叠为单列，配底部标签栏与汉堡筛选抽屉。本包还以内置 provider 形式随包发行 `skill-authoring` 元技能，技能编写规范因此与技能中心本体一起到达用户。

<a id="what-it-does"></a>
## 功能

- **侧边栏入口**「技能中心」打开一个面板，它通过官方 `sidebar.panellist` 槽位与键控的 `main` 页面槽位注册 —— 与「插件」面板用的是同一批槽位，因此行、标签与选中态由外壳负责。
- **市场行**：按发现来源分组（系统内置 / 运行时 / `~/.agents/skills` / `~/.dsh/skills` / 项目 `.agents/skills` / 项目 `.dsh/skills` / 自定义目录）。每行以其图标开头 —— 内置技能的所属包声明了图标且 host 已 served 时用包 artwork，否则用逐技能语义标记：透明底上的彩色 logo 本体，无外层 tile、边框或背景块 —— 随后是名称与单行简介，技能旁有翻译时用译文，否则用注册表的描述。分组之间以 hairline 分隔，「查看全部」开关位于组头；分组预览六行，选中分类 pill 或输入搜索词会把分组浏览折叠为单一完整列表。展开的分组与完整列表按 24 行一页经共享页码器分页——上一页/下一页夹数字页码、当前页高亮——新搜索词、分类或标签页回到第一页，分类计数保持全局。组头使用 locale 字典中面向读者的来源名称（系统内置 / 个人 / 项目 / 仓库 / 自定义 / 运行时），不展示 host 报告的发现根路径。
- **语义图标表**：一张有序 needle 表先按技能名、再按路由描述、再按市场分类把每行解析到一个图标 kind。文档类（markdown、表格、pdf、幻灯、Word、web）与 TypeScript / JavaScript 品牌方块委托共享 primitives 文件画稿；其余 kind（docker、python、shell、git、chart、cloud、search、shield、pen、office、form、book、plugin、layout、memory）是图形本体自带颜色的 logo 式标记。行与详情头部优先使用 served 的图标：list 路由先读技能指令文件同目录的自有 `icon.svg`（插件包内 `skills/<name>/icon.svg`，或用户/项目 SKILL.md 旁），内置技能再回落到所属包声明的图标，作为 data URL served；图片加载失败时回落到语义标记。技能级图标优先于包级，因此一个插件承载多个技能时各自着装、不共用一个标记。技能中心在共享解析器之前保留自有 git 工作流 override 针（`dataops-push`、`release-pr`、`stacked-pr`、`pre-push`、`pull-request`），使推送/发布/PR 技能即便路由描述提到代码或行文也保持 git 渐变 logo；bot 范围选择器读取的共享 primitives 表不变。按用户 2026-12-10 审美裁定，这些技能图标以填充彩色圆润渐变优先于克制线稿。市场分类（ai / coding / git / devops / search / security / data / writing / design / browser / general）仍驱动筛选 pill 与详情分类标签。
- **搜索**：经共享 `TextSearchIndex` 的防抖本地优先查询（名称与译文标题模糊匹配，路由文本与路径子串匹配）。粘贴 `github.com` 仓库地址会浮现一张添加卡，其「+」执行安装路由后变为已添加。
- **详情**：行打开一个内页：头部为语义图标、名称与仅已上架且可共享技能才有的「已共享」徽章，下方两栏 —— 阅读栏预览选中包文件（默认 SKILL.md），320px 操作侧栏承载单行动作（启用/停用切换，非内置技能再并排上架或取消共享）、紧凑事实卡（何时使用、分类与面向读者的来源名称；不展示 raw level、提供方与文件系统路径）与点击即切换预览的包文件树。桌面端详情占满面板高度，正文与文件树各自在栏内滚动，返回操作与头部始终可见。文件在详情打开时才读取，因此长技能在没人点开前不产生任何开销。
- **行操作**：行面只有模型调用开关与「⋯」菜单按钮两个控件；「已共享」徽章仅在广场审核通过且可共享时出现，内置行不挂任何共享徽章。「⋯」溢出菜单依次容纳上架/重新提交与取消共享（仅非内置技能；内置技能随运行时发行，不属于工作区自有内容，广场不承载）、详情、以及以 hairline 分隔的危险删除操作。删除对拥有真实文件的技能可用，对符号链接与无路径行隐藏，内置行的删除菜单项禁用并以 tooltip 说明原因。
- **GitHub 添加**：`POST /api/dsh-skill-center/install-github` 通过可注入的 clone 运行器浅克隆仓库，扫描其可能持有技能的约定目录，把每个技能拷入用户技能根目录，并总是清理临时检出。
- **公开市场**：广场标签页聚合匿名的 ClawHub 目录，以及当 `skillsShTokenRef` 指向持有 Vercel OIDC token 的凭据时的 skills.sh 索引。每个源各自持有缓存、ETag 复验、429 退避与失败状态，因此单个源不可达绝不会清空整页。合并列表跨来源按 24 行一页连续分页，每行来源徽章不变。头区单行承载标题与全局计数、来源状态 chips、右对齐的排序下拉——对跨源合并列表提供安装量最多（默认）、名称 A-Z、最近更新三种排序；来源缺该字段的行排末位并披露条数，切换排序回到第一页，计数与徽章保持全局。列表随标签页进入与搜索自动刷新，头区不设手动刷新。卡片展示带市场发布能力的来源徽章；安装先弹出含来源、出处与第三方风险提示的确认弹窗，只有确认后的请求才执行安装。ClawHub 原生条目从其 ZIP 包安装，skills.sh 索引条目经其源 GitHub 仓库（install-github 克隆路径）安装，skills.sh API 条目从其文件快照安装 —— 全部经同一个扫描-拷贝写入器落入用户技能根目录。
- **启用 / 停用**：改写技能 YAML 前置块里的 `disable-model-invocation`。该字段是就地编辑而非重新序列化，因此注释、键顺序与正文都原样保留。
- **新建**：在用户级或项目级根目录下写入一个标准的 `SKILL.md`。
- **内置技能**：把 `skill-authoring`（技能编写元技能）从 `skills/skill-authoring/` 注册为内置 provider；catalog 元数据读取技能自己的 frontmatter，发布白名单携带整个技能目录（含 `icon.svg`）。
- **删除**：先弹出点名该技能的确认弹窗；确认后把技能移入同级的 `.trash` 目录（可从中恢复）并重新加载列表。删除失败时行保留，失败经一个应用级 `shell.overlay` toast 报告，通知不随面板离开而消失。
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

`files` 与 `file` 路由为详情页提供技能包的真实文件：`files` 遍历技能目录（跳过点条目与符号链接，数量与深度有界），`file` 读取被限制在包根内的一个选中相对路径，仅对主文件剥离 frontmatter，标记二进制内容，并把预览截断在 256 KB。

市场聚合器（`src/market.ts`）每次激活一个实例：其列表缓存与限流退避挂在实例上。ClawHub 是开箱即用的源；skills.sh 在 token 解析成功前保持 `needs-auth`，因为其每个端点都要求 Vercel OIDC token。安装路由从源重新解析条目文件，而不信任客户端提供的引用，拒绝 ClawHub `malicious` 审核判定，并要求 `confirmed=true`。

每一个颜色、边框与标签字重都来自共享别名 token（`--dsw-alias-*`），侧边栏图标是 `@deepseek-ai/dsh-client-ui-primitives` 的 `IconSkillOutline16`，因此面板与其行与旁边的官方面板一致。

技能图标解析序为：served 技能/包 artwork → 品牌针 logo → git 工作流 override → 共享语义标记。每个标记本体 contain 适配进文件文档基准盒 —— office 文档glyph 的可见宽（共享 28 单位 viewBox 的 x 1.60913–26.3909）配请求边长的高 —— 因此任何行的图标都不显得是等比例缩小的文件图标：宽高都不超过基准、且至少一维相等；library 资产的 viewBox 因此等于其可见内容边界，office 文档三件亦裁到同一文档内容盒：其在基准盒下的渲染尺寸保持用户批准的宽高不变。`icon-library/` 是包自有的品牌 logo 与自绘渐变图标来源，经 `icon-library/**` `files` 条目随包发行，`manifest.json` 在商标 nominative-use 政策下记录每资产的来源、许可、品牌、技能映射与 SHA-256。`src/client/skill-brand.ts` 自有品牌针表，在共享解析器描述针之前从技能名解析品牌，因此描述提到文档或表格的连接器技能保留其品牌 logo 而非文件标；品牌 logo 经包资产路由从 `src/client/assets/brands/` 渲染。共享 base 针表与 bot 范围选择器不动。见 `icon-library/README.md`。

市场布局、分类色表、分组预览、页码器与添加状态机在设计上参考了 LobeHub 技能市场，但全部自写；未抄任何 LobeHub 应用层代码。页码器沿用 LobeHub 实测图案——上一页/下一页加数字页码、右对齐列表底部、当前页高亮——行列表按 24 行一页，复用共享 Pill 原子与面板图标按钮。排序下拉沿用 LobeHub 实测的排序控件形态——描边触发器带排序箭头、当前标签与下箭头，展开带勾选的选项菜单——经共享 Menu 原子渲染；头区在桌面宽度保持标题、计数、来源 chips 与触发器单行，≤860px 时至多两行。页容器采用官方插件页的几何：响应式左右内边距 `clamp(24px, 4vw, 48px)`（≤767px 时 20px）、居中 960px 列、头部 28px 顶部内边距、头部与内容间 32px、底部 48px。行保留参考的 flat 8px padding、名称 15px/600 配 13px 单行简介、列距 16px、分类组以 hairline 分隔。详情内页分为阅读栏 —— 选中包文件的预览（默认 SKILL.md） —— 与 320px 操作侧栏：单行动作（启用/停用切换，非内置技能并排分享操作）、紧凑事实卡、以及点击即切换预览的包文件树；窄屏时侧栏堆叠到阅读栏下方。详情在各宽度锁定整页滚动：阅读区正文与侧栏文件树是仅有的滚动口，各自以面板高度为界；窄屏把两区堆叠为两个有界行，各自在内部滚动。移动框架（`TabBar`、`SafeArea`、`Burger`）目前为包内组件：把它提升到 `ui-primitives` 并应用到智能体市场是需协调的后续项，因为 feature 插件不得 import 另一 feature 插件的组件。

<a id="install"></a>
## 安装

host 半边挂载 `/api/dsh-skill-center` 路由族；client 半边注册侧边栏入口、页面，以及外壳 overlay 槽位中的删除失败通知。两者都通过 profile 组合挂载。

<a id="model-experience"></a>
## 模型体验

面板是一个 Web GUI 表面：它注册一个侧边栏入口与一个面板，不贡献自己的工具、系统提示段或会话事件。内置的 `skill-authoring` 技能可被模型调用：其 catalog 描述进入模型路由用的技能目录，正文仅在 skill 工具调用时加载。

#### KV Cache effect

内置技能的 catalog 描述加入可缓存前缀中的技能目录；其正文与参考仅在调用时加载，因此未使用的技能只占一行目录，面板自身行为仍不抵达任何模型请求。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制和延期工作

No runtime invariant companion is published. 本包不拥有任何持久化的包内状态：路由处理器读取技能注册表并写入技能文件，每一个可观察结果都由路由测试覆盖。

- **删除会拒绝符号链接的技能**：通过符号链接发现的技能没有唯一归属目录可移动，因此对它不提供删除操作。
- **列表省略文件路径**：注册表提供的行没有路径，因此面板既无法为它提供删除，也无法按路径读取它的正文；这两者是否适用，只有真正执行该操作时才知道。
- **分组跟随发现来源标签，而不是文件路径**：报告了无法识别的来源的提供者会落到自定义分组。
- **GitHub 添加需要 host 上有 git**：安装路由外调 `git clone --depth 1`；没有 git 的 host 会报告可读的克隆失败并不安装任何技能。
- **skills.sh 需要 Vercel OIDC token**：skills.sh 的每个 API 端点都以短时效 Vercel OIDC token 鉴权，因此在 `skillsShTokenRef` 指向持有该 token 的凭据之前，该源保持关闭（`needs-auth`）；ClawHub 的浏览与安装不依赖它。
- **市场发布延期**：徽章标明 ClawHub 可发布、skills.sh 只读，但本轮不提供发布路由；向公开市场发布是独立的后续项。
- **市场安装会覆盖同名本地技能**：它与 install-github 共享拷贝契约；确认弹窗在请求前说明覆盖。
- **移动框架为包内组件**：全局底部导航（会话 / bot / 技能 / 我的）属于外壳框架，共享提升与智能体市场应用延期到需协调的后续项。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>Working context for maintainers, click to expand</summary>

This Dev Note is working context for maintainers; shipped behavior, limits, and rationale live in the sections above.

- host 路由位于 `src`，面板位于 `src/client`。host 半边通过 `ctx.skills` 读取目录，只在某个写操作需要时才解析文件路径，因为注册表的摘要属于调用无关元数据，不携带路径。
- No runtime invariant companion is published because the package owns no durable package-local state; the route tests observe the reads and writes directly.

</details>
