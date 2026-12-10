# 技能目录与元数据规范

一个技能 = 一个目录（或一个扁平 `.md` 文件），目录名即技能名。本参考是目录布局、frontmatter 字段、sections 机制、图标与发行白名单的规范权威；编写原则见 [authoring.md](authoring.md)，端到端流程见 [workflow.md](workflow.md)。

## 目录布局

```text
<skill-name>/
├── SKILL.md          # 必需：frontmatter + 简洁入口正文
├── references/       # 按需加载的深规则，一个文件一个角色/阶段/工具组
├── assets/           # 静态资源（图片、样例数据、可复制的成品文件）
├── scripts/          # 技能自带可执行脚本（校验器、生成器）
├── icon.svg          # 技能自己的图标，与 SKILL.md 同目录（技能级 > 包级）
├── i18n/zh.json      # 可选：卡片中文标题与描述（title + description）
└── agents/openai.yaml # 仅仓库 .agents/skills：跨产品 invocation 元数据
```

- 目录名必须匹配 `^[a-z0-9]+(?:-[a-z0-9]+)*$`（小写字母、数字、单连字符），且与 frontmatter `name` 完全一致；不合规的目录被扫描器直接跳过。
- `references/`、`assets/`、`scripts/` 按需创建，不造空目录；没有内容就不建。
- 相对资源一律相对技能目录解析（载体的 `resourceBase` 指向技能目录），链接写 `references/xxx.md`，不写绝对路径。

## frontmatter 字段

权威实现在 `packages/skill/skill-filesystem` 的 `parseSkillFile` / `parseInvocationPolicy` / `optionalMetadata`；字段以代码为准，下表是编写视角的摘要。

| 字段 | 必需 | 作用 |
|---|---|---|
| `name` | ✓ | kebab-case 技能名，== 目录名 |
| `description` | ✓ | **模型路由文本**：决定模型是否加载本技能。写触发词与不触发边界，见 [authoring.md](authoring.md) |
| `summary` | — | 卡片一句话简介（技能中心卡片第二行）。**单一来源在 frontmatter**，i18n 与载体目录都只复述它 |
| `whenToUse` | — | 额外路由指引（补充 description） |
| `disable-model-invocation` | — | 布尔。true = 模型目录不收录（仅用户可调用）；默认 false |
| `user-invocable` | — | 布尔。false = 用户命令目录不收录；默认 true |
| `sections` | — | 参考绑定的工具组数组，见下节 |
| `category` | — | 市场分类（技能中心扫描器读取；影响语义图标回落） |
| `metadata` | — | 作者元数据块；平台门控工具可声明 `metadata.permissions`（如 `skill:manage`） |

硬规则：

- frontmatter 用 `---` 包裹的 YAML 对象；缺 `name` 或 `description`、YAML 非法、名字不合规 → 整个技能被忽略（日志 warn）。
- **camelCase 旧键被拒绝**：`disableModelInvocation`、`modelInvocable`、`userInvocable` 都是非法键，必须写 kebab-case 的 `disable-model-invocation` / `user-invocable`。
- 没有 `role:` 这类字段；可见性只由 invocation 两键控制。

## sections：参考绑定的工具组

```yaml
sections:
  - ref: references/guardian.md
    tools: [mem-write]
  - ref: references/reorg.md
    tools: [mem-write]
```

- 语义：**读到该参考才解锁对应工具组**。`skill({ name, ref })` 加载参考时记录 `skill/reference-read` 会话事件，disclosure coordinator 按「技能 × 参考」对解锁工具组；仅加载技能（`skill/invocation`）**不**解锁 sections 里声明的组。
- `ref` 必须是技能相对路径：不允许绝对路径、空段、`.`、`..`、NUL。
- `tools` 是工具组名数组；组名必须真实存在（由 owning 插件声明）。
- **非法 sections 被 warn 后整体丢弃**，该技能的工具组退回「整技能解锁」语义——写错不会报错给你，只会静默失去门控，所以声明后必须验证解锁行为。
- 什么时候声明：技能门控了「不该一加载就全量解锁」的工具组（写操作、平台管理）。只用通用 read/write/bash 的技能**不声明 sections**——没有门控需求就不造机制。

## icon.svg：技能级图标（2026-12-10 约定）

- 位置：与 SKILL.md 同目录的 `icon.svg`。插件技能 = `<pkg>/skills/<name>/icon.svg`；用户/项目技能 = SKILL.md 旁。
- 优先级：**技能级 icon.svg > 包级 artwork（所属包声明的图标，host 经 `readPluginMeta` 解析）> 语义标记**。host `readSkillIcon(skillFile)` 读 `dirname(skillFile)/icon.svg`，编码为 `data:image/svg+xml;base64` 服务给面板；缺失、非普通文件、超过 **256 KiB** 上限 → 回落包级/语义标记，不报错。
- 画稿规范（与包 icon 家族一致）：`viewBox="0 0 36 36"`、`width/height=36`（文档类可复用 28×28 共享文件几何）；渲染 row 40px / detail 56px；**透明底、无 tile 包裹**；自包含 SVG；渐变/mask 的 ID 全文唯一；文字用 path 不用 `<text>`；禁 `<script>`、`<style>`、`<image>`、`<foreignObject>`。
- 审美裁定（用户 2026-12-10）：填充彩色、圆润、渐变优先，克制线稿；色彩按语义换，不只蓝绿；像 logo 一样占满框，不留 padding/border。
- **发布白名单必须含图标**：包 `package.json` 的 `files` 要覆盖 `skills/**`（或显式 `skills/<name>/icon.svg`），否则 npm 包漏装图标，用户端全部回落语义标记。

### 语义标记回落与针表

没有 icon.svg 时，技能中心按针表解析语义图标 kind（`semanticFileKind`，ui-primitives 共享）：

1. **名字针**先匹配（小写子串，首中即停）：如 `excel/xlsx/表格`→excel、`git/github/branch`→git、`记忆/memory/guardian`→memory、`代码/code/编程`→code、`插件/plugin`→plugin、`部署/运维/deploy/docker`→docker。
2. 名字不中再匹**描述针**——**这是误命中高发区**：描述里先出现的针词决定 kind。
3. 再不中按 `category` 回落，最后默认 markdown 文档标记。

技能中心另有自己的名字 override 针表（`SkillFileIcon.tsx` 的 `SKILL_KIND_OVERRIDES`：`dataops-push/release-pr/stacked-pr/pre-push/pull-request`→git），先于共享针表，修「git 工作流技能被描述里的 code/doc 针抢走」的问题。反例与修法见 [templates.md](templates.md)。

## i18n/zh.json：卡片中文

- 位置：`<skill>/i18n/zh.json`，随技能目录一起发行。
- 字段：`title`（中文短标题，替代 kebab 名展示）+ `description`（卡片中文描述）；两者都必须是字符串，缺一即整份翻译视为不可用（回落注册表原值）。可带 `_meta.sourceHash` 记录来源哈希。
- **翻译只带 title/description，不带 summary**：简介单一来源是 frontmatter `summary`。
- 渲染层替换：卡片显示中文，**模型路由仍读注册表 description**——翻译不改变模型触发决策。
- SKILL.md 本身是中文权威（zh-only）的 plus 内置技能（如 memory、word）不需要 `.zh.md` 配对：技能语料不在文档双语配对门禁范围内，见 [workflow.md](workflow.md) 验证节。

## 落点与发现（6 类扫描根）

技能中心 `localSkillRoots()` 只扫 6 类根：

| 分组 | 路径 | 作用域 |
|---|---|---|
| `bundled` | 随发行版打包（载体 provider 注册，或 `DSH_BUNDLED_SKILL_DIR`） | 全局内置 |
| `project-dsh` | `<工作区根>/.dsh/skills` | 仅该工作区 |
| `project-agents` | `<工作区根>/.agents/skills` | 该工作区，随项目提交 |
| `custom` | `customSkillDirs` 配置 | 本插件配置 |
| `user-dsh` | `$DSH_HOME/skills` | 本机所有项目 |
| `user-agents` | `$DSH_AGENTS_HOME/skills`（默认 `~/.agents/skills`） | 本机所有项目 |

- **工作区根取自工作区注册表，不是 shell cwd**：仓库子目录里的 `.agents/skills` 不会被自动扫到；仓库自带技能靠同步脚本软链到工作区根（见 `dsh-skill-discovery-links` 技能）。
- **随包发行（bundled）的落点**：技能目录放 owning 包的 `skills/<name>/`，包内加载体注册（见下节），`files` 白名单带上 `skills/**`。万相用户/其他 DSH 用户装包即得，不依赖内部仓路径。
- 不要用 `customSkillDirs` 改 profile 来让技能可见：`cordis.patch.yml` 会被能力引导整文件覆盖。

## 载体注册（bundled 技能随包发行）

包内技能不会仅因目录存在就被注册；宿主注册表只认 provider。标准载体模式（exemplar：officecli `src/skills.ts`、frontend-dev-skills `src/index.ts`）：

1. `src/skills.ts` 导出 `createSkillProviders()`：每个技能一个 provider，`list()` 返回 catalog candidate，`get()` 返回技能正文。
2. candidate 字段：`name`、`path`（SKILL.md 绝对路径，技能中心详情面板靠它打开）、`description`/`summary`（**复述 frontmatter**，测试断言两处一致）、`invocation`、`provider`、`source: 'bundled'`、`resourceBase: { kind: 'directory', path: 技能目录 }`、`rank: BUNDLED_SKILL_RANK`、`locator`。
3. 路径解析：`fileURLToPath(new URL('../skills/<name>/SKILL.md', import.meta.url))`——运行时 `import.meta.url` 是 `lib/index.js`，`../skills/` 即包根技能目录。
4. 插件 `apply(ctx)` 里 `ctx.skills.registerProvider(() => provider)`（`inject` 含 `'skills'`）。
5. 一个技能一个 provider：坏文件只失败那一个 catalog 条目，不拖垮整包。

模板见 [templates.md](templates.md)；接线与验证步骤见 [workflow.md](workflow.md)。
