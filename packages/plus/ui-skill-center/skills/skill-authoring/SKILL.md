---
name: skill-authoring
summary: 标准 DSH 技能生成元技能：目录规范、编写原则、协作约定与生成发布流程
description: 生成、编写、评审或重构 DSH 技能（SKILL.md + references 目录）时使用。触发：用户要「做一个技能 / 写个技能 / 生成技能 / 新建技能 / 技能模板」，要把一段流程、SOP 或角色准则沉淀成技能，要拆分或合并技能的 references，要定技能的触发词、sections 工具绑定、icon.svg 图标，要排查技能不被发现、图标不对、描述误命中、发布后技能丢失，或问技能目录规范（frontmatter / references / assets / scripts / files 白名单）。Use for: authoring a new DSH skill, writing SKILL.md frontmatter and references, splitting skill content by orthogonal roles, binding tool groups via sections, choosing skill icons, reviewing or restructuring existing skills, and shipping bundled skills inside a package. 不触发：给部门或用户批量分配已有技能（那是平台管理侧的 skill-provisioning 类技能）；写普通文档、README 或文档站（用 dsh-doc）。
---

# 技能生成（Skill Authoring）

把一段可复用的任务知识做成标准 DSH 技能：一个简洁的 `SKILL.md` 入口 + 按正交原则拆分的 `references/` + 自己的 `icon.svg`，随包发行或放进技能根被技能中心发现。本技能是**技能编写规范的唯一权威入口**；具体规范按任务拆在五份参考里，按当前任务只读需要的那份，不要一次全读。

## 什么时候用

- 用户要新建 / 生成 / 编写一个技能，或把流程、SOP、角色准则沉淀成技能；
- 要评审、重构、拆分、合并现有技能的 SKILL.md 与 references；
- 要写或修技能的 frontmatter（触发词、summary、sections 工具绑定、invocation）；
- 要做技能图标 icon.svg，或排查技能图标 / 语义标记不对；
- 技能不被技能中心发现、发布后技能或图标丢失、描述误命中路由；
- 要把技能随 npm 包发行（bundled 载体接线、files 白名单、bump / publish / pin）。

## 按任务选参考

| 你的任务 | 读哪份参考 | 产出 |
|---|---|---|
| 端到端做一个新技能（需求→骨架→入口→参考→绑定→图标→验证→发布） | [references/workflow.md](references/workflow.md) | 完整技能目录 + 载体接线 + 验证证据 |
| 查目录布局、frontmatter 字段、sections 机制、icon 规范、白名单、落点 | [references/structure.md](references/structure.md) | 合规的目录与元数据 |
| 写内容：入口简洁、正交拆分、粒度适中、触发词工程 | [references/authoring.md](references/authoring.md) | 简洁入口 + 粒度合适的 references |
| 与其他技能协作：跨技能引用、单一权威、工具组归属、共享层 | [references/collaboration.md](references/collaboration.md) | 不造第二权威的引用关系 |
| 抄骨架模板，或对照反例排查（过细 / 过粗 / 重复权威 / 图标针误命中 / 包级覆盖技能级） | [references/templates.md](references/templates.md) | 可复制模板 + 反例修法 |

加载参考用 `skill` 工具的 `ref` 参数，如 `skill({ name: "skill-authoring", ref: "references/workflow.md" })`；运行版本的 skill 工具没有 ref 参数时直接 read 对应文件。本技能不绑定门控工具组：生成技能只用通用的 read / write / edit / bash，无需 sections 解锁。

## 硬规则摘要

- **入口简洁**：SKILL.md 只写触发、何时用、角色 / 阶段路由、硬规则摘要；具体功能进 references，一个事实只有一个家。
- **正交拆分、粒度适中**：一个 reference = 一个角色 / 一个流程阶段 / 一个工具组；过细（单文件太短、跨参考反复互跳）与过粗（单文件太长、混多角色）都要修，判据见 [references/authoring.md](references/authoring.md)，不是硬阈值。
- **单一权威**：跨技能引用 = 技能名 + ref 路径，薄参考指向 owner，不复制别的技能的规则，不造第二权威。
- **触发词准确**：description 是模型路由文本，写用户真实会说的词（中英都写），并写清不触发边界；summary 是卡片一句话简介，单一来源在 frontmatter。
- **图标技能级优先**：每个技能自己的 `icon.svg` 与 SKILL.md 同目录，技能级 > 包级 > 语义标记；包发布时 files 白名单必须含 `skills/**`（覆盖 `skills/*/icon.svg`），否则发布漏装。
- **先验证再发布**：frontmatter 合规、链接可达、载体测试绿、构建产物完整，才 bump / publish / pin；改包代码必须 bump 版本号，同包多工协调 bump 顺序。

## 相关技能

- `dsh-doc`：普通文档 / README / 文档站的编写规范（技能正文的句级文风也参照它的 prose standard）；本技能只管技能形态。
- `agent-experience`：工具定义与上下文效率原则（技能是按需加载的上下文，判据同源）。
- `dsh-plugin-ownership-and-distribution`：技能落哪个包、随哪个 edition 发行的归属决策。
- `dsh-skill-discovery-links`：技能中心扫描根与「技能看不见」的排查。
