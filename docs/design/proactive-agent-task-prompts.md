# 主动助手 22 任务 · 生产级 Prompt 汇总索引

> **执行产物索引（中文权威）**，同 [proactive-agent.md](proactive-agent.md) 终稿约定；设计合同终稿（§1–§10）双语见该稿，旧五层架构/双会话投递/门控/账本/安全/ADR 见[历史归档](proactive-agent-history.md)。本索引供用户一览 22 件能力：**每份任务文件 = 完整 5 段式生产级 prompt 全文 + 输入输出 JSON Schema + 触发配置 + 账本字段 + 网关接线（L1/L2/L3+投递超级助手）+ 启用开关默认值 + 验收判据**。
>
> **v6 修订**：① 展示标题全改人话（动词+我+事，一眼懂「它替我干什么」），每份文件加一句人话说明（什么时候出现/给我什么/不打扰时怎样）；内部名/文件名/Schema 键/启用标记机制不变。② **记忆演进类 4 件（18/19/20/21）移出本技能范围，归记忆守护会话管理**（dream/冲突复核/SOP 评估/规则治理），本技能不重复建，防双写双调度；26→22。③ MVP 默认启用改 **1/2/14 三件**；15/16 保留可选（现独立运行，不勾=维持现状）。
>
> **v7 修订**：① **总纲：任何任务无真实输入源→NO_ACTION，禁模型补造输入**（逐件门控为其特例）；输入源三态=连接器/群聊/用户显式，逐件任务文件输入面标明本源属哪态。② 任务 1/2 输入面三源写明（①群聊会话 group-chat 多方承诺 ②外部连接器邮件/IM（三期）③用户显式输入/粘贴第三方承诺）+「1:1 且无第三方承诺证据→NO_ACTION」防幻觉抽取 + 任务 2 链式门控（任务 1 未启用/账本空→NO_ACTION）。③ 任务 6/7/8 主源=calendar/meeting connector（日历/会议连接器，待集成）+备用源=用户显式粘贴会议信息，「无连接器且无显式会议信息→NO_ACTION」禁模型猜会议，依赖列标明连接器名。④ **默认启用 per-edition**：个人版只开 14（1/2 默认关标「群聊/连接器/显式输入场景启用」），群聊版开 1/2/14；enabledTasks 支持 per-edition 默认+用户覆盖（覆盖优先）。
>
> **v8 修订**：① 元级方法论三层（信号层元信号目录/判断层四门/行动层低危自主预工作）与六元类（A 模式发现/B 主线守护/C 事务闭环按源/D 环境守护独立/E 记忆演进归守护不建/F 会话内补位实时直出）落[历史归档 §13](proactive-agent-history.md#zh-13)，存量 22 件逐件归元类映射（编号不重排，14=呈现通道；映射全表见[历史归档 §13.4](proactive-agent-history.md#zh-13-4)）。② 默认启用重圈（v8 目标口径）：个人版=A 类+B 类+F 类+14（两版均开不变）；1/2/6/7/8 按源关（v7 三源+连接器门控保留）；群聊版加开 1/2；enabledTasks per-edition。本索引存量 22 行默认值仍 v7 口径（v7 owns，防双写），合序后另批同步，[历史归档 §13.5](proactive-agent-history.md#zh-13-5) 为 v8 目标口径（默认启用权威口径见设计稿 §5）。③ 预工作产物规范：六要素结构化提案（问题一句/证据链/选项对比/唯一推荐/风险/待拍板点）+回归待拍板队列 proactive_proposals（第四表）+回归简报聚合（复用 14 呈现通道）；联网调研走现成 search/子代理。④ 新件 3 份 A1/A2/B1（见下表），能力清单 22→25。
>
> **v9 修订**：设计稿正文 §1–§9=干净整合终稿，修订全部写入正文（底座 2 扩+1 新+1 队列/轨 A ownership/第 5 护栏输入面门控/默认启用 per-edition/3 phase 现底座映射/15 任务表；旧镜像+微调 framing 归历史归档旧 §14）；**不做独立审计**（proactive_audit_log 取消，反馈回写 proposals meta user_feedback+冷却/主动权落 settings/meta+现成记忆审计链）；表清单 2 扩（meta maturity/source_refs+主线节点 frontmatter）+1 新（prospective_cues）+1 队列（proposals 含 feedback）；**F/17/4 补漏行已撤**（24/25/26=会话内本职行为非主动任务、17/4=垂直插件按需，不入默认/主动清单）；默认个人=元类 A+B+14、群聊加 1/2（设计稿 §5 默认启用段为权威，历史归档 §13.5 相应件以其为准）。**能力清单计数不变 25**；本索引存量 22 行+新 3 行/默认值/文件均不动，仅加本 v9 注。
>
> 落点披露（已实施）：任务文件与 [SKILL.md](../../packages/proactive-agent/skills/proactive-agent/SKILL.md) 索引已移入真实技能目录 `packages/proactive-agent/skills/proactive-agent/`（references/tasks/ 按 9 类文件夹，随 @sparkelf/dsh-proactive-agent 发布挂载）；本文件保留为设计侧汇总索引。MVP 三件（1/2/14）沿用[历史归档 §6](proactive-agent-history.md#zh-6) 现稿全文；其余 19 件已逐件全文；外部依赖件写明**依赖缺失时 NO_ACTION 降级**。

## 一览表（22 件 × 触发 / 输出档 / 依赖 / 默认启用 / 文件）

| # | 任务（人话标题） | 触发 | 输出档 | 依赖 | 默认启用 | 文件 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 记下我答应过别人/别人答应我的事 | dream 钩子（会话结束） | L1 静默入库 | 三态：群聊+连接器（邮件/IM，三期）+用户显式（v7）；1:1 无第三方承诺证据→NO_ACTION | **个人版关/群聊版开** | [01-promise-extract.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/01-commitment/01-promise-extract.md) |
| 2 | 快到期时提醒我并帮我把下一步准备好 | schedule 每日 08:00 | L1 核销 / L2 降级 / L3 推进卡 | 账本（三源条目）+会话记录+操作日志=用户显式态；链式门控：任务 1 关/账本空→NO_ACTION | **个人版关/群聊版开** | [02-promise-due.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/01-commitment/02-promise-due.md) |
| 3 | 我发出去的事几天没回音就替我拟好温和催促 | schedule 每日 09:00 | L2 待审批队列 / L3 升级 | 会话外发记录（邮箱源待三期，缺失跳过该源） | disabled | [03-awaiting-reply.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/01-commitment/03-awaiting-reply.md) |
| 4 | 替我盯账单和到期日，自动扣费前先告诉我 | schedule 每周日 20:00 | L2 周报 / L3 临期 | 邮箱集成（三期；缺失→NO_ACTION） | disabled | [04-bill-audit.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/01-commitment/04-bill-audit.md) |
| 5 | 我随手扔的链接和截图它自动归类存好 | 会话内事件（扔入链接/截图/语音） | L1 静默完成记日志 | 会话碎片+个人 kb（会话内直出） | disabled | [05-fragment-archive.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/02-fragment-sync/05-fragment-archive.md) |
| 6 | 邮件聊天里约好的时间它帮我同步进日历 | 事件：新邮件/新 IM | L3 确认卡 | 邮箱/IM+calendar/meeting connector（三期，待集成）；连接器态主源+用户显式态备用；无连接器且无显式会议信息→NO_ACTION | disabled | [06-calendar-sync.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/02-fragment-sync/06-calendar-sync.md) |
| 7 | 帮我检查日历撞车和连轴转，给出改期建议 | schedule 每日 18:00 | L3 冲突预警卡 | calendar/meeting connector（三期，待集成）；连接器态主源+用户显式态备用；无连接器且无显式会议信息→NO_ACTION | disabled | [07-calendar-conflict.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/02-fragment-sync/07-calendar-conflict.md) |
| 8 | 开会前给我一份一分钟能读完的备料简报 | 事件派生：开始前 45min | L3 通知档（actions 空） | calendar/meeting connector+邮箱连接器（三期，待集成）；连接器态主源+用户显式态备用；无连接器且无显式会议信息→NO_ACTION；邮箱缺失→部分降级 | disabled | [08-premeeting-prep.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/03-preparation/08-premeeting-prep.md) |
| 9 | 部署或合并完成后替我跑验收，失败立刻叫我 | webhook（部署/PR 合并/下载完成） | L1 通过归档 / L3 失败强提醒 | webhook 事件源+验收白名单（三期；缺失→NO_ACTION） | disabled | [09-event-acceptance.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/03-preparation/09-event-acceptance.md) |
| 10 | 常规来信替我预拟好回复，让我一眼过审就能发 | 事件：新来信（非垃圾需回复） | L3 审批卡 [直接发][微调] | 邮箱/IM 集成（三期；缺失→NO_ACTION） | disabled | [10-reply-predraft.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/03-preparation/10-reply-predraft.md) |
| 11 | 替我盯航班和天气，出状况时找好替代方案 | 行程前 24h 窗口每 30min 轮询（上限 48 次，窗口外停） | L3 强提醒+替代方案 | 航班/天气 API+行程源（三期；缺失→NO_ACTION） | disabled | [11-travel-disruption.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/03-preparation/11-travel-disruption.md) |
| 12 | 替我过滤关注的信源，只报与我相关的新变化 | schedule 每日 07:30（多档可选） | L2 折叠简报 / L3 重大异动单推 | 公开网络源（不可达→NO_ACTION） | disabled | [12-source-monitor.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/04-external-monitor/12-source-monitor.md) |
| 13 | 趁我睡觉深挖与我最近忙的事相关的新发现 | schedule 夜间 02:00 | L2 次晨「今日新发现」 | 公开网络+记忆话题（不可达→NO_ACTION） | disabled | [13-pulse-research.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/04-external-monitor/13-pulse-research.md) |
| 14 | 每天早上给我一页今天要注意什么 | schedule 每日 08:30 | L2 单卡收口 | 内部账本/队列（各任务真实产出派生；日程/信源栏目待三期） | **enabled**（两版均开） | [14-morning-digest.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/04-external-monitor/14-morning-digest.md) |
| 15 | 替我盯着服务和磁盘，一切正常时不出声 | 复用 system-patrol 10min | L1 正常静默 / 越界移交 16 | 巡检探针+阈值表 | disabled（可选，现独立运行不勾维持现状） | [15-infra-patrol.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/05-system-guard/15-infra-patrol.md) |
| 16 | 出故障时替我查明原因，备好修复方案等我批准 | 事件：巡检越界/告警 | L3 强提醒+[一键执行自愈] | 日志/进程状态/事故记录（内部） | disabled（可选，现独立运行不勾维持现状） | [16-rootcause-selfheal.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/05-system-guard/16-rootcause-selfheal.md) |
| 17 | 替我查用量突增、备份新鲜度和密钥暴露，异常就叫我 | schedule 每日 21:00 | L3 立即告警 / L2 周报 | 用量日志+备份+暴露面扫描（云账单待三期，缺失跳过该源） | disabled | [17-quota-cost-audit.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/05-system-guard/17-quota-cost-audit.md) |
| 22 | 我的长期目标停滞时温和推我一把，帮我把时间留出来 | schedule 每周日 19:00 / 停滞事件 | L2 温和助推卡 [帮我占坑][本周跳过] | 记忆目标+产出证据（日历空闲扫描待三期，缺失降级提议专注块） | disabled | [22-goal-nudge.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/07-longterm-goal/22-goal-nudge.md) |
| 23 | 我熬夜赶工时别打扰我，事后给我摘要 | 事件：深夜高强度/明示专注/冲刺结束 | L1 自动静音 / L2 事后汇总 | 会话活动时间线（专注日程信号待三期） | disabled | [23-focus-guard.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/07-longterm-goal/23-focus-guard.md) |
| 24 | 我下达任务时先替我问清没明说的关键前提 | 会话内：下达任务/讨论方案当下 | L3 会话内前置确认（直出，不走心跳） | 记忆教训+会话上下文 | disabled | [24-implicit-need.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/08-in-session/24-implicit-need.md) |
| 25 | 路走不通时替我试低风险绕路，或带着备选来问我 | 会话内：工具报错/计划走不通 | L3 会话内带备选汇报（直出，不走心跳） | 错误输出+记忆解法 | disabled | [25-setback-reroute.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/08-in-session/25-setback-reroute.md) |
| 26 | 我反复卡在同一报错时轻轻递一条能直接用的修复建议 | 事件：IDE/终端/桌面上下文（同报错≥3/卡滞≥20min） | L2 轻量气泡（零接管） | IDE/终端/桌面集成（三期；缺失→NO_ACTION） | disabled | [26-workspace-block-help.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/08-in-session/26-workspace-block-help.md) |

## v8 元类新件（3 件 × 触发 / 输出档 / 依赖 / 默认启用 / 文件）

| # | 任务（人话标题） | 触发 | 输出档 | 依赖 | 默认启用 | 文件 |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | 我反复提同一件事时，它替我看出来并把提案备好 | schedule 每日 21:30（14 天窗） | L2 发现卡→回归待拍板队列 | 会话记录+个人记忆=用户显式态；计数仅候选+语义同一性复核；无真实输入→NO_ACTION | **enabled**（v8 个人版 A 类默认） | [A1-repeat-mention.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/09-pattern-discovery/A1-repeat-mention.md) |
| A2 | 我几个关注点总一起出现时，它替我找出背后的规律 | schedule 每周日 20:30（30 天窗） | L2 发现卡→回归待拍板队列 | 会话记录+记忆实体=用户显式态；支持度≥3 候选+语义复核；相关≠因果 | **enabled**（v8 个人版 A 类默认） | [A2-cooccurrence-pattern.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/09-pattern-discovery/A2-cooccurrence-pattern.md) |
| B1 | 我一阵子没来时，它顺着我的主线把设计/优化/调研方案备好，等我回来拍板 | schedule 每日 03:00 评估主线×空闲窗+idle 钩子 | L2 预工作提案→pending_return 队列→回归简报聚合 | 会话活动+记忆主线=用户显式态；公开网络=连接器态（现成 search/子代理）；空闲≥48h∧主线证据；拍板前零写入 | **enabled**（v8 个人版 B 类默认） | [B1-mainline-idle-prework.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/07-longterm-goal/B1-mainline-idle-prework.md) |

## 计数与口径核对（v6）

- **22 件 = MVP 3（1/2/14，默认 enabled）+ 现有复用 1（15，可选）+ 二期内部 10（3/5/12/13/16/17/22/23/24/25）+ 三期外部依赖 8（4/6/7/8/9/10/11/26）**，与[历史归档 §7](proactive-agent-history.md#zh-7) 分期表一致。
- **v7 输入面总纲**：任何任务无真实输入源→NO_ACTION，禁模型补造输入；输入源三态=连接器/群聊/用户显式（逐件任务文件输入面标明本源属哪态）。**默认启用 per-edition**：个人版只开 14（1/2 默认关标「群聊/连接器/显式输入场景启用」），群聊版开 1/2/14；用户覆盖优先于 edition 默认。
- **记忆演进类 4 件（18/19/20/21）归记忆守护会话**（dream/冲突复核/SOP 评估/规则治理），本技能不重复建，防双写双调度；晨间简报（14）只读其提案/复核计数。用户原 26 件清单保留于[历史归档附录 A](proactive-agent-history.md#zh-appA)（输入权威）。
- 7 大类文件夹：01-commitment（1–4）/ 02-fragment-sync（5–7）/ 03-preparation（8–11）/ 04-external-monitor（12–14）/ 05-system-guard（15–17）/ 07-longterm-goal（22–23）/ 08-in-session（24–26）；原 06-memory-evolution 文件夹已删除（编号保留原号不重排，内部 id/文件名不动）。
- 输出档语义：L1=静默账本/日志（无用户可见消息）；L2=聚合简报收口（轻量气泡/即时单提示为 L2 特例，见各文件）；L3=即时通知/审批卡（写操作一律现批准链）。全部非 NO_ACTION 结果经守护投递机制投递超级助手会话处置（会话内直出件 5/24/25 除外）。
- 外部依赖件依赖缺失时 NO_ACTION 降级（整任务不运行、不报错打扰）；部分依赖件（3/8/17/22）缺失源跳过、内部源照常。
- **v8 增补**：能力清单 22→25 = 存量 22 + 元类新增 3（A1/A2/B1，二期·内部）；六元类与逐件映射见[历史归档 §13.4](proactive-agent-history.md#zh-13-4)（A 1 件：26；B 4 件：12/13/22/23；C 10 件：1/2/3/4/6/7/8/9/10/11；D 3 件：15/16/17；F 3 件：5/24/25；呈现通道 1 件：14；E 类 18–21 归记忆守护不建）。默认启用重圈（个人版=A+B+F+14；群聊版加开 1/2；1/2/6/7/8 按源关）v8 目标口径见[历史归档 §13.5](proactive-agent-history.md#zh-13-5)（默认启用权威口径见设计稿 §5）；本索引存量 22 行默认值仍 v7 口径，合序后另批同步。新文件夹 09-pattern-discovery（第 8 类），07-longterm-goal 增 B1；预工作产物规范与回归待拍板队列见[历史归档 §13.6](proactive-agent-history.md#zh-13-6)。
