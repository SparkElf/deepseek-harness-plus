# Agent Note: 广场市场排序控件

Status: implemented

[English](2026-12-09-plaza-sort-control.md) | 中文

## Problem

广场标签页的公开市场头区没有排序：ClawHub+LobeHub 合并列表按 host 读取顺序渲染（各源自己的热门顺序直接拼接），无法按名称或更新时间浏览。头区还放了一个手动刷新按钮，尽管列表已随标签页进入与搜索自动刷新；来源状态 chips 单独占标题下方一行。作者要求以 LobeHub 技能市场实抓为基准加排序控件，并把头区收成单行（标题+计数+来源 chips+排序）、删除刷新按钮。

## Decision

`market-sort.ts` 模块承载跨源排序；`MarketSection` 渲染单行头区——标题带全局计数、来源状态 chips、右对齐排序下拉——并在分页前对合并列表排序。

- **LobeHub 实抓参考。** 2026-12-09 ego-browser 实抓 lobehub.com/skills?category=all 测得：列表工具栏左侧一个描边 combobox 触发器（排序箭头+当前标签+下箭头，`aria-haspopup=listbox`），展开带勾选的选项菜单：Recommended（默认）、Downloads、Rating、Review Count、GitHub Stars、Recently Updated；落地页各分区链接 `sort=installCount`、`sort=commentCount`、`sort=ratingAverage`、`sort=updatedAt`。
- **选项集跟随 adapter 数据。** host adapter 提供 `installs`（ClawHub `downloads` / `stats.downloads`，LobeHub `installCount`）与 `updatedAt`（ClawHub `updatedAt` / `metrics.updatedAt`，LobeHub `updatedAt`）；skills.sh 不提供 `updatedAt`。因此控件提供安装量降序（默认，对齐 LobeHub `sort=installCount` 与 ClawHub `sort=downloads`）、名称 A-Z、最近更新降序——不做 LobeHub 的评分/评论/星数选项，因为没有 adapter 字段支撑。LobeHub 自身浏览默认是 Recommended；本处无推荐分数据，作者拍板安装量降序为默认。
- **缺字段排末位并披露。** 缺当前排序字段的行排在所有有该字段的行之后，板块渲染一条状态行披露条数。名称排序永不缺字段。
- **合并列表统一排序。** 比较器在分类筛选之后、分页切片之前运行，ClawHub 行与 LobeHub 行在同一字段上竞争；同值按显示名 tie-break 保证确定序。所有计数（头区、来源 chips、分类 pills）与来源徽章读未排序列表、保持不变；新排序与搜索词、分类一起进入第一页重置 effect。
- **图案复用。** 下拉经共享 Menu 原子渲染（`selectedId` + 勾选选择），配共享 `IconChevronsUpDownOutlineRegular` / `IconChevronDownOutlineRegular` 图形；触发器复用面板的 hairline 边框、hover 填充与焦点环 token。头区 flex 布局、触发器 `margin-left:auto`；≤860px 时两行 grid（标题+排序，再 chips）把头区限制在两行。内置与个人标签页不带排序控件。

## Alternatives considered

- **三 pill 分段控件。** 落选：三个中文标签占单行头区约 250px；LobeHub 实测形态是下拉，触发器只显示当前标签。
- **host 侧排序参数。** 落选：合并列表按源查询缓存；对已服务行做客户端排序可保持缓存、计数、徽章不变，且无需改 wire。
- **LobeHub 完整六选项菜单。** 落选：评分、评论数、GitHub 星数没有 adapter 字段；提供它们等于按缺失数据排序。

## Consequences

广场默认顺序从 host 读取顺序变为跨源安装量降序，两源交错；分页 spec 的 fixture 改为安装量随 index 递减，使其断言继续关于分页器本身。头区失去手动刷新（失败态重试按钮保留）；`market.refresh` locale key 随唯一消费者删除。来源 chips 移入头区行，移动端头区限制两行。

## Testing

`tests/market-sort.client.spec.ts`（5 例）覆盖跨源安装量序、缺字段末位与名称 tie-break、显示名 A-Z、updatedAt 降序且非法/无日期行末位、输入不可变。`tests/SkillCenterPage.market-sort.client.spec.tsx`（5 例）覆盖默认序与披露的缺失计数、无刷新动作的单行头区、排序切换保持计数/chips/徽章全局、30 行下排序切换的分页重置、内置/个人标签页无控件。包级 191/191 绿；包级 typecheck 与 tsdown 构建加 `node --check` 通过。

## Related

- [技能中心列表分页](2026-12-09-skill-center-list-pagination.zh.md) 承载本排序所重置、并在其之前切片的分页器。
- [广场 LobeHub 换源](2026-12-09-plaza-lobehub-source-swap.zh.md) 承载约束选项集的双源 adapter 字段。