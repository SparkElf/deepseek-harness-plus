# 模板和常见错误

可以直接复制的骨架，加上已经实际出过的错误做法。规范要求见 [structure.md](structure.md) / [authoring.md](authoring.md) / [collaboration.md](collaboration.md)，这里只说「照什么抄」和「别写成什么样」。

## 模板 1：SKILL.md 骨架

```markdown
---
name: <skill-name>
summary: <一句话卡片简介：这张卡是什么>
description: <给模型看的触发说明：什么任务触发（用户真实说法，中文和 English 都写）+ 什么时候不用（那是 X 技能）>
---

# <技能标题>

<一句话定位：把什么做成什么；本技能说明哪套规范。>

## 什么时候用

- <触发场景 1>
- <触发场景 2>

## 按任务选参考

| 你的任务 | 读哪份参考 | 会得到什么 |
|---|---|---|
| <角色/阶段 A> | [references/a.md](references/a.md) | <产出> |
| <角色/阶段 B> | [references/b.md](references/b.md) | <产出> |

加载参考用 `skill` 工具的 `ref` 参数；没有 `ref` 参数时直接读对应文件。

## 必须遵守的规则

- <做错就会出问题的条款，一到三行，能执行、能判断>

## 相关技能

- `<技能名>`：<对方负责什么，本技能不复制它的规则>
```

需要按参考解锁工具组的技能在 frontmatter 里追加：

```yaml
sections:
  - ref: references/write-ops.md
    tools: [<工具组名>]
```

## 模板 2：随包发行的 src/skills.ts

```typescript
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { BUNDLED_SKILL_RANK, type SkillProvider } from '@deepseek-ai/dsh-skill'

const SKILL_DIR = '<skill-name>'

/** 技能文件的绝对路径；运行时 import.meta.url 是 lib/index.js。 */
function skillFile(): string {
  return fileURLToPath(new URL(`../skills/${SKILL_DIR}/SKILL.md`, import.meta.url))
}

/** catalog 里的元数据照抄 frontmatter；测试会断言两处一致。 */
const DESCRIPTION = '<与 frontmatter description 逐字一致>'
const SUMMARY = '<与 frontmatter summary 逐字一致>'

/** 拆出 frontmatter 和正文；get() 只返回正文（注册表要求去掉元数据后的说明正文）。 */
function splitFrontmatter(raw: string): { front: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (match === null) return { front: '', body: raw }
  return { front: match[1] ?? '', body: raw.slice(match[0].length) }
}

export function createSkillProviders(): SkillProvider[] {
  const entry = {
    name: SKILL_DIR,
    path: skillFile(),
    description: DESCRIPTION,
    summary: SUMMARY,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: SKILL_DIR,
    source: 'bundled',
    resourceBase: { kind: 'directory', path: fileURLToPath(new URL(`../skills/${SKILL_DIR}/`, import.meta.url)) },
    rank: BUNDLED_SKILL_RANK,
    locator: skillFile(),
  } as const
  return [{
    name: SKILL_DIR,
    list: () => Promise.resolve([entry]),
    async get() {
      const raw = await readFile(skillFile(), 'utf8')
      return { ...entry, content: splitFrontmatter(raw).body.trim() }
    },
  }]
}
```

catalog 里的元数据也可以像 officecli 那样在运行时直接读 frontmatter（`descriptionOf`），这样就不用手写一份重复值；如果写成常量，就必须配一条「frontmatter == catalog」的一致性测试。

在 `apply(ctx)` 里注册（`inject` 要包含 `'skills'`）：

```typescript
for (const provider of createSkillProviders()) ctx.skills.registerProvider(() => provider)
```

## 模板 3：files 白名单与 i18n

```jsonc
// package.json —— skills/** 覆盖 SKILL.md、references、icon.svg、i18n
{ "files": ["lib/index.js", "lib/client.js", "lib/types/**/*.d.ts", "skills/**"] }
```

```json
// skills/<name>/i18n/zh.json —— 只有 title/description，summary 只写在 frontmatter 里
{ "title": "<中文短标题>", "description": "<卡片中文描述>" }
```

## 反例 1：拆得太碎（参考碎片化，来回翻）

- **现象**：一个技能 7 份参考，每份 20–30 行；完成一次操作要连读 4 份，每份只给一半答案，参考之间互相链接成网。
- **原因**：按「小节」而不是按「角色 / 阶段 / 工具组」切分，切得太细。
- **改法**：按职责合并成 3–4 份能独立讲完一件事的参考；入口直接链接到每份参考。判断标准见 [authoring.md](authoring.md) 的粒度一节。

## 反例 2：堆得太长（一份大文件混了多个角色）

- **现象**：单份参考 800 行，守护写入规则、抽取准则和 SOP 评估挤在一起；每个角色都被迫加载全文，各自只用 20%。
- **原因**：没有按角色分工；习惯了「一个技能一份文档」。
- **改法**：按角色拆（memory 技能的四角色四份就是好例子）；共用的判断标准提到入口规则或共享目录里，其余内容下沉到对应参考。

## 反例 3：规则写了两份（副本变旧）

- **现象**：技能 B 把技能 A 的规则整段抄进自己的参考；A 更新后 B 还是旧规则，模型读到两份矛盾的说明。
- **原因**：违反「一件事只在一处写」。
- **改法**：B 只留一句说明（技能名 + 参考路径）并链接过去，删掉副本。工具组也一样：sections 绑定由拥有该工具组的技能声明，借用方读对方的参考来解锁，不要抄 tools 声明。见 [collaboration.md](collaboration.md)。

## 反例 4：描述关键词导致图标匹配错（2026-12-10 实例）

- **现象**：git 工作流技能（如 dataops-push）在技能中心显示成 code 或文档图标，丢了渐变的 git logo。
- **原因**：名字里没有 git 关键词（`git/github/branch`），于是去匹配描述；路由描述先提到「代码/文档」，共用关键词表命中第一个就停，图标类别被抢走。
- **改法**：三层——① 技能中心 `SKILL_KIND_OVERRIDES` 的按名字覆盖规则（dataops-push/release-pr/stacked-pr/pre-push/pull-request→git）先于共用关键词表；② 技能级 icon.svg 直接盖住自动匹配结果；③ 写 description 时避开关键词或接受回落结果。新技能命名、写描述前对照 [structure.md](structure.md) 的图标关键词表。

## 反例 5：包级图标盖住技能图标 + 发布漏图标（2026-12-10 实例）

- **现象 A**：一个包发多个技能，全部显示同一枚包级图标，用户分不清哪个是哪个。
- **原因 A**：旧约定只有包级图标，技能没有自己的标记。
- **改法 A**：每个技能目录放自己的 `icon.svg`，host 的 `readSkillIcon` 按「技能自己的图标 > 包级图标 > 自动图标」读取；包级图标只在技能没有自己的图标时使用。
- **现象 B**：本地技能中心图标正常，发布后用户那里全部退回自动图标。
- **原因 B**：包 `package.json` 的 `files` 没包含 `skills/*/icon.svg`，npm 包里没有图标（本地读的是源码目录，所以看不出来）。
- **改法 B**：`files` 加上 `skills/**`（或显式写 icon 路径）；包内技能测试断言 tarball / 打包列表覆盖图标；发布走 publish-package.mjs 的 tarball 校验。

## 反例 6：触发词太宽 / 简介多处不一致

- **现象 A**：description 写「任何任务都可用」，技能在无关会话里也被频繁加载，浪费上下文还抢走别的技能。
- **改法 A**：触发词写具体任务和用户真实说法，补上什么时候不用；兄弟技能互相写清边界（design-md-spec ↔ extract-design-md 是现成例子）。
- **现象 B**：技能中心卡片简介和 frontmatter 不一致（英文 summary 漏翻，或者改了一处忘了另一处）。
- **原因 B**：summary 出现了第二个来源（i18n 或注册目录各自写了一份简介）。
- **改法 B**：summary 只在 frontmatter 里写；注册技能时的 catalog（目录信息）和 i18n 只复述，不另写简介；测试断言 frontmatter == catalog。

## 反例 7：invocation 旧键 / sections 写错悄悄失效

- **现象 A**：frontmatter 写 `disableModelInvocation: true`，技能照样被模型加载。
- **原因 A**：旧的驼峰键会被解析器拒绝，整个技能被忽略或键不生效；正确写法是 `disable-model-invocation`。
- **现象 B**：sections 写了绝对路径或 `..` 段，工具组限制消失，一加载技能就全部解锁。
- **原因 B**：sections 写错时只打 warn，然后整段丢弃，退回「整个技能一起解锁」——不会给你报错。
- **改法**：键名用 kebab-case；ref 用技能内相对路径；写完实际测一遍「加载技能不全部解锁、读到 ref 才解锁」。见 [structure.md](structure.md)。

## 反例 8：发布旧构建（2026-12-10 实例）

- **现象**：alpha.149 发布后，部署那边技能只显示包级图标，不显示技能自己的 icon.svg；npm tarball 的 lib/index.js 里搜 `readSkillIcon` 结果为 0，而 master 的源码里已经有它。
- **原因**：两层——① 还没合入别人对 host 的改动就发布（以为版本号顺序对就行，产物内容其实是旧的）；② rebase 后只重跑了 tsdown，没有重跑 tsc -b，没有 prepack 的包在 tsdown 时读的是旧的 `lib/types/index.js` → 旧源码被打进 bundle。
- **改法**：发布流程固定为 rebase → `tsc -b` 刷新 lib/types → tsdown → `node --check` → 在产物里搜关键符号 → 核对 tarball 文件清单 → publish；prepublishOnly 新鲜度门禁把关键符号检查固定下来。协调升版本号顺序只能避免版本冲突，不能保证产物是新的。