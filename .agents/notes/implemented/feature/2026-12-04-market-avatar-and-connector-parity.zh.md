# Agent Note：市场头像逐条目取种子，连接器配置归详情页

Status: implemented

[English](2026-12-04-market-avatar-and-connector-parity.md) | 中文

## 问题

技能市场把同一分类的每一行都绘成同一块渐变色相 tile，智能体市场复用同一配方，于是分类内部的行彼此无法区分 —— LobeHub 参考给每个条目自己的彩色标记。连接器 tab 渲染带边框的卡片，启用开关与每个能力开关都内联在卡片上，而参考按分类组列品牌行、把全部配置移入详情页。帧宽也偏离参考：技能列 960px 且带内边距、智能体帧 880px 但 24px padding 把内容压到 832px、列距 24px、简介两行。

## 决策

实测参考而非猜测。LobeHub 所有公开市场入口（`app.lobehub.com/marketplace/*`、`lobechat.com/discover*`、`lobehub.com/marketplace/*`、preview 主机）都返回登录墙或死路由，匿名拿不到计算样式；参数来自对产品截图的像素测量，并以我们自己的截图标定（已知 CSS 的 40px tile 量得 80 device px，定标 DPR=2）。实测契约：880px 贴边帧、16px 列距、flat 行 padding 8px 行距 4px、40px 暗色 tile（`#121212` 底、`#292929` hairline、约 10px 圆角）承载约 24px 的彩色形状加双眼、15px/600 名称配 13px 单行简介、15px/600 组头带朴素计数且「查看全部」位于组头右侧、组间 hairline 分隔。

`BotAvatar` 的目录自写绘制该标记：十个自写填充形状（blob、六边、幽灵、星、猫、书、杯、云、灯泡、透镜）与从截图采样的十色调色板。bot key 走精选目录映射，未知 key 同法取种子；技能已离开 creature 配方改佩语义文件图标 —— 见[880 帧左对齐与语义技能图标](2026-12-04-ui-width-and-semantic-skill-icons.zh.md)。分类色表保留为功能 glyph 路径来源。tile 底、hairline 与瞳孔读共享 alias token，双主题可用。

连接器 tab 变为市场：同一种 flat 两列行的分类组、每行一个品牌 tile、行尾「+」连接控件。`BrandLogo.tsx` 按厂商 needle 映射 `@lobehub/icons`（MIT）标记，图标集未收录的厂商回落到自写首字 tile。行主体打开详情页，启用控件、能力开关与写明开发者、集成方、分类、网站的信息卡归详情页所有；`Connector` 增加可选 wire 字段 `category`、`website`、`developer`、`integrator`，集成方默认 `DSH Plus`。

## 曾考虑的替代

**抄 LobeHub 的头像或市场组件。** 否决：应用层为 Community License；只复刻视觉配方与采样色值，路径与组件全部自写。

**从 `@lobehub/icons` 的聚合入口或品牌 index 导入。** 否决：两者都 re-export 需要 `antd-style` → `antd` 的 avatar 包装，而本插件不带该依赖。品牌 `components/Mono` 入口是纯 SVG，直接导入。该集只收录 provider 品牌（Notion、Github、Google、Microsoft、Tencent、Cloudflare、Aws、Azure、OpenAI、Anthropic），故由 `simple-icons` 14（CC0-1.0）提供产品品牌 —— Gmail、Google Calendar、Slack、Linear、Jira、YouTube、WhatsApp、X、WeChat、ClickUp、Cal.com、Figma、Confluence、Dropbox、Zoom、Discord、Telegram —— 以 path 数据按各品牌自有色绘制。两集都未收录的厂商（飞书、钉钉、WeCom、腾讯会议/文档）走首字 tile。

**把连接器开关留在卡片上。** 被产品参考否决：配置归详情页；列表只保留连接 affordance 与已连接态。

**从已登录会话抓计算样式。** 否决：不索取也不使用凭据；以已知 CSS 的截图做像素标定即可得到同参数，无需账号。

## 后果

分类内部的行彼此可辨，两个市场共享同一实测帧；技能 client bundle 因内联品牌标记增至约 210kB（gzip 约 51kB）。连接器列表不再暴露开关，页级 tab spec 改走 行 → 详情 → 连接 路径。[技能中心市场 note](2026-12-04-skill-center-market-ui.zh.md) 保留分组/搜索/安装决策；本 note 负责头像配方、实测帧与连接器行/详情拆分。跨两包共享头像模块仍为后续项：feature 插件不得 import 另一 feature 插件的值，故每包自持形状集副本。
