# 模板与反例

可复制骨架 + 已发生过的失败形态。规范判据在 [structure.md](structure.md) / [authoring.md](authoring.md) / [collaboration.md](collaboration.md)，这里只给「抄什么」和「别长成什么样」。

## 模板 1：SKILL.md 骨架

```markdown
---
name: <skill-name>
summary: <一句话卡片简介：这张卡是什么>
description: <模型路由文本：什么任务触发（用户真实说法，中英触发词都写）+ 不触发边界（那是 X 技能）>
---

# <技能标题>

<一句话定位：把什么做成什么；本技能是哪条规范的权威入口。>

## 什么时候用

- <触发场景 1>
- <触发场景 2>

## 按任务选参考

| 你的任务 | 读哪份参考 | 产出 |
|---|---|---|
| <角色/阶段 A> | [references/a.md](references/a.md) | <产出> |
| <角色/阶段 B> | [references/b.md](references/b.md) | <产出> |

加载参考用 `skill` 工具的 `ref` 参数；无 ref 参数时直接 read 对应文件。

## 硬规则摘要

- <违反即事故的条款，一行到三行，可执行可判定>

## 相关技能

- `<技能名>`：<对方负责什么，本技能不复制其规则>
```

门控技能追加 frontmatter：

```yaml
sections:
  - ref: references/write-ops.md
    tools: [<工具组名>]
```

## 模板 2：载体 src/skills.ts（随包发行）

```typescript
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { BUNDLED_SKILL_RANK, type SkillProvider } from '@deepseek-ai/dsh-skill'

const SKILL_DIR = '<skill-name>'

/** 技能文件绝对路径；运行时 import.meta.url 是 lib/index.js。 */
function skillFile(): string {
  return fileURLToPath(new URL(`../skills/${SKILL_DIR}/SKILL.md`, import.meta.url))
}

/** catalog 元数据复述 frontmatter；测试断言两处一致。 */
const DESCRIPTION = '<与 frontmatter description 逐字一致>'
const SUMMARY = '<与 frontmatter summary 逐字一致>'

/** 拆出 frontmatter 与正文；get() 只服务正文（注册表契约：metadata 移除后的指令体）。 */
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

catalog 元数据也可以像 officecli 载体那样运行时读 frontmatter（`descriptionOf`），彻底消除复述副本；硬编码常量则必须配「frontmatter == catalog」一致性测试。

`apply(ctx)` 里注册（`inject` 含 `'skills'`）：

```typescript
for (const provider of createSkillProviders()) ctx.skills.registerProvider(() => provider)
```

## 模板 3：files 白名单与 i18n

```jsonc
// package.json —— skills/** 覆盖 SKILL.md、references、icon.svg、i18n
{ "files": ["lib/index.js", "lib/client.js", "lib/types/**/*.d.ts", "skills/**"] }
```

```json
// skills/<name>/i18n/zh.json —— 只带 title/description，summary 单一来源在 frontmatter
{ "title": "<中文短标题>", "description": "<卡片中文描述>" }
```

## 反例 1：过细（参考碎片化，ping-pong）

- **症状**：一个技能 7 份参考，每份 20–30 行；完成一次操作要连读 4 份，每份只给一半答案，参考互相链接成网。
- **根因**：按「小节」而不是按「角色/阶段/工具组」切分，轴太碎。
- **修法**：按正交轴合并到 3–4 份完整闭环参考；入口一跳直达。判据见 [authoring.md](authoring.md) 粒度节。

## 反例 2：过粗（一份大文件混多角色）

- **症状**：单份参考 800 行，守护写入规则、抽取准则、SOP 评估挤在一起；每个角色都被迫加载全文，各自只用 20%。
- **根因**：没有按角色切轴；「一个技能一份文档」的惯性。
- **修法**：按角色拆（memory 技能的四角色四份是正例）；共享判据提为入口硬规则或共享层，其余下沉。

## 反例 3：重复权威（副本漂移）

- **症状**：技能 B 把技能 A 的规则整段抄进自己的参考；A 更新后 B 还是旧规则，模型读到两份矛盾指令。
- **根因**：违反「一个事实只有一个家」。
- **修法**：B 只留薄参考（一句话 + 技能名 + ref 路径），删副本。工具组同理：sections 绑定归 owning 技能，借用方走对方 ref 解锁，不抄 tools 声明。见 [collaboration.md](collaboration.md)。

## 反例 4：描述针误命中图标 kind（2026-12-10 实例）

- **症状**：git 工作流技能（如 dataops-push）在技能中心戴了 code/文档标记，丢了渐变 git logo。
- **根因**：名字里没有 git 针（`git/github/branch`），回落描述针；路由描述先提到「代码/文档」，共享针表首中即停，kind 被抢走。
- **修法**：三层——① 技能中心 `SKILL_KIND_OVERRIDES` 名字针（dataops-push/release-pr/stacked-pr/pre-push/pull-request→git）先于共享针表；② 技能级 icon.svg 直接压住语义回落；③ 写 description 时避开针词或接受回落 kind。新技能命名/写描述前对照 [structure.md](structure.md) 针表。

## 反例 5：包级 icon 覆盖技能级 + 发布漏图标（2026-12-10 实例）

- **症状 A**：一个包发多个技能，全部戴同一枚包级 artwork，用户分不清哪个是哪个。
- **根因 A**：旧约定只有包级 icon；技能没有自己的标记。
- **修法 A**：per-skill 约定——每个技能目录放自己的 `icon.svg`，host `readSkillIcon` 技能级 > 包级 > 语义标记；包级 artwork 只作无技能级图标时的回落。
- **症状 B**：本地技能中心图标正常，发布后用户端全部回落语义标记。
- **根因 B**：包 `files` 白名单没含 `skills/*/icon.svg`，npm tarball 漏装图标（本地读源码目录所以看不出来）。
- **修法 B**：files 加 `skills/**`（或显式 icon 路径）；载体测试断言 tarball/白名单覆盖图标；发布走 publish-package.mjs 的 tarball 校验。

## 反例 6：触发词过宽 / 摘要多处不一致

- **症状 A**：description 写「任何任务都可用」，技能被无关会话频繁加载，浪费上下文还抢路由。
- **修法 A**：触发词写具体任务与用户真实说法，补不触发边界；兄弟技能互相指认（design-md-spec ↔ extract-design-md 先例）。
- **症状 B**：技能中心卡片简介与 frontmatter 不一致（英文 summary 漏翻/改了一处忘另一处）。
- **根因 B**：summary 出现第二权威（i18n 或载体目录各自写了一份简介）。
- **修法 B**：summary 单一来源 = frontmatter；载体 catalog 与 i18n 只复述/不带 summary；测试断言 frontmatter == catalog。

## 反例 7：invocation 旧键 / 非法 sections 静默失效

- **症状 A**：frontmatter 写 `disableModelInvocation: true`，技能照样被模型加载。
- **根因 A**：camelCase 旧键被解析器拒绝，整个技能被忽略或键不生效；正确键是 `disable-model-invocation`。
- **症状 B**：sections 写了绝对路径/`..` 段，工具组门控消失，加载技能就全量解锁。
- **根因 B**：非法 sections 被 warn 后整体丢弃，退回整技能语义——不报错给你。
- **修法**：键名 kebab-case；ref 技能相对；声明后实测「加载不解锁、读 ref 才解锁」。见 [structure.md](structure.md)。

## 反例 8：陈旧构建发布（2026-12-10 实例）

- **症状**：alpha.149 发布后部署侧技能只戴包级图标不戴技能 icon.svg；npm tarball lib/index.js grep readSkillIcon=0，而 master src 含它。
- **根因**：双层——① rebase 合入他人 host 改动之前就 publish（以为 npm 版本号顺序满足即可，产物内容仍是旧的）；② rebase 后只重跑 tsdown 没重跑 tsc -b，无 prepack 包的 tsdown host entry 读陈旧 lib/types/index.js → 旧源码打进 bundle。
- **修法**：发布链固定 rebase→tsc -b 刷新 lib/types→tsdown→node --check→产物关键符号 grep→tarball 清单核对→publish；prepublishOnly freshness gate 固化符号断言。bump 顺序协调只解决版本冲突，不解决产物新鲜度。
