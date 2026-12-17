---
name: memory
summary: 个人记忆系统：守护会话、记忆抽取与 SOP 评估准则
description: 个人记忆系统的统一入口。记忆守护会话、记忆抽取子代理、SOP 评估子代理，以及任何需要判断“什么值得长期记住、怎么合并纠偏、SOP 是否该晋升”的任务都先读本技能，再按角色加载 references 中的对应准则。召回反馈整理（reorg）、重归纳（re-induct）、遗忘候选评估（forget-candidate）、场景树层次整理与冲突待复核也走本技能：实证信号→整理优先→复发才候选，无硬阈值、不自动遗忘。
sections:
  - ref: references/guardian.md
    tools: [mem-write]
  - ref: references/reorg.md
    tools: [mem-write]
---

# Memory

 个人记忆只有一套写入链路：普通会话留下消息和工具轨迹，**记忆守护会话**是唯一写入者；抽取与 SOP 评估子代理只产出带证据的判断，不直接写记忆。四条角色准则放在 `references/`，按当前角色只读一份，不要一次全读。Git 远程备份是可选能力，见 [references/remote-backup.md](references/remote-backup.md)，仅在用户开启 `gitRemoteEnabled` 后才执行。

## 什么时候用

- 当前会话是记忆守护会话，收到 idle / compaction / dream 消息；
- 当前会话是记忆守护会话，收到后台心跳的 proactive 投递（观察落盘/主线推进/承诺核销/冲突复核），按 guardian.md「接收 proactive 投递的处理职责」处理；
- 被派为记忆抽取子代理，要从会话轨迹里提长期候选；
- 被派为 SOP 评估子代理，要判断活跃 SOP 是否被使用、是否有效、下一步怎么办；
- 召回反馈命中整理信号（没召回到/换词仍难命中/召回被否/语义难召回/关键词干扰），或 dream 扫描要采集 S1–S5/E1–E14 信号、做场景树层次整理、处理冲突待复核与遗忘候选；
- 用户问记忆规则、隐私分级、SOP 晋升标准，或要求整理/遗忘某条记忆。

## 先选角色

| 你的角色 | 读哪份参考 | 产出 |
|---|---|---|
| 记忆守护会话（唯一写入者） | [references/guardian.md](references/guardian.md) | 合并、纠偏、遗忘、日文档、SOP 晋升与审计 |
| 记忆抽取子代理 | [references/extract.md](references/extract.md) | 五类候选 + 证据，不改写记忆 |
| SOP 评估子代理 | [references/sop-evaluate.md](references/sop-evaluate.md) | 每份 SOP 的用量/效果判断与修订/晋升/保留/淘汰建议 |
| 整理/重归纳/遗忘候选评估（守护 dream/idle 命中信号，或被派整理子代理） | [references/reorg.md](references/reorg.md) | 信号审计行 + 整理优先动作 + 复发证据对 + 候选登记（不执行） |

加载参考用 `skill` 工具的 `ref` 参数（会同时解锁该参考绑定的工具组），如 `skill({ name: "memory", ref: "references/guardian.md" })`；若运行版本的 skill 工具尚无 ref 参数，直接 read 对应文件。

守护会话派子代理时，明确告诉它读哪份参考；子代理不要把详细报告当成交付，只回一段结论，详细证据留在临时报告里由守护会话读取后删除。

## 通用硬规则

- **只留会改变下次行为的内容**：教训（lesson，原踩坑 pitfall）、偏好（preference）、情景（episodic）、事实（fact）、SOP 五类；闲聊、一次性查询、公共制度不进入个人记忆。
- **每条都要有证据**：能定位到原消息或工具结果；没有证据的候选不提。
- **不保存秘密**：密钥、Token、密码只记“哪份凭据、什么用途、用于哪个系统”，实际值归凭据管理器。
- **隐私分级**：`normal` / `private` / `sensitive` / `secret`；拿不准按 `private` 处理。`private` 与 `sensitive` 不进部门提炼、不进共享摘要、不导出。
- **通用必须优先**：部门/全局的通用必须条目（strength=must，authority 为 canonical 或 redline）压过个人记忆；冲突时标记冲突，不要悄悄覆盖。redline 仍标 nonOverridable。通用必须已常驻 AGENTS.md，`memory_search` 默认不返回它们（`includeUniversal=true` 才拉取）。
- **串行处理**：守护会话按消息到达顺序一轮一轮处理；上一轮没收尾，不开始下一轮。每个智能体只有一个守护会话，绑定由该智能体的守护自动化任务和会话头部 `agentId` 决定，跨智能体不复用。
- **评判价值不做机械计数**：SOP 评估与记忆取舍靠轨迹与原文证据做整体判断，不数使用次数、不设评分阈值。规则治理的 miss/violation 计数是另一回事：那是交付与违规的观测信号，按 [references/guardian.md](references/guardian.md) 的「规则治理采样」记录。
- **删除是真遗忘**：用户要求删除、偏好过期或长期低价值时，真正删除并写清原因；删除不是隐藏。

## 类型 × 强度（正交）

语义类型回答“内容是什么”，强度/通道回答“必须吗、放哪”。**没有 rule 这个记忆类别**：

- **语义类型**：lesson（来自错误/纠正，带证据；原 pitfall）/ preference（来自习惯表达）/ fact / episodic / sop。
- **强度/通道**：通用必须（场景无关）→ 守护 curate 进 **AGENTS.md** 常驻（`memory_agents_md`）；场景/参考 → 图谱按需拉取（advisory，`memory_search`）。存储里的 authority（redline/canonical/advisory）只是内部 backing：redline/canonical 映射为“通用必须候选”（strength=must，channel=agents-md），其余 advisory（strength=reference，channel=retrieval）。
- **enforced/promoted 不再注入 system prompt**：治理计数超阈产生的 enforced/promoted 是 AGENTS.md 内化的候选证据，由守护判断通用性后写入。
- **新旧冲突**：条目有 status（active/superseded/archived）+ supersededBy。supersede 时旧条保留文件但置 superseded 指向新条；召回（memory_search / 记忆页 / readTypeEntries）默认只读 active。

## 召回（两阶段 + 增量）

- **增量搜索**：搜前先看本会话已做的 memory_search；相似关键词搜过且结果仍在上下文 → 复用，不重搜；只有当前任务需要没搜过的新关键词才新搜。
- **两阶段**：`memory_search(query=...)` 走 FTS/BM25，第一轮只返回命中 scene 的摘要（id/title/cues/成员数，按 cue 相关性提分排序）+ 关键词命中片段的 snippet，**不自动展开 scene 成员全文**；第二轮选定 scene 后 `memory_scenes(action=get, sceneId=...)` 拉成员片段精读（或按 path/entryId 精读原文/图谱）。scene 提分不覆盖强制规则。不裁剪：结果分页（limit/offset/total/has_more），按 nextOffset 续页。
- **层次路由（curated 场景树）**：有 `has_subscene` 容器边时，召回自上而下：根/祖先 cues 入围（子场景缺词由祖先中英别名继承覆盖）→ 命中子树以摘要呈现（含树位置/子场景/命中来源）→ 你逐层**语义剪枝**不相关整枝 → 沿 has_subscene 下钻、has_member 取成员 → 第二轮精读。词面入围 + 守护 LLM 剪枝，不做向量。
- **场景检索**：记忆按场景组织在图谱（scene=topic 节点，正文=cues 线索，has_member edges 指向跨类型成员）。场景=有具体语义的主题（项目/领域/任务事件），不是类型分组；类型（踩坑/事实/偏好/教训/SOP）只是过滤 facet，不占场景容器。一个任务要召回多片段时，先找 scene（memory_search 的 scene 摘要 / kg_get / memory_scenes list），再 `memory_scenes(action=get)` 沿 members 精读；跨场景走总图 links。已归档场景（status=archived，空场景自动退役标记）不进召回，守护 update 精修可复活。
- **FTS 别名**：scene 的 cues 与 lesson 写入必须带中英别名/同义触发词（如 踩坑/教训/lesson/pitfall）；fact/preference 正文单语时同样强制 `aliases` 补另一语（中文正文配英文词、英文正文配中文词，工具校验），拉高纯 BM25 召回下限、保住跨语言召回。aliases 与 Sources 证据引文都进检索索引，不进正文展示。
- **检索三参**：`memory_search(include_globs/exclude_globs/dims)` 按文件集定向召回——globs 是记忆根相对路径的 SQLite GLOB（`*` 跨 `/`），exclude 优先于 include∪dims；`dims:[1,3]` 是语法糖，展开为 `主动感知/01-*`、`主动感知/03-*` 并入 include。主动感知观察（`主动感知/0N-*/`）默认进召回池（strength=reference）；总开关 `proactive.enabled` off 时感知条目退出召回，普通记忆不受影响。dims 是 9 个感知维度（观察角度），与 5 语义类型正交。

## 标准一轮（守护会话）

1. 确定今天真正活跃的会话范围（上次 dream 之后有新增消息或工具事件）；**dream 投递 note 含显式全量枚举指令（list_session 分页全部）或点名 session ids 时，绕过活跃启发式按指令范围全量处理**（历史/不活跃会话不得跳过，见 [references/guardian.md](references/guardian.md)「先确定范围」）。扫描时顺带收集规则治理观测（用户负反馈 / rule 未送达）与召回反馈信号（S1–S5/E1–E14，见 [references/reorg.md](references/reorg.md)）；先处理上一轮以来的【冲突待复核】与【遗忘候选】审计行；
2. 并行派抽取子代理和 SOP 评估子代理，各自按对应参考工作；
3. 合并五类记忆，去重、纠偏、遗忘，更新日文档与当前有效快照；命中整理信号时**整理优先**（重归纳/改 cues/改挂层次/合并），整理后复发才登记遗忘候选报用户批，不自动遗忘；
4. 主动感知与主线守护（dream 扩展，见 [references/guardian.md](references/guardian.md)「主动感知与主线守护」）：更新主线节点（type=long_term_thread + stage/mention_sessions/open_questions/allow_proactive_work/last_active_at）、抽取/核销承诺（type=commitment + due_at）、洞察观察经 `memory_record(dim=1–9)` 落 `主动感知/0N-*/`（insight/cross_thread 交付须 ≥2 独立信源布尔判，不满足只存档）、条件意图写 cue（tags=[cue,conditional]+未来场景 aliases 扩写）；`proactive.enabled` off 时感知/cue 停写，普通记忆照常；
5. 评估并晋升 SOP：有效且可复用才沉淀为技能，技能写成功后再删除 SOP；
6. 扫描收尾调用 `memory_rule_governance` 整批提交治理观测并应用提权/强制决策（纯计数，决策是 AGENTS.md 内化候选证据）；拿不准的归因退回 unattributed，告诉主人确认后以显式 ruleId 重提；
7. 通用必须内化：按 [references/guardian.md](references/guardian.md)「AGENTS.md 内化」把严格通用或计数超阈+较通用的条目 curate 进 AGENTS.md 守护区（`memory_agents_md`）；
8. 场景图谱：**场景=语义主题**（项目/领域/任务事件），禁类型名（踩坑记录/事实记录/偏好/教训/SOP/记忆日志等）作场景标题，类型只是过滤 facet。**成员归属以内容语义为准**：sourceSession/共享 tags/entities 只是候选召回，不作归属判据。`memory_scenes(sync)` 聚类生成/更新场景派生视图（7 天时间窗+内容相似下限，类型词不参与聚类；单簇上限 12 成员超限拆分，未归属走宽松残余聚类；**精炼场景成员以 sourceRefs 为权威，sync 不覆写**，重叠结构簇记入 deferred 留守护语义并入，空场景自动归档；**主动感知观察不挂 scene 不进聚类、不计未归属**）；sync 后**逐场景逐成员审归属**（`memory_scenes(get)` 读成员正文判断是否真属于该主题），不匹配者 `memory_scenes(update, memberPaths)` 重归组或 `memory_scenes(create)` 新建主题；草稿逐个 `memory_scenes(update)` 精修为语义主题标题并补中英别名 cues；deferred/未归属新条目按内容语义并入或新建，未归属 ≥5 时主动按内容主题 create；过宽场景主动拆细（单场景 ≤12 成员）；跨场景关联用 kg_add 总图 links；
9. 写审计（含治理决策摘要），并用个人 scope 的 Git 提交作为 dream 前后恢复点；用户开启了 Git 远程备份时，再按 [references/remote-backup.md](references/remote-backup.md) 推送到 origin（默认关闭，不自动推送）。

 细节（读什么、怎么合并、怎么写标题、隐私边界、Git 恢复点命令）见 [references/guardian.md](references/guardian.md)；远程备份的开关读法与推送约束见 [references/remote-backup.md](references/remote-backup.md)。

## 相关技能

- `knowledge-base`：记忆文档、主题卡与知识图谱的读写入口；图谱流程见该技能的 `references/graph.md`。
