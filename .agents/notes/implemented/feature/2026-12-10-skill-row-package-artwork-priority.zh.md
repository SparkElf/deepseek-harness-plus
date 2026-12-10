# Agent Note：技能行包 artwork 优先

Status: implemented

[English](2026-12-10-skill-row-package-artwork-priority.md) | 中文

## 问题

技能中心行只渲染语义 needle 表标记，因此自带品牌图标的内置技能（DolphinScheduler 的海豚、proactive-agent 的雷达、data-insight 的图表）戴的是通用文件 glyph，而不是其包 artwork。插件页已经通过 boot 元数据解析器 served 包图标；技能中心的 list 路由没有携带它们，行图标组件也没有图片路径。

## 决定

list 路由为内置技能 served 其所属包声明的图标。对每个内置注册表技能，解析其指令文件路径，上溯到最近的、命名了 npm 包的 `package.json`，并经 `dsh-app-boot` 的 `readPluginMeta` 读取该包元数据 —— 与插件页同一个解析器，以 manifest 路径为解析基，确保持有该技能的已安装副本作答。上溯在 `node_modules` 边界停止，散置技能不会继承其上方的 profile manifest。每次 list 调用每个包只读一次；结果以 `SkillEntry.icon`（data URL）传递。用户、项目与运行时技能不做解析：包 artwork 属于内置行，项目技能不得继承所浏览仓库的图标。

`SkillFileIcon` 拥有优先级：served 的 `artwork` data URL 以 `img` 按请求边长渲染，`object-fit: contain`，即插件页的 manifest 图片处理；加载失败记录失败的 URL 并把位置交还语义标记，不同的 URL 会再次尝试。无 artwork 时语义标记不变。`SkillRow` 传入 served 图标；市场行共享同一组件与优先级，远端条目没有 served 图标期间保持语义标记。详情头部也戴 served 图标，且技能级 `icon.svg` 优先于包图标；该扩展归 [逐技能图标与渐变优先](2026-12-10-per-skill-icon-gradient-priority.zh.md) 拥有。语义标记设计本身保持 [左对齐 880 框架与技能语义文件图标](2026-12-04-ui-width-and-semantic-skill-icons.zh.md) 交付的样子；本笔记在其上增加 artwork 优先级。

## 后果

内置行在双主题下展示其包品牌标记（凡包声明了有效图标且技能未自带 `icon.svg`）；无图标的包保持语义标记，needle 表仍是 fallback 的拥有者。list 路由每次调用为每个不同的所属包支付一次元数据读取，受解析器 256 KiB 图标上限约束。manifest 声明了图标但被解析器拒绝的包不 served 图标、保持语义标记，而不是让 list 失败。广场远端条目保持语义标记；详情头部与技能级扩展归 [逐技能图标与渐变优先](2026-12-10-per-skill-icon-gradient-priority.zh.md) 拥有。

## 曾考虑的替代

在客户端从 plugin-manager bundle 列表解析图标被否：内置技能包并非都是顶层 bundle，且技能与包之间的名称匹配不是契约。在技能中心内复制 manifest 图标读取被否：boot 解析器拥有图标校验（媒体类型、大小上限、包内约束），第二份副本会与之漂移。
