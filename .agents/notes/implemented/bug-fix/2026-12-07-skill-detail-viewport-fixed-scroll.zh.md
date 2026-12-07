# Agent Note: 技能详情在栏内滚动，而不是整页滚动

Status: implemented

[English](2026-12-07-skill-detail-viewport-fixed-scroll.md) | 中文

## Problem

用户报障（12-07）：技能中心详情页整页随包文件树滚动，浏览长技能包时返回操作与技能头部被滚出视野。页容器（`.page`）是唯一滚动口；详情两栏 grid 按内容定高（`align-items: start`，无高度约束），文件树完全没有限高，长文件列表直接把整页撑高。共享 DetailDocument 把 Markdown 区域限制在 `min(560px, 60vh)`，但该上限既约束不了文件树，也不保证头部加正文在矮视口内放得下。

## Decision

各宽度详情均为视口固定布局。详情打开时页面挂 `pageDetail`（`overflow: hidden`，flex 纵向），高度链 page → SafeArea → pageContent → detailPage → detailColumns 把两区约束到面板高度；grid 行为 `minmax(0, 1fr)` 且 `align-items: stretch`。

阅读栏的 previewCard 与 previewBody flex 填满该栏。DetailDocument 区域保留自己的可键盘聚焦滚动口；技能中心样式只通过稳定的 `data-detail-document` section 属性与其 `role="region"` 子节点解除 primitive 的视口上限（`flex: 1; min-height: 0; max-height: none`），让该区域填满卡片且只有一条滚动条。纯文本 `bodyPre` 同样填满。

侧栏文件树卡片（`sideTreeCard`）占据侧栏剩余高度（`flex: 1`，160px 下限），树行外新增 `treeScroll` 包裹作为其滚动口；截断提示固定在其下方。`detailSide` 自身 `overflow-y: auto`，作为动作行与事实卡本身就超出该栏时的逃生口。窄屏（≤860px）把两区堆叠为两个有界 grid 行（`minmax(0, 1fr) minmax(0, 1fr)`）；各区仍在自身内部滚动，整页不滚动。文件夹折叠/展开与文件选择不变。

## Alternatives considered

**只给文件树加字面 `max-height: 60vh`，不做高度链。** 否决：头部、动作行、事实卡加 60vh 文件树仍可能一起超出视口，整页照样滚动；flex 填充足以算出精确剩余高度，而不是猜一个值。

**让 previewBody 当滚动口并关掉文档自身 overflow。** 否决：会嵌套两个滚动口，并丢掉 primitive 带无障碍标签、可键盘聚焦的区域。只解除上限，让该区域保持唯一滚动口。

**给 ui-primitives 的 DetailDocument 加 fill/height prop。** 本次否决：为单个消费者改共享组件 API。属性选择器覆盖留在 feature 包内；出现第二个需要 fill 的消费者时再提升为正式 prop。

## Consequences

长正文与长文件列表在各自栏内滚动时，返回操作与技能头部始终可见。该覆盖把技能中心样式耦合到 DetailDocument 的 `data-detail-document` 属性与 `role="region"` 子节点——两者都是 primitive 无障碍契约的一部分，未来改 markup 必须保留它们或同步更新覆盖。[插件页框架与详情分栏 note](../feature/2026-12-05-plugins-frame-and-skill-detail-split.zh.md) 继续拥有分栏结构；本 note 拥有滚动契约。

验证：包内 focused client 测试（含滚动容器与 CSS 契约断言）、tsrs 客户端 typecheck、390/854/1440 三宽度 :3091 真机浏览器验收——滚轮分别作用于文件树与正文时各自区内滚动而整页 scrollTop 保持 0、scrollHeight 等于 clientHeight，折叠/展开在滚动容器内仍可用，窄屏堆叠布局两区各自内滚且整页锁定。