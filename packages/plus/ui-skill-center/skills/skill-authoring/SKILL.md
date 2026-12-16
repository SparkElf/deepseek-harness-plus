---
name: skill-authoring
summary: DSH 技能编写规范：目录怎么放、frontmatter 写什么、references 怎么拆、图标怎么画、怎么随包发布
description: 新建、编写、检查或改写 DSH 技能时使用。用户说「做一个技能」「写个技能」「生成技能」「新建技能」「技能模板」，或要把一套流程、SOP、角色准则写成技能；要拆开或合并技能的 references；要写 frontmatter、sections 工具绑定、icon.svg 图标；要查技能为什么没被技能中心发现、图标不对、描述误触发、发布后技能丢了；要问技能目录怎么放（frontmatter / references / assets / scripts / package.json 的 files）。英文触发词：authoring a new DSH skill, writing SKILL.md frontmatter and references, binding tool groups via sections, choosing skill icons, shipping a bundled skill inside a package. 不触发：给部门或用户分配已有技能（那是平台管理侧的技能）；写普通文档、README 或文档站（用 dsh-doc）。
---

# 技能编写（Skill Authoring）

把一套能重复使用的做法写成 DSH 技能：一个简洁的 `SKILL.md` 入口，加一个按需读取的 `references/` 目录，再加一个 `icon.svg` 图标。技能可以随 npm 包发给用户，也可以放进磁盘上的技能目录，让技能中心扫描到。

这份技能说明 DSH 技能该怎么写。细节分在五份参考里，按当前任务只读需要的那份，不要一次全读。

## 什么时候用

- 要新建、编写技能，或把一套流程、SOP、角色准则整理成技能；
- 要检查、改写、拆分或合并已有技能的 SKILL.md 和 references；
- 要写或改 frontmatter（触发词、summary、sections 工具绑定、invocation）；
- 要做 icon.svg，或排查技能图标 / 图标分类不对；
- 技能没被技能中心发现、发布后技能或图标丢了、description 让模型误触发；
- 要把技能随 npm 包发布（包内放技能、注册、打包白名单、升版本号和发布）。

## 按任务选参考

| 你的任务 | 读哪份参考 | 会得到什么 |
|---|---|---|
| 从零做一个技能：想清需求 → 建目录 → 写入口 → 写参考 → 绑工具 → 画图标 → 验证 → 发布 | [references/workflow.md](references/workflow.md) | 完整步骤、命令和检查清单 |
| 查目录怎么放、frontmatter 有哪些字段、sections 怎么写、图标规范、打包要带哪些文件、技能该放在哪个目录 | [references/structure.md](references/structure.md) | 能照着核对的目录、字段和位置规范 |
| 写内容：入口要多短、references 怎么拆、description 触发词怎么写 | [references/authoring.md](references/authoring.md) | 简洁入口和好查的参考文件 |
| 和其他技能配合：跨技能引用、规则由谁写、工具组归谁、包内共用文件放哪 | [references/collaboration.md](references/collaboration.md) | 不重复写第二份规则 |
| 抄现成骨架，或对照常见错误改（太碎 / 太长 / 规则重复 / 图标不对 / 发布漏文件） | [references/templates.md](references/templates.md) | 可复制的模板和反例改法 |

加载参考用 `skill` 工具的 `ref` 参数，例如 `skill({ name: "skill-authoring", ref: "references/workflow.md" })`；运行环境里的 `skill` 工具没有 `ref` 参数时，直接读取对应文件。这个技能没有用 `sections` 绑定需要解锁的工具组：写技能用通用的 read / write / edit / bash 就够了，不需要解锁。

## 必须遵守的规则

- **入口要短**：SKILL.md 只写什么时候用、按任务去哪份参考、几条必须遵守的规则；细节放进 references。同一个事实只在一处写。
- **一个参考文件管一件事**：一个 reference 只负责一个角色、一个流程阶段或一个工具组。太碎（文件很短、做一步要来回跳着读）或太长（一份里混了多个角色）都要合并或拆分，判断方法见 [references/authoring.md](references/authoring.md)。
- **规则只写一处**：需要别的技能的规则时，写「技能名 + 参考文件路径」并链接过去，不要复制内容。
- **触发词要准**：description 是模型决定是否加载技能时看的文字，写用户真实会说的话（中文和 English 都写），并写清什么时候不用；summary 是技能卡片上的一句话，只写在 frontmatter 里。
- **图标先看技能自己的**：技能目录里的 `icon.svg` 优先于所属包的图标和自动匹配的通用图标。发布时 `package.json` 的 `files` 必须包含 `skills/**`，否则装完后技能或图标会缺。
- **技能放哪里要选对**：
  - 随 npm 包发给用户 → 放所属包的 `skills/<name>/`，在包代码里注册技能提供者（provider），`files` 写 `skills/**`；
  - 某个项目自己用 → `<工作区根>/.dsh/skills/`（技能中心显示「项目」）或 `<工作区根>/.agents/skills/`（显示「仓库」，适合随仓库提交）；`<工作区根>` 来自工作区注册表，不是你终端当前所在的目录；
  - 本机个人用 → **个人版**默认放 `~/.agents/skills/`（Codex 等也遵循 Agent Skills 标准的工具会读这个共享目录，能直接复用）；**团队版（万相）**默认放部署方通过 `customSkillDirs` 配的持久卷目录（每个用户一份，界面里 custom 分组显示「个人」），不是 `~/.agents/skills/`；`~/.dsh/skills/` 只放 DSH 专属的技能；各目录不要放同名技能；
  - 同名技能按优先级取一个（rank 数字小的优先）：`<工作区根>/.dsh/skills`（100）> `<工作区根>/.agents/skills`（200）> 自定义目录（300）> `~/.dsh/skills`（400）> `~/.agents/skills`（500）> 随包内置（600）。技能中心的「个人」页签显示除随包内置以外的所有技能；
  - 个人不要为了改扫描目录去手工改 profile 的 `customSkillDirs`：profile 里的 `cordis.patch.yml` 会被 `dsh-plus` 整文件覆盖。团队版的 `customSkillDirs` 由部署方按用户写入持久卷目录；普通情况要让别处的技能可见，优先用软链接。
- **先验证再发布**：frontmatter 合法、链接能打开、包内技能测试通过、构建产物完整，才升版本号、发布、把版本固定到新版。改了包代码必须升版本号。

## 相关技能

- `dsh-doc`：普通文档、README、文档站怎么写（技能正文的句子风格也参考它）；本技能只讲技能文件本身的形态。
- `agent-experience`：工具说明和上下文怎么写得省、怎么按需加载（技能也是按需加载的上下文）。
- `dsh-plugin-ownership-and-distribution`：技能该放进哪个包、跟哪个版本发行。
- `dsh-skill-discovery-links`：技能中心会扫哪些目录，找不到技能时怎么排查。