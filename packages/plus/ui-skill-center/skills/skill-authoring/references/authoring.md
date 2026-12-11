# 编写原则：简洁入口、正交拆分、粒度适中

本参考回答「内容怎么写、怎么拆」。目录与字段规范见 [structure.md](structure.md)，跨技能关系见 [collaboration.md](collaboration.md)，可复制骨架见 [templates.md](templates.md)。

## 三层渐进披露

技能是按需加载的上下文，不是一次性灌入的文档。三层各答一个问题：

1. **description（frontmatter）**答「这个技能适用于当前任务吗」——模型只看目录里的这一行决定是否加载。写触发词与不触发边界，不写实现细节。
2. **SKILL.md 正文**答「我该读哪份参考、有哪些硬规则」——只写触发、何时用、角色/阶段路由表、硬规则摘要。入口保持简洁（经验上 ≤120 行；超了先问是不是把深规则留在了入口）。
3. **references/**答「具体怎么做」——完整流程、判据、命令、反例，按当前角色/阶段只读需要的一份。

判据同源 `agent-experience` 技能引用的 tool-design 原则：从最小上下文开始；每个延迟加载的资源都要有清晰描述和可靠取回路径；关键约束（权限、破坏性、必须验证）出现在相关动作之前；**省上下文只有在不引发更多搜索、重复读、出错时才算省**——拆得太碎导致反复互跳，比不拆更贵。

## 正交原则：一个 reference 一个轴

拆分沿**互不重叠的轴**，每份参考有单一职责：

- **一个角色**一份（memory 技能：guardian / extract / sop-evaluate / reorg 四角色四份）；
- **一个流程阶段**一份（本技能：structure 规范 / authoring 写法 / collaboration 协作 / workflow 流程 / templates 模板反例）；
- **一个工具组**一份（门控工具的操作手册跟着 sections 绑定走）。

检验正交：任取两份参考，问「同一段内容会不会两边都想写？」会 → 轴没切对，重新划界或合并。**一个事实只有一个家**：判据写在 owner 参考里，其他参考链接过去，不复述。

## 粒度适中：给判据，不给硬阈值

粒度没有普遍正确的行数；用下面的信号判断，而不是机械数行。

**过细的信号**（该合并）：

- 单份参考只有 ~40 行以下且没有独立职责——它只是另一份的一个小节；
- 完成一个动作要在 3+ 份参考间反复互跳（ping-pong），每份都只给一半答案；
- 参考之间互相链接成网而不是从入口一跳直达（深参考链是坏味道：dsh-doc 明确「每份参考直接从 SKILL.md 链接，技能没有深参考链」）。

**过粗的信号**（该拆分）：

- 单份参考超过 ~400 行，或一份里混了多个角色/阶段（守护写入规则 + 抽取准则 + SOP 评估挤在一起）；
- 查一个事实要扫过大量无关材料（dsh-doc 质量判据：「一次查找扫过的无关材料」是拆分依据）；
- 不同角色被迫加载同一份大文件，各自只用其中 20%。

**合适的样子**：入口一跳直达目标参考；一份参考覆盖一个角色/阶段的完整闭环；行数落在几十到两三百行之间是常见结果，但**判据是检索成本，不是行数**。~40 / ~400 只是触发复查的信号线，不是门禁阈值——20 行的独立工具组速查表可以合理存在，500 行的单一角色完整流程也可能合理。

## 触发词工程（description 怎么写）

description 是路由文本，质量决定技能被正确调用的概率：

- **写用户真实会说的词**，中英都写（中文用户说「写个技能」，英文触发写 "authoring a new skill"）；同义词、口语、错别字变体酌情覆盖。
- **写不触发边界**：`不触发：……（那是 X 技能）`。兄弟技能之间互相指认边界（exemplar：design-md-spec 的 "Do NOT trigger for extracting … that is the extract-design-md skill"）。
- **触发词保留在 description，深规则进 references**：officecli word 技能把体裁触发词全留在 description，正文只做路由（`学术论文 --> references/academic-paper.md`），加载后才读深规则。
- **避开语义图标针词**：description 里的 `代码/插件/部署/表格/检索` 等词会命中图标针表（名字不中时描述针生效），让回落图标戴错 kind。要么措辞避开，要么靠技能级 icon.svg 压住回落，见 [structure.md](structure.md) 针表节与 [templates.md](templates.md) 反例。
- **summary 与 description 分工**：summary 是给人看的卡片一句话（「这张卡是什么」），description 是给模型看的路由文本（「什么时候加载」）。两处不一致是缺陷；summary 单一来源在 frontmatter，载体目录与 i18n 只复述。

## 硬规则摘要的写法

入口的「硬规则摘要」只留**违反即事故**的条款，每条一行到三行：

- 权限与破坏性动作的强制顺序（先预览、用户明确确认、再执行）；
- 必须验证的门禁（先验证再发布、改码必 bump）；
- 单一权威与不造第二权威；
- 其余细节全部下沉到对应参考，入口只留链接。

条款要可执行、可判定（「files 白名单必须含 skills/**」），不写口号（「保持高质量」）。句级文风遵循仓库 prose standard：每句一个明确主语一个主动作，术语首现即解释，当前态陈述，不写推理过程。

## 现规范 exemplar（引用原则，不复制全文）

- `.agents/skills/agent-experience` → `dsh-doc/references/tool-design.md`：最小上下文、显式发现、关键约束前置、有界输出、每个事实只说一次、评估总工作量。
- `.agents/skills/dsh-doc/SKILL.md`：简洁入口 + Summary + 路由 + 「Detailed references」一跳直达清单 + Validation 节；质量判据（Brief/Intuitive/Accurate/Agent-readable）与「按检索成本拆分，不设通用字数上限」。
- plus 内置 `memory` 技能（knowledge-base 包）：角色路由表（「你的角色 | 读哪份参考 | 产出」）、通用硬规则摘要、相关技能节。
- plus 内置 `word` 技能（officecli 包）：触发词全量保留在 description、体裁路由到 references、跨技能共享层 `../_shared/`。

写新技能前读对应 exemplar 的**结构**（入口怎么组织、参考怎么切），把它们的任务规则留在原技能里——不要抄内容，见 [collaboration.md](collaboration.md)。
