# Agent Note: 技能中心读作分类色块市场

Status: implemented

[English](2026-12-04-skill-center-market-ui.md) | 中文

## Problem

技能中心过去把技能列为按发现来源分组的朴素竖卡，每行一个通用 glyph，内联 `.includes()` 搜索，且每个操作（上架、取消共享、删除、详情）都渲染为独立按钮。它读起来不像市场：没有分类身份、没有分组预览、没有仓库安装入口、没有窄屏布局。Plus 设计参考要求 LobeHub 技能市场语言 —— 分类 hue 色块、六行分组预览加查看全部、本地优先且能添加粘贴的 GitHub 仓库的搜索、次级操作收进溢出菜单的已安装行，以及移动框架。

## Decision

仅在 `packages/plus/ui-skill-center` 内重写面板。自写的 `categories.ts` 拥有分类 → hue + lucide 风格描边 glyph 色表，并按 显式 `category` 前置块 → 名称与路由文本关键词分类 → `general`（slate）解析每个技能。筛选 pill 为纯文字加计数，行标记是语义文件图标（`SkillFileIcon.tsx`）：文档 kind 委托共享 primitives 文件 artwork，功能 kind 在暗色 hairline tile 上描分类表的 lucide 风格 glyph —— 见[880 帧左对齐与语义技能图标](2026-12-04-ui-width-and-semantic-skill-icons.zh.md)。帧宽、字号与连接器行/详情拆分遵循实测市场参考 —— 见[市场头像与连接器 parity](2026-12-04-market-avatar-and-connector-parity.zh.md)。`SkillRow.tsx` 以市场行（语义文件图标、名称/简介主体、内联开关、容纳上架/取消共享/详情/危险删除的溢出 `Menu` —— 见[技能行溢出菜单与删除确认](2026-12-07-skill-row-overflow-and-delete-confirmation.zh.md)）取代竖卡，并带统计头、事实与技能自己的 `SKILL.md` 的详情弹窗。

页面经共享 `TextSearchIndex`（client search rule）索引本标签技能，250ms 防抖，每个来源分组预览六行并带查看全部开关，选中分类 pill 或查询时折叠为单一完整列表。粘贴 `github.com` 地址浮现添加卡，其「+」调用新增的 `install-github` host 路由：可注入的 clone 运行器浅克隆仓库，处理器扫描其可能持有技能的约定目录，把每个技能拷入用户技能根目录，并总是清理临时检出。host 扫描器同时读取可选 `category` 前置块。

移动框架（`TabBar`、`SafeArea`、`Burger`）为包内组件。跨断点 DOM 中只保留一个 `tablist`；CSS 在 ≤860px 把它移为带安全区让位的固定底部栏，网格折叠为单列，分类筛选折叠为覆盖 scrim 的汉堡抽屉，触控目标增大到 44px，仅 hover 的填充获得 focus 与 active 等价态。

## Alternatives considered

**import 兄弟 bot-agent 的 `HueTile`/市场组件。** 否决：feature 插件不得 runtime-import 另一 feature 插件的值，且 bot-agent 正由另一线程重建。tile 与色表在本包内自写。

**现在把移动框架提升到 `ui-primitives`。** 延期：这会把改动扩进一个有自身门禁的 base 包，而智能体市场消费方（bot-agent）本轮不可碰。框架保持包内；提升与智能体市场应用是需协调的后续项。

**把每个行操作都移进溢出菜单。** 对上架主按钮否决：plaza/publish/scope specs 定位可见的「上架」按钮，且上架是行的主操作。主按钮保持内联；详情/取消共享/删除移进菜单，唯一把「取消共享」读作内联文案的 plaza 断言改为先打开菜单。已被[技能行溢出菜单与删除确认](2026-12-07-skill-row-overflow-and-delete-confirmation.zh.md)取代：用户明确指令把上架主按钮收进菜单。

**新增全局底部导航（会话 / bot / 技能 / 我的）。** 否决：那属于外壳框架（`ui-layout`），是另一线程的 WIP。本轮只适配技能中心自身的标签与筛选。

## Consequences

技能中心读作带分类身份、分组预览、本地优先搜索、GitHub 添加状态机与窄屏布局的市场。`install-github` 路由外调 `git clone --depth 1`，因此没有 git 的 host 报告可读的克隆失败并不安装任何技能；clone 运行器可注入，故路由测试无需真实 git 即可驱动。受影响的 plaza/styles specs 随 intentional 行为更新；包内套件绿。共享 `TextSearchIndex` 给私有 client bundle 增加 `fuzzysort`（inline-safe 层）。移动框架的共享提升、智能体市场应用与全局底部导航仍是延期后续项。
