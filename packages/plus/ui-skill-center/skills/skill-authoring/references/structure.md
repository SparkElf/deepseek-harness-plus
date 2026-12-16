# 技能目录、字段和位置规范

一个技能是一个目录（或一个单独的 `.md` 文件），目录名就是技能名。这份参考说明目录怎么摆、frontmatter 每个字段写什么、sections 怎么绑定工具组、图标怎么画、技能可以放在哪些目录。内容怎么写见 [authoring.md](authoring.md)，从零做技能的步骤见 [workflow.md](workflow.md)。

## 目录布局

```text
<skill-name>/
├── SKILL.md          # 必需：frontmatter + 简洁的入口正文
├── references/       # 按需加载的详细说明，一个文件负责一个角色 / 阶段 / 工具组
├── assets/           # 静态资源（图片、样例数据、可直接复制的成品文件）
├── scripts/          # 技能自带的脚本（校验器、生成器）
├── icon.svg          # 技能自己的图标，与 SKILL.md 同目录（优先于包级图标）
├── i18n/zh.json      # 可选：技能卡片的中文标题和描述（title + description）
└── agents/openai.yaml # 仅仓库 .agents/skills：跨产品的 invocation 元数据
```

- 目录名必须匹配 `^[a-z0-9]+(?:-[a-z0-9]+)*$`（小写字母、数字、单个连字符），并且与 frontmatter 的 `name` 完全一致。名字不合规的目录会被扫描器直接跳过。
- `references/`、`assets/`、`scripts/` 按需创建，不要留空目录；没有内容就不建。
- 相对路径一律相对技能目录解析（注册技能时的 `resourceBase` 指向技能目录）。链接写 `references/xxx.md`，不要写绝对路径。

## frontmatter 里写什么

解析逻辑在 `packages/skill/skill-filesystem` 的 `parseSkillFile` / `parseInvocationPolicy` / `optionalMetadata`，字段以代码为准；下表是写技能时的速查。

| 字段 | 必需 | 作用 |
|---|---|---|
| `name` | ✓ | kebab-case 技能名，必须和目录名一样 |
| `description` | ✓ | **给模型看的触发说明**：模型靠它判断要不要加载这个技能。写触发词和什么时候不用，写法见 [authoring.md](authoring.md) |
| `summary` | — | 技能卡片上的一句话简介（卡片第二行）。**只写在 frontmatter 里**，i18n 和注册目录都只复述它 |
| `whenToUse` | — | 补充 description 的触发说明 |
| `disable-model-invocation` | — | 布尔值。`true` 表示模型目录里不出现（只能由用户主动调用）；默认 `false` |
| `user-invocable` | — | 布尔值。`false` 表示用户命令列表里不出现；默认 `true` |
| `sections` | — | 读某份参考才解锁哪些工具组，见下一节 |
| `category` | — | 技能中心的分类（扫描器读取；也影响没有图标时自动匹配的分类） |
| `metadata` | — | 作者写的元数据；需要平台权限的工具可以声明 `metadata.permissions`（如 `skill:manage`） |

必须注意：

- frontmatter 是用 `---` 包起来的一段 YAML。缺 `name` 或 `description`、YAML 写错、名字不合规 → 整个技能会被忽略（日志里会有一条 warn）。
- **旧的驼峰写法不再支持**：`disableModelInvocation`、`modelInvocable`、`userInvocable` 都会被拒绝，必须写 kebab-case 的 `disable-model-invocation` / `user-invocable`。
- 没有 `role:` 这种字段；能不能被模型或用户看到，只看上面的两个 invocation 字段。

## sections：读到某份参考才解锁工具组

```yaml
sections:
  - ref: references/guardian.md
    tools: [mem-write]
  - ref: references/reorg.md
    tools: [mem-write]
```

- 含义：**只有读到这份参考，才解锁它绑定的工具组**。用 `skill({ name, ref })` 加载参考时会记一条 `skill/reference-read` 会话事件，disclosure coordinator 按「技能 × 参考」解锁工具组；只加载技能（`skill/invocation`）**不会**解锁 sections 里写的工具组。
- `ref` 必须是技能目录内的相对路径：不能是绝对路径，不能有空段、`.`、`..` 或 NUL。
- `tools` 是工具组名的数组；组名必须真实存在（由拥有这个工具组的插件声明）。
- **sections 写错时不会报错，而是打一条 warn 后整段丢弃**：这时这个技能退回「加载技能就解锁全部工具组」。所以写完 sections 一定要实际验证解锁行为。
- 什么时候需要写：技能里有一些工具组不该一加载技能就全部解锁（写操作、平台管理）。只用通用 read / write / bash 的技能**不要写 sections**，没有这种需求就别加机制。

## icon.svg：技能自己的图标

（约定自 2026-12-10 起）

- 位置：与 SKILL.md 同目录的 `icon.svg`。随包发行的技能是 `<包>/skills/<name>/icon.svg`；用户或项目技能放在 SKILL.md 旁边。
- 优先级：**技能自己的 icon.svg > 所属包声明的图标（host 通过 `readPluginMeta` 读取）> 自动匹配的通用图标**。host 的 `readSkillIcon(skillFile)` 读取 `dirname(skillFile)/icon.svg`，以 `data:image/svg+xml;base64` 的形式发给面板；文件不存在、不是普通文件或超过 **256 KiB** 时，回落到包级图标或自动图标，不报错。
- 画法规范（与包图标一致）：`viewBox="0 0 36 36"`、`width/height=36`（文档类可以复用 28×28 的共享文件图形）；列表里显示 40px，详情里显示 56px；**透明底、不要外加方形底板**；SVG 自包含；渐变和遮罩的 ID 全文唯一；文字要转成 path，不要用 `<text>`；不要出现 `<script>`、`<style>`、`<image>`、`<foreignObject>`。
- 审美要求（用户 2026-12-10 定）：填充彩色、圆润、优先渐变，少用细线稿；颜色按含义换，不要都用蓝绿；像 logo 一样撑满画面，不要留内边距或边框。
- **打包时必须带上图标**：包 `package.json` 的 `files` 要包含 `skills/**`（或显式写 `skills/<name>/icon.svg`），否则 npm 包里没有图标，用户那边会全部退回自动图标。

### 没有 icon.svg 时，图标怎么自动匹配

没有 icon.svg 时，技能中心按一张关键词表（`semanticFileKind`，和 ui-primitives 共用）决定用哪个通用图标：

1. 先按**名字**匹配（小写子串，命中第一个就停）：例如 `excel/xlsx/表格`→excel、`git/github/branch`→git、`记忆/memory/guardian`→memory、`代码/code/编程`→code、`插件/plugin`→plugin、`部署/运维/deploy/docker`→docker。
2. 名字没命中，再看**描述**——这里很容易匹配错：描述里最先出现的那个关键词会决定图标。
3. 还不中，按 `category` 回落，最后默认用 markdown 文档图标。

技能中心还有自己的一张按名字覆盖的表（`SkillFileIcon.tsx` 里的 `SKILL_KIND_OVERRIDES`：`dataops-push/release-pr/stacked-pr/pre-push/pull-request`→git），先于共用关键词表生效，用来修「git 工作流技能被描述里的 code/doc 关键词抢走图标」的问题。反例和改法见 [templates.md](templates.md)。

## i18n/zh.json：卡片上的中文

- 位置：`<skill>/i18n/zh.json`，跟技能目录一起发布。
- 字段：`title`（卡片上显示的中文短标题，代替 kebab-case 的名字）和 `description`（卡片上的中文描述）。两个都必须是字符串，缺一个或类型不对，整份翻译就不用（回落到注册表里的原值）。可以带 `_meta.sourceHash` 记录来源哈希。
- **翻译文件只放 title/description，不要放 summary**：简介的唯一来源是 frontmatter 里的 `summary`。
- 这个翻译只影响面板显示：**模型仍然读注册表里的 description**，中文翻译不会改变模型是否加载技能。
- SKILL.md 本来就是中文写的 plus 内置技能（如 memory、word）不需要另配 `.zh.md`：技能文件不在文档双语检查的范围内，见 [workflow.md](workflow.md) 的验证一节。

## 技能放在哪里、怎么被发现

技能中心的 `localSkillRoots()` 只扫描下面这些目录（按界面顺序）：

| 来源（level） | 路径 | 界面分组显示 | 扫描优先级（rank） | 说明 |
|---|---|---|---|---|
| `bundled` | 随安装包内置（插件 provider 注册，或 `DSH_BUNDLED_SKILL_DIR`） | 系统内置 | 600 | 装包即可用 |
| `project-dsh` | `<工作区根>/.dsh/skills` | 项目 | 100 | 只属于这个工作区 |
| `project-agents` | `<工作区根>/.agents/skills` | 仓库 | 200 | 属于这个工作区，适合随仓库提交 |
| `custom` | `customSkillDirs` 配置的持久卷目录 | 个人 | 300 | 本插件配置；团队版由部署方为每个用户写入 |
| `user-dsh` | `~/.dsh/skills`（`$DSH_HOME/skills`） | 个人 | 400 | DSH 自己的目录，只给 DSH 用 |
| `user-agents` | `~/.agents/skills`（`$DSH_AGENTS_HOME/skills`） | 个人 | 500 | 共享约定目录，Codex 等遵循 Agent Skills 标准的工具也读它（OpenAI Codex 文档：USER 级别 `$HOME/.agents/skills`） |
| `runtime` | 运行时注册 | 运行时注册 | — | 由运行中的插件注册 |

- 技能中心界面和模型看到的技能目录都扫这些根。
- **同名技能同时出现时，rank 数字小的优先**：`project-dsh`（100）< `project-agents`（200）< `custom`（300）< `user-dsh`（400）< `user-agents`（500）< `bundled`（600）。
- **技能中心的「个人」页签包含所有不是随包内置的分组**（项目、仓库、自定义、个人目录、运行时注册），不是只有「个人」这一组。
- **默认把个人技能放在哪里，分两种部署**：
  - **个人版**：默认 `~/.agents/skills/`——Codex 等其它遵循 Agent Skills 标准的工具也读这个目录（OpenAI Codex 文档：USER 级别 `$HOME/.agents/skills`），同一份技能可以直接复用；
  - **团队版（万相）**：默认 `customSkillDirs` 配的持久卷目录——部署方为每个用户写 `customSkillDirs`，界面里 `custom` 分组显示为「个人」，不是 `~/.agents/skills/`；
  - 两种部署下，`~/.dsh/skills/`（`$DSH_HOME/skills`）都只放 DSH 专属的技能；不要和默认个人目录放同名技能，否则按 rank 只会显示一个。
- **`<工作区根>` 来自工作区注册表，不是你终端当前所在的目录**：在仓库子目录里的 `.agents/skills` 不会被自动扫到；仓库自带技能可以用同步脚本软链到工作区根（见 `dsh-skill-discovery-links` 技能）。
- **随包发行的技能**：技能目录放在所属包的 `skills/<name>/`，在包里按下一节注册 provider，`package.json` 的 `files` 带上 `skills/**`。用户装上这个包就能用，不依赖仓库里的路径。
- **不要用 `customSkillDirs` 手工改个人 profile**：个人要在 profile 的 `cordis.patch.yml` 里写 `customSkillDirs`，而 `dsh-plus` 会整文件覆盖这个文件。团队版的 `customSkillDirs` 由部署方按用户写入持久卷目录；普通情况要让别处的技能被看到，优先用软链接。

## 随包发行：包内技能怎么注册

包里的技能目录不会因为文件存在就自动出现；技能注册表只认注册过的 provider。标准做法（可以看 officecli 的 `src/skills.ts` 和 frontend-dev-skills 的 `src/index.ts`）：

1. `src/skills.ts` 导出 `createSkillProviders()`：每个技能一个 provider，`list()` 返回注册目录里的 candidate（候选信息），`get()` 返回技能正文。
2. candidate 的字段：`name`、`path`（SKILL.md 的绝对路径，技能中心详情页靠它打开文件）、`description` / `summary`（**照抄 frontmatter**，测试会断言两处一致）、`invocation`、`provider`、`source: 'bundled'`、`resourceBase: { kind: 'directory', path: 技能目录 }`、`rank: BUNDLED_SKILL_RANK`、`locator`。
3. 路径这样解析：`fileURLToPath(new URL('../skills/<name>/SKILL.md', import.meta.url))`。运行时 `import.meta.url` 指向 `lib/index.js`，所以 `../skills/` 就是包根下的技能目录。
4. 在插件 `apply(ctx)` 里调用 `ctx.skills.registerProvider(() => provider)`（`inject` 要包含 `'skills'`）。
5. 一个技能一个 provider：单个技能文件有问题时，只会少掉那一条目录项，不会影响整个包。

模板见 [templates.md](templates.md)，接线和验证步骤见 [workflow.md](workflow.md)。