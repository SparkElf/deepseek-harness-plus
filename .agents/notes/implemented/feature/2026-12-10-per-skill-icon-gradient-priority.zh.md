# Agent Note：逐技能图标与渐变优先

Status: implemented

[English](2026-12-10-per-skill-icon-gradient-priority.md) | 中文

## 问题

包 artwork 优先（[技能行包 artwork 优先](2026-12-10-skill-row-package-artwork-priority.zh.md)）让一个包里的每个技能戴同一个包图标：officecli 的四色方块同样地装扮 excel、word、pptx，knowledge-base 的书包装扮 memory。用户于 2026-12-10 裁定：每个技能应戴自己的标记，且填充彩色圆润渐变优先于克制线稿。另外，共享 `semanticFileKind` needle 表把 `dataops-push`、`dsh-repo-release-pr` 等 git 工作流技能路由到 code 或 markdown 文件标，因为其路由描述在任何 git 针之前先提到代码或行文，于是它们失去 git 渐变 logo。

## 决定

list 路由经 `readSkillIcon` 读取技能指令文件同目录的自有 `icon.svg`：插件包内 `skills/<name>/icon.svg`，包根技能（如 knowledge-base）的包根 `icon.svg`，或用户/项目 SKILL.md 旁的文件。它以 `data:image/svg+xml;base64` URL served，受与 boot 解析器相同的 256 KiB 上限约束；缺失、非普通文件或超限返回 undefined。技能级图标优先于包级图标，包级仍是内置技能的回落。scanned 用户与项目技能现在解析自有图标；包 artwork 仍只属于内置行，项目技能绝不继承所浏览仓库的包图标。`SkillEntry.icon` 携带作答的那个。`SkillFileIcon` 把 served 图标以 `img` 渲染在语义标记之上，详情头部现在也传入它，反转了早先的详情头部例外。

技能中心在共享解析器之前保留自有 `SKILL_KIND_OVERRIDES` needle 表，把 git 工作流名 `dataops-push`、`release-pr`、`stacked-pr`、`pre-push`、`pull-request` 映射到 git 渐变 kind。bot 范围选择器读取的共享 primitives 表不变。

专属渐变图标随包发布：excel（绿表）、word（蓝 W）、pptx（橙 P）、memory（大脑）、data-insight-analysis（渐变 chart）；pdf 技能是用户级，其红图标作为本地产物置于 `~/.dsh/skills/pdf/SKILL.md` 旁。officecli 四色方块与 knowledge-base 书包包图标保留，分别用于包行与 kb 技能，DolphinScheduler 海豚不变。data-insight 包图标此前声明但缺失，现以同一渐变 chart 补回。

## 后果

每个技能戴自己的标记，一个包承载多个技能时不再共用一个图标。逐技能读取是指令文件旁的一次 stat 与 read，受 256 KiB 约束，静默回落到包图标或语义标记。override 归 plus 自有，base 消费者保持共享解析器。审美裁定——填充彩色圆润渐变优先于克制线稿、技能级图标优先于包级——记录在案供后续画稿。每个带图标的插件包把其 `icon.svg` 纳入 `files` 白名单，使发布 tarball 携带它。

## 曾考虑的替代

在客户端于 `artwork` 之外另设 `skillIcon` prop 被否：host 把技能级优先于包级折叠进单一 `icon` 字段，客户端优先级链以单 prop 保持 artwork 优先于语义。修改共享 base needle 表被否：bot 范围选择器与其他 base 消费者读取它，故 git 工作流 override 只归技能中心。
