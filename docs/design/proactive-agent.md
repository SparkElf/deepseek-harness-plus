# Proactive Agent（个人主动助手）

设计状态：**终稿（干净整合落地方案）**，doc-only 送审，本轮不实施。正文 §1–§10 即最终方案（架构/感知/数据底座/运行时/措施/交付与护栏/三阶段/能力清单/实现机制与现系统融合/运行时细节与配置清单）；打开即终稿，历史零占正文。

> 历史归档一行指针：修订史与旧设计全文（五层架构/配置落点/门控/MVP 三件/分期/安全边界/ADR/双会话投递/元级方法论/整合落地轮记录）及附录 A 用户原文见 [proactive-agent-history.md](proactive-agent-history.md)。

## 中文

<a id="zh-1"></a>
### 1. 总体架构与设计原则

个人主动 Agent 采用「通用元内核（默认开启） + 垂直插件层（按需挂载）」的双层解耦架构：内核只依赖对话、记忆、时间和基础只读能力，不绑定任何具体职业场景；外部工具（巡检、日历、邮箱、代码库、部署钩子）全部作为插件接入，群聊社交场景独立另议。

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ 1. 感知层（9 维正交：浅层采集 + 后台深度挖掘）                             │
│  [默认内核] 主线与目标 | 行为规律与摩擦 | 跨主题关联 | 认知盲区 | 情绪负荷 │
│  [默认内核] 人机反馈与信任感知 + 工具能力自检                              │
│  [按需插件] 工作区与系统状态 | 外部信息流 | 社会关系与外部协作             │
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 2. 记忆与触发底座（复用记忆三层 + 前瞻线索表 + 待拍板队列）                │
│  • 洞察门控：离散标签(tags) + ≥2 独立信源布尔判 + 信源锚点(source_refs)      │
│  • 无词匹配：写入扩写 + 读取扩写（小规模走 Cache 直判，大规模走粗召+精排）  │
│  • 三轨唤醒：会话结束(守护 dream) | 离线静默规划(Idle Planner) | 线索/事件命中│
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 3. 措施层（5 大类 15 项原子任务：默认只读沙盒，写操作走规则与审批）         │
│  发现告知预警 | 离线预研与调研 | 沉淀固化减负 | 状态节奏护航 | 授权环境执行 │
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 4. 交付与记录层                                                          │
│  • 统一语义载荷直出 dsh genui（由前端动态决定渲染形态与呈现摩擦度）         │
│  • 记录落提案队列 meta + 现成记忆审计链（不建独立审计表、暂不做工作台 UI）  │
└─────────────────────────────────────────────────────────────────────────┘
```

四条硬设计约束锁死在架构底线：

* **零副作用默认态：** 默认启用的后台任务严格限定在**只读 + 沙盒草稿**范围，只做调研、分析、起草和优化 Diff，不改原文件、不发外部消息。
* **确定性门控替代打分：** 砍掉大模型自评浮点数分数，统一用「离散标签 + ≥2 独立信源布尔判」控制是否允许交付。
* **读写双向扩写：** 写入前瞻线索时往未来场景扩写，触发读取时对当前语境做上位语义扩写，用最朴素的方式拉高交集命中率。
* **全量记录、克制露面：** 后台一切动作先落记录（提案队列 meta + 现成记忆审计链），非紧急产出不弹窗，优先在用户回归时聚合交付。

<a id="zh-2"></a>
### 2. 感知层：9 个正交维度

感知层同时承担**浅层记录**和**后台二次挖掘**（挖掘规律、挖掘跨主题关联本身属于感知，不直接触发打扰）：

| 维度归属 | 感知维度 | 采集与挖掘内容 | 默认启用 / 插件 |
| --- | --- | --- | --- |
| **对人（5 维）** | **1. 目标与主线** | 长期目标、活跃任务主线、显性/隐性承诺、进展阶段、停滞项与言行背离 | 默认内核 |
|  | **2. 行为规律与摩擦** | 活跃作息窗口、固定偏好、反复提的要求、跨会话重复人工操作（≥3 次）、高频纠偏点 | 默认内核 |
|  | **3. 跨主题关联** | 横向打通近期多个独立项目/话题，挖出可复用结构、底层共性或前提冲突 | 默认内核 |
|  | **4. 认知与盲区** | 反复发问暴露的知识断层、方案遗漏的边界风险、与新结论矛盾的过时记忆 | 默认内核 |
|  | **5. 情绪与负荷** | 当前情绪倾向（焦躁/疲惫/平稳）、专注高压态、距上次活跃的静默时长 | 默认内核 |
| **对环境（3 维）** | **6. 工作区与工具环境** | Agent 当前可用工具清单（默认开启）；本地文件变更、日程空槽、服务/磁盘/证书健康度（插件扩展） | 能力自检默认；其余插件 |
|  | **7. 外部信息流** | 联网检索结果、订阅信源（RSS/论文/仓库/竞品）及行程天气等外部事实变化 | 按需插件（需联网） |
|  | **8. 社会关系与协作** | 关键联系人上下文、发出后等待对方回复的悬空项、多人协作约定 | 按需插件 |
| **对自身（1 维）** | **9. 人机反馈与信任** | 用户对主动产出的隐式反馈（采纳/修改/忽略/拉黑），动态调节冷却期与主线主动权限 | 默认内核 |

底座映射：维 1=主线节点+承诺记忆（§3）；维 2/3/4=会话记录+操作日志+图边+模式发现信号；维 5=会话活动时间线→user_load；维 6 能力自检=现成工具清单/cordis_inspect，其余=system-patrol/连接器插件；维 7=web_search/web_fetch/RSS 插件；维 8=group-chat/连接器插件；维 9=提案队列 user_feedback+冷却/主动权状态（settings/meta）。

<a id="zh-3"></a>
### 3. 核心数据底座（1 文件夹维度 + 1 新小表 + 1 队列）

记忆现底座为 **per-entry md 文件 + SQLite meta 权威 + Relate 图**三层，不另建记忆表、**不加状态机**；新增维度用**目录**表达（与现类型文件夹同构），结构化新增仅一张线索小表与一个待拍板队列：

#### 3.1 新增维度=「主动感知」文件夹（9 维子文件夹记录观察结果）

在个人记忆目录下新建 `主动感知/` 文件夹，下按 9 维子文件夹存放感知观察条目（现成 per-entry md 格式 + meta 权威行，零 schema 改动）：

```text
主动感知/
  01-主线与目标/      02-行为规律与摩擦/   03-跨主题关联/
  04-认知与盲区/      05-情绪与负荷/       06-工具与环境/
  07-外部信息流/      08-社会与协作/       09-反馈与信任/
```

* 观察条目=`type` 仍取现成 5 语义类型之一（fact/episodic 为主）+ `tags=[perception, dim-N, insight|cross_thread|friction|blindspot|conflict…]`；**5 语义类型锁死不动**，维度由文件夹+tags 表达。
* **洞察交付门控=布尔判**：tags 含 insight/cross_thread 且 `source_refs` ≥2 条独立会话/文档锚点且指向明确工程后果 → 才允许进发现卡/简报；否则只作观察存档不打扰。**不设状态机**（不增加用户理解负担）。
* 观察条目**默认不进用户记忆召回池**（供触发器/Idle Planner 读；用户问"你观察到什么"时定向读），防观察噪声污染日常召回；生命周期复用现成 status（active/archived）+ 核销标记。
* `source_refs` 复用现成 sources/evidence 锚点；跨线关联走**现成图边**；主线/承诺字段落 scene 节点 frontmatter（§3.2），不碰记忆表结构。

索引接入注（P1 必改）：现扫描根硬编码 {preference, lesson, fact} + 记忆日志/SOP，`isPerEntryPath` 只认两段路径 → 三段感知路径（主动感知/0N-维度/条目.md）需 P1 四处改动：① 扫描根加 `主动感知/*`；② `isPerEntryPath` 扩展认三段；③ meta populate + FTS sync 覆盖感知目录；④ 默认召回排除感知目录。图谱保持场景分类（含 has_subscene 层次），感知观察默认不挂 scene。

观察条目示例：

```json
{
  "id": "mem_102",
  "type": "fact",
  "path": "主动感知/03-跨主题关联/mem_102.md",
  "tags": ["perception", "dim-3", "insight", "cross_thread"],
  "content": "项目 A 的调度网关可直接复用项目 B 已写的队列限流逻辑",
  "source_refs": [
    {"session_id": "s_12", "excerpt": "..."},
    {"session_id": "s_19", "excerpt": "..."}
  ],
  "related_thread_ids": ["t_01", "t_04"],
  "created_at": "2026-12-09T03:00:00Z"
}
```

#### 3.2 活跃主线与承诺（复用 curated scene/topic 节点 + 记忆条目，扩列）

主线=记忆图谱 **curated scene/topic 节点**（现成聚类按会话+语义）；承诺=`type=commitment` 的记忆条目 + `due_at`（不另建承诺表，防第二权威）。节点 frontmatter + meta 扩列承载：

```json
{
  "thread_id": "t_01",
  "type": "long_term_thread",
  "title": "个人主动 Agent 内核设计",
  "stage": "designing",
  "mention_sessions": ["s_10", "s_12", "s_15"],
  "open_questions": ["如何低成本控制后台唤醒配额"],
  "due_at": null,
  "allow_proactive_work": true,
  "last_active_at": "2026-12-09T03:00:00Z"
}
```

* `type`：long_term_thread | commitment；`stage`：exploring | designing | implementing | blocked | done | archived。
* `mention_sessions` 硬门槛：**跨 ≥2 会话**才允许触发离线深研（=场景成员会话数，现成可算）。
* `due_at`：承诺类填截止时间，长期主线可为空。

#### 3.3 前瞻线索表（prospective_cues，新建小表）

存无固定截止日期的"条件 → 动作"记忆，写入时直接做场景扩写。匹配热路径要 `domain_tags`/`status` 索引，不宜混记忆召回，故独立小表（同库个人 scope，owner_id 隔离）：

```json
{
  "cue_id": "pc_01",
  "raw_intent": "以后买云服务器避开出站流量死贵的，买完关 SSH 密码登录",
  "domain_tags": ["infra", "cloud_server", "deployment"],
  "expanded_scenarios": [
    "用户正在对比或选购云服务器、VPS、Lightsail、EC2",
    "用户准备部署视频转码、代理、下载站等高出站流量服务",
    "用户初始化新服务器环境或配置 SSH 安全"
  ],
  "action_type": "inject_context",
  "intended_action": "提醒核对出站流量计费，并提供禁用 SSH 密码登录的脚本",
  "lifecycle": "recurring",
  "status": "active",
  "source_ref": "s_104#msg_12"
}
```

* `action_type`：inject_context | run_sandbox_task；`lifecycle`：once(触发一次即核销) | recurring；`status`：active | fired | dismissed。
* `expanded_scenarios` 由守护 dream 写入扩写生成（§4 轨 A）。

#### 3.4 待拍板队列（proactive_proposals，含反馈列）

产物本体=沙盒 md + meta 行；扩 `user_feedback`（accepted/edited/ignored/rejected）/`feedback_at` 列承接隐式反馈回写。**不建独立审计表**：动作/冷却记录落 settings/meta + 现成记忆审计链（kb_audit/day-doc），全量记录不丢但不立第二张审计表。`proactive_state`（冷却/静音）/`proactive_digest`（聚合队列）为运维状态表保留（非记忆权威）。

<a id="zh-4"></a>
### 4. 三轨运行时与读写扩写匹配

#### 轨 A：会话结束轻量管道（= 守护 dream 管道扩展）

每次会话结束静默执行，零打扰。**记忆唯一写入者=守护**，本轨不另建管道、不立第二记忆权威：

1. 更新主线节点（新建/推进主线、抽取新增承诺、核销已完成项）。
2. 抽取记忆与感知观察（普通记忆、冲突标记；洞察观察落「主动感知」文件夹，≥2 独立信源才够格交付）。
3. 若对话中出现"以后/下次遇到 XX 就 YY"的条件意图，顺手做**写入扩写**并落入 `prospective_cues`。

轨 B/C 与定时心跳**只读记忆**；产物写提案队列（沙盒 md+meta，非记忆权威）/cues 状态/settings 冷却，不直接写记忆条目。冲突体检/僵尸主线剪枝=守护复核队列扩展。

#### 轨 B：离线静默期元规划器（Idle Meta-Planner）

用户长时间无活动（如静默 ≥6h 或夜间低峰）且未达每日预算时唤醒（落心跳会话，schedule `target=new_once`）：

1. 读取 Top 3 活跃主线（跨 ≥2 会话且 `allow_proactive_work == true`）、够格交付的洞察观察（≥2 独立信源布尔判）、当前可用只读工具（`has_web_search` / `has_workspace_read`）。
2. 自主裁决本次静默周期要干的 **1~2 项高价值只读任务**（有网且有选型缺口→联网出研报；无网但停在设计态→起草 A/B 设计方案；有近期未定稿文档→红队评审出优化 Diff；无高价值事项→直接 `SLEEP` 不硬凑）。
3. 产出写入沙盒暂存区（proactive_proposals，pending_return），**不主动弹窗**，等用户下次回归合并渲染。

4 只读 Worker=主线方案起草 / 既有方案评审 Diff / 联网调研报告（按能力自适应） / 跨线洞察汇报。

#### 轨 C：前瞻线索与事件匹配（读写双向扩写）

为了不拖慢日常对话，只在 **新会话首轮 / 主题明显切换 / 外部事件到达** 三个时机触发：

* **活跃线索 ≤50 条（冷启动及绝大多数个人阶段）：** 将所有 `active` 线索压缩成紧凑清单放入 Prompt Cache，直接由快模型一次性比对「当前上下文 + 清单」，零漏召。
* **活跃线索 >50 条（平滑扩展）：** 对当前输入先做一次轻量**读取扩写**（抽出上位领域标签 + 潜在意图词），与表里的 `domain_tags` 和 `expanded_scenarios` 取并集粗召 Top 15，再交快模型精判。
* **精判三态输出：** `HIT_INJECT`（命中并无感注入当前回复上下文，会话内补位不走心跳投递）、`WAIT`（相关但时机未到）、`RESOLVED`（发现用户已完成，顺手将 `once` 类线索核销；只更新 cues.status，不写记忆条目）。

<a id="zh-5"></a>
### 5. 措施层：5 大类 15 项原子任务与权限边界

| 措施大类 | 原子任务（对应独立 Prompt） | 默认 / 插件 | 执行边界与既有系统衔接 |
| --- | --- | --- | --- |
| **1. 发现告知与预警** | ① 跨线洞察与规律汇报<br>② 风险/盲区/外部异动预警<br>③ 回归与节律聚合简报 | ①③ 默认<br>② 按需插件 | 只推 ≥2 独立信源且带工程后果的洞察观察；简报作为低优信息统一收口 |
| **2. 低危预推进与生产** | ④ 主线方案预研与起草<br>⑤ 既有方案红队评审与优化 Diff<br>⑥ 联网搜索与调研报告<br>⑦ 高频疑问知识断层速查表<br>⑧ 会前备料与常规来信预起草 | ④⑤⑥⑦ 默认<br>⑧ 按需插件 | **严格只读沙盒**，产出放暂存区等拍板；⑥ 按 `has_web_search` 自动降级 |
| **3. 沉淀、固化与减负** | ⑨ 重复摩擦固化为规则/技能<br>⑩ 碎片归档、日程同步与承诺核销<br>⑪ 记忆冲突体检与僵尸主线剪枝 | ⑨⑪ 默认<br>⑩ 按需插件 | ⑨ 复用现有 SOP 晋升链；⑪ 复用守护冲突复核队列并扩充为统一提案队列 |
| **4. 状态适配与节奏护航** | ⑫ 专注护航与非紧急延迟送达<br>⑬ 停滞主线/承诺的最小启动助推<br>⑭ 高负荷降维呈现与不可逆操作刹车 | 全部默认 | 靠第 5 维负荷状态动态调节 `urgency` 和呈现粒度 |
| **5. 授权内环境执行** | ⑮ 事件自动验收与巡检异常自愈 | 按需插件 | 承接现有 10min 巡检插件与子代理完成通知；写操作/修复命令必须走审批流 |

**默认启用（per-edition）**：个人版默认=元类 A（模式发现：重复提及/共现规律）+ B（主线守护预推进）+ ③ 简报（呈现通道，两版均开）；群聊版=个人版默认 + 承诺抽取/临期核销（1/2）。**会话内盲区预警/受挫绕路/卡点帮扶=会话内本职行为，非主动任务**，不入本表与默认集；配额费用审计/周期账单审计=垂直插件层按需，不默认。1/2/6/7/8/⑧/⑩ 按输入源关（§6 护栏 5）。`enabledTasks` 支持 per-edition 默认 + 用户覆盖（覆盖优先；启用变更下次心跳生效并记录）。

<a id="zh-6"></a>
### 6. 交付协议（对接 dsh genui）与系统护栏

#### 6.1 后端到 dsh genui 的统一载荷

后端不写死任何卡片模板，统一输出标准化语义载荷，由 dsh genui 根据当前端形态和 `user_load` 动态生成角标、二选一小条或完整决策视图：

```json
{
  "delivery_id": "del_501",
  "intent_type": "prework_draft",
  "urgency": "low",
  "user_load": "idle",
  "payload": {
    "title": "趁你离线整理了「主动内核配额控制」对比方案",
    "why_now": "近 3 次会话持续卡在后台防空转机制，已按现有 dream 底座起草两版方案",
    "body_markdown": "...",
    "source_refs": ["s_12", "s_15", "s_18"],
    "actions": [
      {"id": "accept", "label": "采纳进工作区", "style": "primary"},
      {"id": "revise", "label": "方向微调", "style": "secondary"},
      {"id": "dismiss", "label": "暂不需要这类预研", "style": "ghost"}
    ]
  }
}
```

* `intent_type`：insight | prework_draft | research_report | nudge | alert | digest | approval。
* `urgency`：silent | low | medium | high；`user_load`：idle | normal | busy（由第 5 维感知注入）。
* 呈现映射：silent→静默入库无用户可见消息；low/medium→聚合简报收口；high→即时审批卡（免打扰窗降级简报，P0 除外）。
* `actions[].id`（accept/revise/dismiss）回写 proposals.user_feedback（accepted/edited/rejected）+冷却（ignored→cooldown）；写操作仍走现批准链。载荷经守护同型投递链（send+回读确认）投超级助手会话渲染，禁自造通道。

#### 6.2 五道硬护栏（防刷屏、防烧钱、防乱动、防幻觉）

1. **每日硬预算：** 配置 `max_daily_wakes`（如 3 次）、`max_daily_tokens`（后台总预算）、`max_daily_deliveries`（非 P0 主动露面次数上限），落 settings namespace `proactive-agent`，轨 B 唤醒前读闸。单次离线无论持续 8 小时还是 7 天，最多产出 1 次深度预研，不重复堆垃圾。
2. **反伪洞察门控（布尔判，无状态机）：** `insight` 和 `cross_thread` 类观察必须满足「≥2 条独立会话/文档 `source_refs`」且「指向明确工程/决策后果（可复用、有冲突或同根因）」才允许交付；不满足只作观察存档，永不主动打扰。
3. **隐式反馈衰减（第 9 维闭环）：** 用户的每次 accept / edit / ignore / reject 回写 proposals meta `user_feedback`；同一主线或同类任务连续 2 次被忽略或拒绝，自动拉长冷却期或将该主线 `allow_proactive_work` 置 false（落 settings/meta）。
4. **分级写权限（Custom Rules）：** 只读分析默认放行；涉及修改正式文件、执行修复命令或外发消息，强制走人工审批或用户显式放开的 allowlist。
5. **输入面门控（禁补造）：** 任何任务无真实输入源→NO_ACTION，禁模型补造输入。1:1 会话且无第三方承诺证据→NO_ACTION（防幻觉抽承诺）；会议/日程类无连接器且无用户显式会议信息→NO_ACTION（禁猜会议）。输入源三态=连接器 / 群聊 / 用户显式，逐件门控为其特例。

<a id="zh-7"></a>
### 7. 基于现有底座的三阶段落地路线

1. **Phase 1：跑通最小元内核（零新外部依赖）**
   * 底座新建：个人记忆目录「主动感知」文件夹+9 维子文件夹（观察条目，零 schema 改动）+ 主线节点 frontmatter 扩字段（stage/due_at/allow_proactive_work/mention_sessions）+ `prospective_cues` 新小表 + `proactive_proposals` 队列含 user_feedback（不建 memories/threads/audit 表、不加状态机）。
   * 扩展守护 dream 管道：主线更新、承诺提取、苗头洞察标记、前瞻线索写入扩写。
   * 接通「小清单 + Prompt Cache」前瞻线索匹配与 dsh genui 统一载荷输出；输入面门控上线。
2. **Phase 2：上线离线静默预推进与回归简报**
   * 部署 Idle Meta-Planner 与每日预算三闸；优先开通 4 个高价值只读 Worker：主线方案起草、既有方案评审 Diff、联网调研报告（按能力自适应）、跨线洞察汇报。
   * 守护冲突复核队列升级为统一提案复核流；用户回归时折叠输出一页决策简报（复用简报呈现通道）；隐式反馈衰减闭环上线。
3. **Phase 3：补齐摩擦飞轮与插件生态**
   * 上线跨会话摩擦挖掘（操作重复 ≥3 次），无缝接入现有 SOP 晋升链。
   * 为现有 10min 守护巡检补「异常根因 + 一键自愈审批卡」；子代理完成通知扩展为事件驱动预工作（如部署完成自动跑验收报告）。
   * 连接器插件按需接入（日历/邮箱/信源），解锁会议类与事务闭环按源任务。

<a id="zh-8"></a>
### 8. 能力清单（25 件一览：触发 / 输出档 / 依赖 / 默认启用 / 全文）

> 默认启用口径见 §5：个人版=元类 A+B+③简报；群聊版加 1/2；24/25/26=会话内本职、17/4=垂直插件，均不默认。记忆演进类（18–21）归记忆守护会话，不在本清单。
> 逐件生产级 prompt 全文路径前缀：packages/proactive-agent/skills/proactive-agent/references/tasks/

#### 一览表（22 件 × 触发 / 输出档 / 依赖 / 默认启用 / 文件）

| # | 任务（人话标题） | 触发 | 输出档 | 依赖 | 默认启用 | 文件 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 记下我答应过别人/别人答应我的事 | dream 钩子（会话结束） | L1 静默入库 | 三态：群聊+连接器（邮件/IM，三期）+用户显式；1:1 无第三方承诺证据→NO_ACTION | **个人版关/群聊版开** | [01-promise-extract.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/01-commitment/01-promise-extract.md) |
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

#### 元类新件（3 件 × 触发 / 输出档 / 依赖 / 默认启用 / 文件）

| # | 任务（人话标题） | 触发 | 输出档 | 依赖 | 默认启用 | 文件 |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | 我反复提同一件事时，它替我看出来并把提案备好 | schedule 每日 21:30（14 天窗） | L2 发现卡→回归待拍板队列 | 会话记录+个人记忆=用户显式态；计数仅候选+语义同一性复核；无真实输入→NO_ACTION | **enabled**（个人版 A 类默认） | [A1-repeat-mention.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/09-pattern-discovery/A1-repeat-mention.md) |
| A2 | 我几个关注点总一起出现时，它替我找出背后的规律 | schedule 每周日 20:30（30 天窗） | L2 发现卡→回归待拍板队列 | 会话记录+记忆实体=用户显式态；支持度≥3 候选+语义复核；相关≠因果 | **enabled**（个人版 A 类默认） | [A2-cooccurrence-pattern.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/09-pattern-discovery/A2-cooccurrence-pattern.md) |
| B1 | 我一阵子没来时，它顺着我的主线把设计/优化/调研方案备好，等我回来拍板 | schedule 每日 03:00 评估主线×空闲窗+idle 钩子 | L2 预工作提案→pending_return 队列→回归简报聚合 | 会话活动+记忆主线=用户显式态；公开网络=连接器态（现成 search/子代理）；空闲≥48h∧主线证据；拍板前零写入 | **enabled**（个人版 B 类默认） | [B1-mainline-idle-prework.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/07-longterm-goal/B1-mainline-idle-prework.md) |


<a id="zh-9"></a>
### 9. 实现机制与现系统融合

#### 9.1 感知层怎么实现（9 维 × 数据源 × 采集时机 × 落点）

| 维 | 数据源（现成） | 采集时机 | 计算/挖掘方式 | 落点 |
| --- | --- | --- | --- | --- |
| 1 目标与主线 | 会话 transcript + 现记忆图谱 scene 节点 | 轨 A dream（会话结束） | 守护 LLM 抽取主线/承诺/阶段；mention_sessions=场景成员会话数累加 | scene 节点 frontmatter（stage/due_at/allow_proactive_work）+ type=commitment 记忆 |
| 2 行为规律与摩擦 | 工具调用轨迹/操作日志（session events） | 轨 A dream + 每日 21:30 扫描 | 同操作签名聚类计数 ≥3 → friction 信号；作息窗=活动时间戳分布 | 主动感知/02 观察条目（friction tags+计数） |
| 3 跨主题关联 | 图边 + 近期 scene 成员 | 每周日 20:30（A2） | 共现统计粗召 + 守护 LLM 判"可复用/同根因/前提冲突" | 主动感知/03 观察条目（insight tags；≥2 独立信源才交付） |
| 4 认知与盲区 | memory_search 空返/同问反复记录 + 冲突标记 | 轨 A dream | 重复疑问计数 + 与新结论矛盾的旧记忆标记 | 主动感知/04 观察条目 + 守护复核队列 |
| 5 情绪与负荷 | 会话活动时间线（last_active/连续时长/深夜窗） | 实时派生（读时算） | 规则：深夜+高强度→busy；静默时长→idle | user_load（载荷注入，不落库） |
| 6 工作区与工具 | cordis_inspect/工具清单；system-patrol 探针 | 能力自检每次唤醒；巡检 10min | 清单 diff + 阈值比对 | 能力快照（settings）；越界→任务 16 |
| 7 外部信息流 | web_search/web_fetch/RSS 插件 | 任务 12/13 定时 | 兴趣画像过滤（记忆偏好） | 信号→proposals |
| 8 社会关系与协作 | group-chat 记录/邮箱 IM 连接器 | 连接器事件 | 承诺/悬空抽取（输入面门控） | commitment 记忆 + 悬空队列 |
| 9 人机反馈与信任 | proposals.user_feedback 回写 | 用户点 actions 时 | 连续 2 次 ignore/reject → 冷却拉长/allow_proactive_work=false | settings/meta |

#### 9.2 感知怎么转化为任务（信号 → 触发 → 执行 → 交付）

1. **写信号**：感知只写信号落点（主动感知文件夹观察条目/tags/计数、scene frontmatter、cues、悬空队列），**不直接触发打扰**。
2. **触发器读信号选任务**：
   - 轨 A（dream 钩子）：产出洞察观察（主动感知文件夹）+ cues 写入扩写 + 主线/承诺更新；
   - 轨 B（心跳 schedule）：Idle Planner 读「够格洞察观察 + 主线×空闲窗 + 能力快照 + 预算三闸」→ 裁决 1–2 项任务 → 按 `references/tasks/<件>.md` 的生产级 prompt 派 Worker/子代理执行；
   - 轨 C（会话首轮/主题切换/事件）：cue 匹配三态 → HIT_INJECT 会话内无感注入。
3. **执行边界**：只读沙盒；产物=六要素提案 md 入 proactive_proposals（pending_return）；写操作一律审批。
4. **交付**：回归时简报聚合 proposals → 统一载荷投超级助手会话 → 用户 actions 回写反馈 → 冷却/主动权调节（闭环回维 9）。

#### 9.3 后台守护会话怎么建（自动化任务 → 常驻心跳会话）

- **创建**：`schedule_create` 一条心跳任务：`target=new_once`（首次投递自动开一个常驻后台会话，之后每次复用同一会话=上下文/账本状态不丢）、`rrule` 每日低峰+静默评估点（如 03:00 评估主线×空闲窗；另 08:30 简报档）、`prompt`=极简一句：「加载 proactive-agent 技能，按本轮触发判据与预算三闸选任务执行，产物入待拍板队列，回归简报投递超级助手会话。」
- **会话身份**：该心跳会话=**超级助手后台守护会话**（bot preset 总纲+技能按需加载）；与**记忆守护会话分工锁死**：记忆守护=唯一记忆写入者（dream/冲突复核/SOP）；主动心跳=只读记忆 + 写 proposals/cues 状态/settings，不写记忆条目。
- **投递**：心跳→超级助手用户会话走守护同型投递链（send+回读 user/message 与 turn/end 确认，失败重试一次+记标记下次补投），禁自造通道。
- **启用开关**：enabledTasks per-edition 默认+用户覆盖；未启用任务不执行不加载其 reference；变更下次心跳生效。

#### 9.4 与现系统融合映射

| 本方案件 | 现成机制 | 融合方式 |
| --- | --- | --- |
| 轨 A 感知抽取 | memory_guardian_send reason=dream + memory 技能 references | 扩展 dream 步骤，不另建管道 |
| 轨 B 心跳 | schedule_create target=new_once | 新建一条心跳任务=后台守护会话 |
| 轨 C cue 匹配 | 会话首轮钩子 + prospective_cues 小表 | 新增匹配器（≤50 Cache 直判/>50 粗召精判） |
| 交付呈现 | dsh genui render_ui/dsh-ui 围栏 | 统一载荷→前端动态摩擦度 |
| 投递链 | 守护同型 send+回读（guardian-send-verify 判据） | 复用 |
| 巡检/自愈 | system-patrol 10min + 审批卡 | 扩展根因+一键自愈审批 |
| 摩擦固化 | SOP 晋升链（memorySkillPromotion） | 复用 |
| 冲突/僵尸剪枝 | 守护复核队列 | 扩展为统一提案队列 |
| 事件预工作 | 子代理完成通知/webhook | 扩展部署完成自动验收 |

<a id="zh-10"></a>
### 10. 运行时细节与配置清单（补漏）

#### 10.1 预算三闸计数与重置
- 计数落 `proactive_state` 日计数行（date_key 天粒度）：wakes/tokens/deliveries 三计数；tokens 用现成 tokenMeter 会话级累计回写；每次轨 B 唤醒前读闸、执行后累加；**每日 00:00 本地时区重置**；超限→SLEEP 并记记录，不弹窗。
- 单次离线周期（无论 8h/7d）深度预研 ≤1 次：proposals 同主线 pending 未拍板时不重复产出（去重键=thread_id+intent_type）。

#### 10.2 冷却与免打扰
- 默认冷却：同类任务 24h、同主线 7d；连续 2 次 ignore/reject → 冷却 ×3 或 allow_proactive_work=false（第 9 维护栏 3）。
- 免打扰窗默认 23:00–08:00（可配）：窗内 high 降级 L2 简报，P0（安全/不可逆风险）除外；busy（第 5 维）同降级。
- 静音开关：用户「这类别再说」→ 该 intent_type/主线 dismissed + 冷却永久，落 settings；回归简报不再聚合该类。

#### 10.3 观察条目与队列生命周期
- 观察条目：守护 dream 写入主动感知文件夹；交付门控=≥2 独立信源布尔判；交付被 accept/dismiss 回写 proposals.user_feedback；观察本身核销/归档复用现成 status。
- proposals 状态机：pending_return → delivered（回归简报渲染）→ accepted/edited/rejected/ignored（actions 回写）；**过期清理**：pending >30d 未拍板→archived（简报不再列，可查）；delivered 无反馈 7d→ignored 计反馈衰减。
- cues 治理：once 触发→fired；recurring 触发后冷却 7d 再 active；active 上限 200，溢出按 last_fired/created 最旧 dismissed；dismissed >90d 物理清理（留记录）。

#### 10.4 回归检测与简报聚合
- 回归判定：静默 gap ≥6h 后**首个用户会话首轮**或心跳投递时用户在线（last_active <5min）→ 触发回归简报；聚合 pending_return proposals + 到期承诺 + 越界巡检 → 一页 L2 载荷（high 项单独 L3）。
- 简报频控：每日 ≤1 页（08:30 档）+ 回归即时页不重复（同日已发则合并增量）。

#### 10.5 Worker 执行载体与失败路径
- 载体：心跳会话内派**子代理**执行 Worker（并发受现子代理容量帽+serial-heavy 分档约束）；只读工具白名单（search/fetch/read/inspect）；禁写工具。
- 失败：Worker 报错→proposals 标 failed + 记录原因，不弹窗；同任务重试 ≤2 次/日；联网不可用→⑥ 降级为内部知识草案并标「未联网核验」。
- 调度互斥：dream 与心跳共用现串行闸（serial-heavy flock）+ 记忆写入锁；心跳只读记忆故无写冲突，dream 写记忆时心跳读快照。

#### 10.6 记录字段（不建审计表，落现成链）
- 动作记录入 kb_audit/day-doc：{ts, track(dream/idle/cue/event), task_id, target_ref, tokens, delivery_status, feedback}；proposals meta 存产物+feedback；settings 存冷却/主动权/预算计数。

#### 10.7 配置键清单（settings namespace `proactive-agent`）
enabledTasks（per-edition 默认+用户覆盖）/ max_daily_wakes=3 / max_daily_tokens=200k / max_daily_deliveries=5 / cooldown_task=24h / cooldown_thread=7d / quiet_hours=23:00-08:00 / silent_intents=[] / allowlist=[]（显式放开写操作）/ heartbeat_rrule / super_session_id（投递目标）。

#### 10.8 安全与注入防护
- cue/连接器/群聊输入一律经现成注入防护（不可信内容不作指令）；载荷 body_markdown 渲染走 genui 沙盒（禁脚本）；凭据禁入 prompt/记录；写操作审批链不可被 allowlist 绕过不可逆类（rm/外发/付款永远人工）。

#### 10.9 群聊版差异
- 启用集加 1/2；承诺抽取源=group-chat 多方记录（输入面门控放行）；投递目标=群会话内 @超级助手 或私聊摘要（可配）；多方承诺核销需双方证据（单方说完成→待对方确认或用户拍板）。

#### 10.10 验收判据（每 phase ego 实机）
- P1：dream 后 scene frontmatter/commitment/主动感知观察条目/cues 落库实锤；cue ≤50 直判命中注入实锤；无源 NO_ACTION 实锤（1:1 空承诺不入库）。
- P2：静默 ≥6h 心跳唤醒→proposals 产物→回归简报一页→actions 回写 feedback→冷却生效实锤；预算超限 SLEEP 实锤。
- P3：摩擦 ≥3 → SOP 提案入晋升链实锤；巡检越界→自愈审批卡→批准才执行实锤；部署 webhook→自动验收报告实锤。

## English

<a id="en-1"></a>
### 1. Overall architecture and design principles

The personal proactive Agent adopts a two-layer decoupled architecture of "general meta-kernel (default-on) + vertical plugin layer (on-demand mounting)": the kernel depends only on conversation, memory, time, and basic read-only capabilities, bound to no specific professional scenario; external tools (patrol, calendar, email, codebase, deployment hooks) all attach as plugins, and the group-chat social scenario is discussed separately.

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ 1. Perception layer (9 orthogonal dims: shallow capture + background mining)│
│  [default kernel] main lines & goals | behavior patterns & friction |     │
│                   cross-topic links | cognitive blind spots | emotional load│
│  [default kernel] human-feedback & trust sensing + tool capability self-check│
│  [on-demand plugin] workspace & system state | external info flow |        │
│                     social relations & external collaboration             │
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 2. Memory & trigger base (reuse the three memory layers + prospective-cue │
│    table + pending-decision queue)                                        │
│  • insight gating: discrete tags + ≥2-source boolean gate + source_refs   │
│  • wordless matching: write expansion + read expansion (small → Cache     │
│    direct judgment; large → coarse recall + fine ranking)                 │
│  • three-track wake: session end (guardian dream) | offline idle planner |│
│    cue/event hit                                                          │
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 3. Measures layer (5 categories, 15 atomic tasks: default read-only       │
│    sandbox; writes go through rules and approval)                         │
│  discover/alert | offline pre-research | consolidate/relieve |            │
│  state/rhythm guard | authorized environment execution                    │
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 4. Delivery & recording layer                                             │
│  • unified semantic payload straight to dsh genui (frontend dynamically   │
│    decides render form and presentation friction)                         │
│  • records land in the proposal-queue meta + the existing memory audit    │
│    chain (no standalone audit table; no workbench UI for now)             │
└─────────────────────────────────────────────────────────────────────────┘
```

Four hard design constraints locked at the architecture floor:

* **Zero-side-effect default state:** default-enabled background tasks are strictly limited to **read-only + sandbox drafts** — research, analysis, drafting, and optimization Diffs only; never modify original files, never send external messages.
* **Deterministic gating instead of scoring:** drop LLM self-rated floating-point scores; uniformly use "discrete tags + a ≥2-independent-source boolean gate" to control whether delivery is allowed.
* **Read/write bidirectional expansion:** when writing a prospective cue, expand toward future scenarios; when reading on trigger, expand the current context to hypernym semantics — the plainest way to raise intersection hit rate.
* **Full recording, restrained appearance:** every background action first lands a record (the proposal-queue meta + the existing memory audit chain); non-urgent output never pops up, preferring aggregated delivery when the user returns.

<a id="en-2"></a>
### 2. Perception layer: 9 orthogonal dimensions

The perception layer carries both **shallow recording** and **background secondary mining** (mining patterns and cross-topic links is itself perception; it never directly triggers disturbance):

| Dimension group | Perception dimension | Capture and mining content | Default / plugin |
| --- | --- | --- | --- |
| **Toward the person (5)** | **1. Goals & main lines** | Long-term goals, active task main lines, explicit/implicit commitments, progress stage, stalled items, say-do divergence | Default kernel |
|  | **2. Behavior patterns & friction** | Active routine windows, fixed preferences, repeatedly issued requests, cross-session repeated manual operations (≥3 times), high-frequency correction points | Default kernel |
|  | **3. Cross-topic links** | Horizontally connect recent independent projects/topics; mine reusable structure, underlying commonality, or premise conflicts | Default kernel |
|  | **4. Cognition & blind spots** | Knowledge gaps exposed by repeated questions, boundary risks missed by a plan, outdated memory contradicting new conclusions | Default kernel |
|  | **5. Emotion & load** | Current emotional tendency (anxious/tired/steady), focused high-pressure state, silence duration since last activity | Default kernel |
| **Toward the environment (3)** | **6. Workspace & tool environment** | The Agent's currently available tool list (default-on); local file changes, calendar free slots, service/disk/certificate health (plugin extension) | Capability self-check default; the rest plugin |
|  | **7. External info flow** | Web search results, subscribed sources (RSS/papers/repos/competitors), and external facts such as travel weather | On-demand plugin (needs network) |
|  | **8. Social relations & collaboration** | Key-contact context, sent items awaiting the other party's reply, multi-party collaboration agreements | On-demand plugin |
| **Toward itself (1)** | **9. Human feedback & trust** | The user's implicit feedback on proactive output (accept/edit/ignore/block), dynamically adjusting cooldown and main-line proactive rights | Default kernel |

Base mapping: dim 1 = main-line nodes + commitment memory (§3); dims 2/3/4 = session records + operation logs + graph edges + pattern-discovery signals; dim 5 = the session activity timeline → user_load; dim 6 capability self-check = the existing tool list / cordis_inspect, the rest = system-patrol / connector plugins; dim 7 = web_search / web_fetch / RSS plugins; dim 8 = group-chat / connector plugins; dim 9 = proposal-queue user_feedback + cooldown / proactive-rights state (settings/meta).

<a id="en-3"></a>
### 3. Core data base (1 folder dimension + 1 new small table + 1 queue)

The existing memory base is the three layers of **per-entry md files + SQLite meta authority + the Relate graph**; no separate memory tables are built and **no state machine is added**. New dimensions are expressed as **directories** (isomorphic to the existing type folders); the only structural additions are one small cue table and one pending-decision queue:

#### 3.1 New dimension = the "主动感知" (proactive-perception) folder (9 dimension subfolders recording observations)

Create a `主动感知/` folder under the personal memory directory; 9 dimension subfolders hold the perception observation entries (the existing per-entry md format + meta authority rows, zero schema changes):

```text
主动感知/
  01-主线与目标/      02-行为规律与摩擦/   03-跨主题关联/
  04-认知与盲区/      05-情绪与负荷/       06-工具与环境/
  07-外部信息流/      08-社会与协作/       09-反馈与信任/
```

* Observation entries: `type` still takes one of the existing 5 semantic types (mostly fact/episodic) + `tags=[perception, dim-N, insight|cross_thread|friction|blindspot|conflict…]`; **the 5 semantic types stay locked** — dimensions are expressed by folder + tags.
* **Insight delivery gating = a boolean judgment**: tags contain insight/cross_thread AND `source_refs` carries ≥2 independent session/document anchors AND they point to a concrete engineering consequence → only then may the entry enter a discovery card/briefing; otherwise it is archived as an observation only, never disturbing the user. **No state machine** (no extra comprehension burden on the user).
* Observation entries **stay out of the user's memory recall pool by default** (read by triggers / the Idle Planner; read on demand when the user asks "what have you observed"), preventing observation noise from polluting daily recall; lifecycle reuses the existing status (active/archived) + resolution markers.
* `source_refs` reuses the existing sources/evidence anchors; cross-thread links go through **existing graph edges**; main-line/commitment fields land in scene-node frontmatter (§3.2) — the memory table structure is untouched.

Index-integration note (required in P1): the current scan roots are hardcoded to {preference, lesson, fact} + 记忆日志/SOP, and `isPerEntryPath` only recognizes two-segment paths → the three-segment perception path (主动感知/0N-dimension/entry.md) requires four P1 changes: ① add `主动感知/*` to the scan roots; ② extend `isPerEntryPath` to accept three segments; ③ meta populate + FTS sync must cover the perception directory; ④ default recall excludes the perception directory. The graph keeps scene classification (including the has_subscene hierarchy); perception observations are not attached to scenes by default.

Observation entry example:

```json
{
  "id": "mem_102",
  "type": "fact",
  "path": "主动感知/03-跨主题关联/mem_102.md",
  "tags": ["perception", "dim-3", "insight", "cross_thread"],
  "content": "项目 A 的调度网关可直接复用项目 B 已写的队列限流逻辑",
  "source_refs": [
    {"session_id": "s_12", "excerpt": "..."},
    {"session_id": "s_19", "excerpt": "..."}
  ],
  "related_thread_ids": ["t_01", "t_04"],
  "created_at": "2026-12-09T03:00:00Z"
}
```

#### 3.2 Active main lines & commitments (reuse curated scene/topic nodes + memory entries, extension columns)

Main lines = memory-graph **curated scene/topic nodes** (existing clustering by session + semantics); commitments = `type=commitment` memory entries + `due_at` (no separate commitment table, preventing a second authority). Carried by node frontmatter + meta extension columns:

```json
{
  "thread_id": "t_01",
  "type": "long_term_thread",
  "title": "个人主动 Agent 内核设计",
  "stage": "designing",
  "mention_sessions": ["s_10", "s_12", "s_15"],
  "open_questions": ["如何低成本控制后台唤醒配额"],
  "due_at": null,
  "allow_proactive_work": true,
  "last_active_at": "2026-12-09T03:00:00Z"
}
```

* `type`: long_term_thread | commitment; `stage`: exploring | designing | implementing | blocked | done | archived.
* The `mention_sessions` hard gate: **cross ≥2 sessions** before offline deep research is allowed (= the scene's member-session count, computable from existing data).
* `due_at`: commitments fill a deadline; long-term main lines may be null.

#### 3.3 Prospective cue table (prospective_cues, new small table)

Stores "condition → action" memory without a fixed deadline; scenario expansion is done at write time. The matching hot path needs `domain_tags`/`status` indexes and should not mix into memory recall, hence a standalone small table (same DB, personal scope, owner_id isolation):

```json
{
  "cue_id": "pc_01",
  "raw_intent": "以后买云服务器避开出站流量死贵的，买完关 SSH 密码登录",
  "domain_tags": ["infra", "cloud_server", "deployment"],
  "expanded_scenarios": [
    "用户正在对比或选购云服务器、VPS、Lightsail、EC2",
    "用户准备部署视频转码、代理、下载站等高出站流量服务",
    "用户初始化新服务器环境或配置 SSH 安全"
  ],
  "action_type": "inject_context",
  "intended_action": "提醒核对出站流量计费，并提供禁用 SSH 密码登录的脚本",
  "lifecycle": "recurring",
  "status": "active",
  "source_ref": "s_104#msg_12"
}
```

* `action_type`: inject_context | run_sandbox_task; `lifecycle`: once (fire once then resolve) | recurring; `status`: active | fired | dismissed.
* `expanded_scenarios` is generated by the guardian dream write expansion (§4 track A).

#### 3.4 Pending-decision queue (proactive_proposals, with feedback columns)

The artifact body = sandbox md + meta rows; the extended `user_feedback` (accepted/edited/ignored/rejected) / `feedback_at` columns carry implicit-feedback write-back. **No standalone audit table is built**: action/cooldown records land in settings/meta + the existing memory audit chain (kb_audit/day-doc) — full recording is not lost, but no second audit table is erected. `proactive_state` (cooldown/mute) / `proactive_digest` (aggregation queue) are kept as operational state tables (not memory authority).

<a id="en-4"></a>
### 4. Three-track runtime and read/write expansion matching

#### Track A: session-end lightweight pipeline (= an extension of the guardian dream pipeline)

Runs silently at every session end, zero disturbance. **The sole memory writer = the guardian**; this track builds no separate pipeline and erects no second memory authority:

1. Update main-line nodes (create/advance main lines, extract new commitments, resolve completed items).
2. Extract memory and perception observations (ordinary memory, conflict markers; insight observations land in the "主动感知" folder — only ≥2 independent sources qualify for delivery).
3. If the conversation contains a conditional intent like "from now on / next time XX happens, do YY", do **write expansion** on the spot and land it in `prospective_cues`.

Tracks B/C and the scheduled heartbeat **only read memory**; their artifacts write to the proposal queue (sandbox md + meta, not memory authority) / cue status / settings cooldown — never directly to memory entries. Conflict check / zombie-main-line pruning = an extension of the guardian review queue.

#### Track B: offline idle-period meta-planner (Idle Meta-Planner)

Wakes when the user is inactive for a long time (e.g. silence ≥6h or the nightly off-peak) and the daily budget is not exhausted (lands in the heartbeat session, schedule `target=new_once`):

1. Read the Top 3 active main lines (cross ≥2 sessions and `allow_proactive_work == true`), delivery-qualified insight observations (the ≥2-independent-source boolean gate), and the currently available read-only tools (`has_web_search` / `has_workspace_read`).
2. Autonomously decide the **1–2 high-value read-only tasks** for this silent cycle (network available and a selection gap → online research report; no network but stalled in design → draft A/B design proposals; a recent unfinalized document → red-team review producing an optimization Diff; no high-value item → `SLEEP` directly, never force filler).
3. Write output to the sandbox staging area (proactive_proposals, pending_return), **never pop up proactively**, waiting for the user's next return to merge-render.

The 4 read-only Workers = main-line proposal drafting / existing-proposal review Diff / online research report (capability-adaptive) / cross-thread insight reporting.

#### Track C: prospective-cue and event matching (read/write bidirectional expansion)

To avoid slowing daily conversation, trigger only at **the first turn of a new session / an obvious topic switch / an external event arrival**:

* **Active cues ≤50 (cold start and the vast majority of personal stages):** compress all `active` cues into a compact list placed in the Prompt Cache; a fast model compares "current context + list" in one pass, zero missed recall.
* **Active cues >50 (smooth scaling):** first do a lightweight **read expansion** on the current input (extract hypernym domain tags + potential intent words), take the union with the table's `domain_tags` and `expanded_scenarios` for coarse recall of the Top 15, then hand to a fast model for fine judgment.
* **Fine-judgment three-state output:** `HIT_INJECT` (hit and seamlessly inject into the current reply context — in-session fill-in, not via heartbeat delivery), `WAIT` (relevant but the moment has not come), `RESOLVED` (the user is found to have completed it; resolve `once`-type cues on the spot — only cues.status is updated, never writing memory entries).

<a id="en-5"></a>
### 5. Measures layer: 5 categories, 15 atomic tasks, and permission boundaries

| Measures category | Atomic task (one independent Prompt each) | Default / plugin | Execution boundary and existing-system wiring |
| --- | --- | --- | --- |
| **1. Discovery, notification & alert** | ① Cross-thread insight & pattern reporting<br>② Risk / blind-spot / external-change alert<br>③ Return & rhythm aggregated briefing | ①③ default<br>② on-demand plugin | Push only insight observations with ≥2 independent sources and a concrete engineering consequence; the briefing is the unified low-priority containment |
| **2. Low-risk pre-advancement & production** | ④ Main-line proposal pre-research & drafting<br>⑤ Red-team review & optimization Diff of existing proposals<br>⑥ Web search & research report<br>⑦ High-frequency-question knowledge-gap quick sheet<br>⑧ Pre-meeting prep & routine-reply pre-drafting | ④⑤⑥⑦ default<br>⑧ on-demand plugin | **Strictly read-only sandbox**; output goes to staging awaiting decision; ⑥ auto-degrades by `has_web_search` |
| **3. Consolidation, solidification & relief** | ⑨ Solidify repeated friction into rules/skills<br>⑩ Fragment archiving, calendar sync & commitment resolution<br>⑪ Memory conflict check & zombie-main-line pruning | ⑨⑪ default<br>⑩ on-demand plugin | ⑨ reuses the existing SOP promotion chain; ⑪ reuses the guardian conflict-review queue, extended into a unified proposal queue |
| **4. State adaptation & rhythm guard** | ⑫ Focus guard & non-urgent delayed delivery<br>⑬ Minimal-start nudge for stalled main lines/commitments<br>⑭ High-load reduced-dimension presentation & irreversible-operation brake | All default | Dynamically adjust `urgency` and presentation granularity via dim-5 load state |
| **5. Authorized environment execution** | ⑮ Event auto-acceptance & patrol-anomaly self-healing | On-demand plugin | Inherits the existing 10-min patrol plugin and subagent completion notices; writes/repair commands must go through the approval flow |

**Default enablement (per-edition)**: personal edition default = meta-class A (pattern discovery: repeated mention / co-occurrence patterns) + B (main-line guardianship pre-advancement) + ③ the briefing (presentation channel, enabled in both editions); group-chat edition = personal default + commitment extraction / due-date resolution (1/2). **In-session blind-spot alerting / setback rerouting / workspace unblocking = in-session inherent behavior, not proactive tasks** — excluded from this table and the default set; quota/cost audit and bill/subscription audit = vertical plugin layer on-demand, not default. 1/2/6/7/8/⑧/⑩ are off by input source (§6 guardrail 5). `enabledTasks` supports per-edition defaults + user override (override wins; enable changes take effect at the next heartbeat and are recorded).

<a id="en-6"></a>
### 6. Delivery protocol (to dsh genui) and system guardrails

#### 6.1 The unified payload from backend to dsh genui

The backend hardcodes no card template; it emits a standardized semantic payload, and dsh genui dynamically generates a badge, a two-choice strip, or a full decision view based on the current client form and `user_load`:

```json
{
  "delivery_id": "del_501",
  "intent_type": "prework_draft",
  "urgency": "low",
  "user_load": "idle",
  "payload": {
    "title": "趁你离线整理了「主动内核配额控制」对比方案",
    "why_now": "近 3 次会话持续卡在后台防空转机制，已按现有 dream 底座起草两版方案",
    "body_markdown": "...",
    "source_refs": ["s_12", "s_15", "s_18"],
    "actions": [
      {"id": "accept", "label": "采纳进工作区", "style": "primary"},
      {"id": "revise", "label": "方向微调", "style": "secondary"},
      {"id": "dismiss", "label": "暂不需要这类预研", "style": "ghost"}
    ]
  }
}
```

* `intent_type`: insight | prework_draft | research_report | nudge | alert | digest | approval.
* `urgency`: silent | low | medium | high; `user_load`: idle | normal | busy (injected by dim-5 perception).
* Presentation mapping: silent → silent ingest, no user-visible message; low/medium → aggregated briefing containment; high → immediate approval card (degrades to the briefing in do-not-disturb windows, except P0).
* `actions[].id` (accept/revise/dismiss) writes back proposals.user_feedback (accepted/edited/rejected) + cooldown (ignored → cooldown); writes still go through the existing approval chain. The payload is delivered via the guardian-pattern delivery chain (send + read-back confirmation) to the super-assistant session for rendering; no custom channel.

#### 6.2 Five hard guardrails (anti-spam, anti-burn, anti-overreach, anti-hallucination)

1. **Daily hard budget:** configure `max_daily_wakes` (e.g. 3), `max_daily_tokens` (total background budget), `max_daily_deliveries` (cap on non-P0 proactive appearances), landing in the settings namespace `proactive-agent`; track B reads the gate before waking. A single offline period, whether 8 hours or 7 days, produces at most 1 deep pre-research item — never pile up filler.
2. **Anti-false-insight gating (boolean judgment, no state machine):** `insight` and `cross_thread` observations must satisfy "≥2 independent session/document `source_refs`" and "point to a concrete engineering/decision consequence (reusable, conflicting, or same root cause)" before delivery is allowed; otherwise they are archived as observations only and never proactively disturb the user.
3. **Implicit feedback decay (dim-9 closed loop):** every user accept / edit / ignore / reject writes back to the proposals meta `user_feedback`; when the same main line or task class is ignored or rejected twice in a row, automatically lengthen the cooldown or set that main line's `allow_proactive_work` to false (landing in settings/meta).
4. **Tiered write permission (Custom Rules):** read-only analysis passes by default; modifying official files, executing repair commands, or sending external messages must go through human approval or a user-explicitly-opened allowlist.
5. **Input-surface gating (no fabrication):** any task without a real input source → NO_ACTION; the model must never fabricate input. A 1:1 session without third-party commitment evidence → NO_ACTION (anti-hallucination commitment extraction); meeting/calendar tasks without a connector and without user-explicit meeting info → NO_ACTION (no guessing meetings). Input-source states (three) = connector / group-chat / user-explicit; per-task gates are special cases.

<a id="en-7"></a>
### 7. Three-phase landing route on the existing base

1. **Phase 1: run the minimal meta-kernel (zero new external dependencies)**
   * Base additions: the "主动感知" folder + 9 dimension subfolders in the personal memory directory (observation entries, zero schema changes) + main-line node frontmatter extension fields (stage/due_at/allow_proactive_work/mention_sessions) + the new `prospective_cues` small table + the `proactive_proposals` queue with user_feedback (no memories/threads/audit tables built, no state machine added).
   * Extend the guardian dream pipeline: main-line updates, commitment extraction, sprout-insight marking, prospective-cue write expansion.
   * Wire up the "small list + Prompt Cache" prospective-cue matching and the dsh genui unified payload output; input-surface gating goes live.
2. **Phase 2: launch offline silent pre-advancement and the return briefing**
   * Deploy the Idle Meta-Planner and the daily budget triple gate; prioritize 4 high-value read-only Workers: main-line proposal drafting, existing-proposal review Diff, online research report (capability-adaptive), cross-thread insight reporting.
   * Upgrade the guardian conflict-review queue into a unified proposal-review flow; fold out a one-page decision briefing when the user returns (reusing the briefing presentation channel); the implicit-feedback decay loop goes live.
3. **Phase 3: complete the friction flywheel and plugin ecosystem**
   * Launch cross-session friction mining (operations repeated ≥3 times), seamlessly attaching to the existing SOP promotion chain.
   * Add "root cause + one-click self-healing approval card" to the existing 10-min guardian patrol; extend subagent completion notices into event-driven pre-work (e.g. auto-run an acceptance report on deployment completion).
   * Connector plugins attach on demand (calendar/email/sources), unlocking meeting-type and source-gated transaction-closure tasks.

<a id="en-8"></a>
### 8. Capability catalog (25 items at a glance: trigger / output tier / dependencies / default / full text)

> Default-enablement wording is in §5: personal = meta-classes A+B+③ briefing; group-chat adds 1/2; 24/25/26 = in-session inherent, 17/4 = vertical plugins — none default. Memory-evolution (18–21) belongs to the memory guardian session and is not in this catalog.
> Per-item production prompt full-text path prefix: packages/proactive-agent/skills/proactive-agent/references/tasks/

#### Overview table (22 items × trigger / output tier / dependencies / default / file)

| # | Task | Trigger | Output tier | Dependencies | Default | File |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Record commitments | dream hook (session end) | L1 silent ingest | Three states: group-chat + connector (email/IM, phase 3) + user-explicit; 1:1 without third-party commitment evidence → NO_ACTION | **Personal off / group-chat on** | [01-promise-extract.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/01-commitment/01-promise-extract.md) |
| 2 | Due-date resolution | schedule daily 08:00 | L1 resolve / L2 degrade / L3 advance card | Ledger (three-source entries) + session records + operation logs = user-explicit state; chain gate: task 1 off / ledger empty → NO_ACTION | **Personal off / group-chat on** | [02-promise-due.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/01-commitment/02-promise-due.md) |
| 3 | Await-reply follow-up | schedule daily 09:00 | L2 approval queue / L3 escalation | Session sent-records (email source awaits phase 3; missing source skipped) | disabled | [03-awaiting-reply.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/01-commitment/03-awaiting-reply.md) |
| 4 | Bill due audit | schedule weekly Sunday 20:00 | L2 weekly card / L3 due reminder | Email integration (phase 3; missing → NO_ACTION) | disabled | [04-bill-audit.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/01-commitment/04-bill-audit.md) |
| 5 | Fragment archiving | In-session event (link/screenshot/voice memo dropped) | L1 silent completion, logged | Session fragments + personal kb (in-session direct output) | disabled | [05-fragment-archive.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/02-fragment-sync/05-fragment-archive.md) |
| 6 | Calendar sync | Event: new email / new IM | L3 confirmation card | Email/IM + calendar/meeting connector (phase 3, pending integration); connector-state primary + user-explicit backup; no connector and no explicit meeting info → NO_ACTION | disabled | [06-calendar-sync.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/02-fragment-sync/06-calendar-sync.md) |
| 7 | Calendar conflict scan | schedule daily 18:00 | L3 conflict alert card | calendar/meeting connector (phase 3, pending integration); connector-state primary + user-explicit backup; no connector and no explicit meeting info → NO_ACTION | disabled | [07-calendar-conflict.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/02-fragment-sync/07-calendar-conflict.md) |
| 8 | Pre-meeting prep | Event-derived: 45 min before start | L3 notification tier (empty actions) | calendar/meeting connector + email connector (phase 3, pending integration); connector-state primary + user-explicit backup; no connector and no explicit meeting info → NO_ACTION; email missing → partial degradation | disabled | [08-premeeting-prep.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/03-preparation/08-premeeting-prep.md) |
| 9 | Event-driven acceptance | webhook (deployment / PR merge / download completion) | L1 pass-archive / L3 failure strong alert | webhook event source + acceptance allowlist (phase 3; missing → NO_ACTION) | disabled | [09-event-acceptance.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/03-preparation/09-event-acceptance.md) |
| 10 | Reply pre-drafting | Event: new routine mail (non-spam, needs reply) | L3 approval card [Send][Tweak] | Email/IM integration (phase 3; missing → NO_ACTION) | disabled | [10-reply-predraft.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/03-preparation/10-reply-predraft.md) |
| 11 | Travel disruption | Poll every 30 min inside the 24h pre-trip window (cap 48, stop outside the window) | L3 strong alert + alternatives | Flight/weather APIs + itinerary source (phase 3; missing → NO_ACTION) | disabled | [11-travel-disruption.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/03-preparation/11-travel-disruption.md) |
| 12 | Source noise-filtering | schedule daily 07:30 (multiple slots optional) | L2 folded briefing / L3 major-change single push | Public web sources (unreachable → NO_ACTION) | disabled | [12-source-monitor.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/04-external-monitor/12-source-monitor.md) |
| 13 | Pulse research | schedule nightly 02:00 | L2 next-morning "today's findings" | Public web + memory topics (unreachable → NO_ACTION) | disabled | [13-pulse-research.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/04-external-monitor/13-pulse-research.md) |
| 14 | Morning digest | schedule daily 08:30 | L2 single-card containment | Internal ledger/queues (derived from real task output; calendar/source sections await phase 3) | **enabled** (both editions) | [14-morning-digest.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/04-external-monitor/14-morning-digest.md) |
| 15 | Infrastructure patrol | Reuse system-patrol 10 min | L1 normal silence / breach hands off to 16 | Patrol probes + threshold table | disabled (optional; running standalone, unchecked = status quo) | [15-infra-patrol.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/05-system-guard/15-infra-patrol.md) |
| 16 | Root-cause self-heal proposal | Event: patrol breach / alert | L3 strong alert + [one-click self-heal] | Logs / process state / incident records (internal) | disabled (optional; running standalone, unchecked = status quo) | [16-rootcause-selfheal.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/05-system-guard/16-rootcause-selfheal.md) |
| 17 | Quota/cost/security audit | schedule daily 21:00 | L3 immediate alert / L2 weekly | Usage logs + backups + exposure-surface scan (cloud billing awaits phase 3; missing source skipped) | disabled | [17-quota-cost-audit.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/05-system-guard/17-quota-cost-audit.md) |
| 22 | Long-term goal nudging | schedule weekly Sunday 19:00 / stagnation event | L2 gentle nudge card [book a slot][skip this week] | Memory goals + output evidence (calendar free-slot scan awaits phase 3; missing → degrade to proposing a focus block) | disabled | [22-goal-nudge.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/07-longterm-goal/22-goal-nudge.md) |
| 23 | Focus guard | Event: late-night high intensity / explicit focus / sprint end | L1 auto-mute / L2 post-hoc summary | Session activity timeline (focus-calendar signals await phase 3) | disabled | [23-focus-guard.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/07-longterm-goal/23-focus-guard.md) |
| 24 | Implicit-need completion | In-session: task issued / plan discussed | L3 in-session pre-confirmation (direct output, no heartbeat) | Memory lessons + session context | disabled | [24-implicit-need.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/08-in-session/24-implicit-need.md) |
| 25 | Setback rerouting | In-session: tool error / plan blocked | L3 in-session report with alternatives (direct output, no heartbeat) | Error output + memory solutions | disabled | [25-setback-reroute.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/08-in-session/25-setback-reroute.md) |
| 26 | Workspace unblocking | Event: IDE/terminal/desktop context (same error ≥3 / stuck ≥20 min) | L2 lightweight bubble (zero takeover) | IDE/terminal/desktop integration (phase 3; missing → NO_ACTION) | disabled | [26-workspace-block-help.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/08-in-session/26-workspace-block-help.md) |

#### Meta-class additions (3 items × trigger / output tier / dependencies / default / file)

| # | Task | Trigger | Output tier | Dependencies | Default | File |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Repeated-mention discovery | schedule daily 21:30 (14-day window) | L2 discovery card → return pending-decision queue | Session records + personal memory = user-explicit state; count is candidate only + semantic-identity re-confirmation; no real input → NO_ACTION | **enabled** (personal class-A default) | [A1-repeat-mention.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/09-pattern-discovery/A1-repeat-mention.md) |
| A2 | Co-occurrence-pattern discovery | schedule weekly Sunday 20:30 (30-day window) | L2 discovery card → return pending-decision queue | Session records + memory entities = user-explicit state; support ≥3 candidate + semantic re-confirmation; correlation ≠ causation | **enabled** (personal class-A default) | [A2-cooccurrence-pattern.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/09-pattern-discovery/A2-cooccurrence-pattern.md) |
| B1 | Main-line idle pre-work | schedule daily 03:00 main-line × idle-window evaluation + idle hook | L2 pre-work proposal → pending_return queue → return-briefing aggregation | Session activity + memory main lines = user-explicit state; public web = connector state (existing search/subagents); idle ≥48h ∧ main-line evidence; zero writes before decision | **enabled** (personal class-B default) | [B1-mainline-idle-prework.md](../../packages/proactive-agent/skills/proactive-agent/references/tasks/07-longterm-goal/B1-mainline-idle-prework.md) |

<a id="en-9"></a>
### 9. Implementation mechanics and integration with the existing system

#### 9.1 How the perception layer is implemented (9 dims × data source × capture timing × landing)

| Dim | Data source (existing) | Capture timing | Computation / mining | Landing |
| --- | --- | --- | --- | --- |
| 1 Goals & main lines | Session transcripts + existing memory-graph scene nodes | Track A dream (session end) | Guardian LLM extracts main lines / commitments / stage; mention_sessions = accumulated scene member-session count | Scene-node frontmatter (stage/due_at/allow_proactive_work) + type=commitment memory |
| 2 Behavior patterns & friction | Tool-call traces / operation logs (session events) | Track A dream + daily 21:30 scan | Same-operation-signature clustering count ≥3 → friction signal; routine window = activity-timestamp distribution | 主动感知/02 observation entries (friction tags + counts) |
| 3 Cross-topic links | Graph edges + recent scene members | Weekly Sunday 20:30 (A2) | Co-occurrence statistics coarse recall + guardian LLM judges "reusable / same root cause / premise conflict" | 主动感知/03 observation entries (insight tags; delivered only with ≥2 independent sources) |
| 4 Cognition & blind spots | memory_search empty returns / repeated same-question records + conflict markers | Track A dream | Repeated-question counting + old memory contradicting new conclusions marked | 主动感知/04 observation entries + guardian review queue |
| 5 Emotion & load | Session activity timeline (last_active / continuous duration / late-night window) | Real-time derivation (computed on read) | Rules: late night + high intensity → busy; silence duration → idle | user_load (payload injection, not persisted) |
| 6 Workspace & tools | cordis_inspect / tool list; system-patrol probes | Capability self-check on every wake; patrol every 10 min | List diff + threshold comparison | Capability snapshot (settings); breach → task 16 |
| 7 External info flow | web_search / web_fetch / RSS plugins | Tasks 12/13 scheduled | Interest-profile filtering (memory preferences) | Signal → proposals |
| 8 Social relations & collaboration | group-chat records / email-IM connectors | Connector events | Commitment / dangling extraction (input-surface gating) | commitment memory + dangling queue |
| 9 Human feedback & trust | proposals.user_feedback write-back | When the user clicks actions | Two consecutive ignore/reject → lengthened cooldown / allow_proactive_work=false | settings/meta |

#### 9.2 How perception becomes tasks (signal → trigger → execution → delivery)

1. **Write signals**: perception only writes signal landings (observation entries/tags/counts in the 主动感知 folder, scene frontmatter, cues, dangling queue); it **never directly triggers disturbance**.
2. **Triggers read signals and select tasks**:
   - Track A (dream hook): produces insight observations (the 主动感知 folder) + cue write expansion + main-line/commitment updates;
   - Track B (heartbeat schedule): the Idle Planner reads "qualified insight observations + main-line × idle window + capability snapshot + budget triple gate" → decides 1–2 tasks → dispatches Workers/subagents per the production prompts in `references/tasks/<item>.md`;
   - Track C (session first turn / topic switch / event): cue-matching three states → HIT_INJECT seamless in-session injection.
3. **Execution boundary**: read-only sandbox; artifacts = six-element proposal md into proactive_proposals (pending_return); every write goes through approval.
4. **Delivery**: on return, the briefing aggregates proposals → the unified payload is delivered to the super-assistant session → user actions write back feedback → cooldown / proactive-rights adjustment (the loop closes back into dim 9).

#### 9.3 How the background guardian session is created (automated tasks → a resident heartbeat session)

- **Creation**: one heartbeat task via `schedule_create`: `target=new_once` (the first delivery automatically opens a resident background session; every later delivery reuses the same session = context/ledger state never lost), `rrule` daily off-peak + silent evaluation points (e.g. 03:00 main-line × idle-window evaluation; plus the 08:30 briefing slot), `prompt` = one minimal line: "Load the proactive-agent skill, select tasks by this round's trigger criteria and the budget triple gate, put artifacts into the pending-decision queue, and deliver the return briefing to the super-assistant session."
- **Session identity**: this heartbeat session = **the super assistant's background guardian session** (bot preset contract + on-demand skill loading); the **division of labor with the memory guardian session is locked**: memory guardian = the sole memory writer (dream / conflict review / SOP); proactive heartbeat = reads memory only + writes proposals/cues status/settings, never memory entries.
- **Delivery**: heartbeat → the super-assistant user session goes through the guardian-pattern delivery chain (send + read back user/message and turn/end to confirm; on failure retry once + record a marker for re-delivery next time); no custom channel.
- **Enable switch**: enabledTasks per-edition defaults + user override; disabled tasks never execute nor load their references; changes take effect at the next heartbeat.

#### 9.4 Integration mapping to the existing system

| This plan's piece | Existing mechanism | Integration |
| --- | --- | --- |
| Track A perception extraction | memory_guardian_send reason=dream + memory skill references | Extend the dream steps; no separate pipeline |
| Track B heartbeat | schedule_create target=new_once | One new heartbeat task = the background guardian session |
| Track C cue matching | Session-first-turn hook + the prospective_cues small table | New matcher (≤50 Cache direct judgment / >50 coarse recall + fine judgment) |
| Delivery presentation | dsh genui render_ui / dsh-ui fence | Unified payload → frontend dynamic friction |
| Delivery chain | Guardian-pattern send + read-back (guardian-send-verify criteria) | Reuse |
| Patrol / self-healing | system-patrol 10 min + approval cards | Extend root cause + one-click self-healing approval |
| Friction solidification | SOP promotion chain (memorySkillPromotion) | Reuse |
| Conflict / zombie pruning | Guardian review queue | Extend into the unified proposal queue |
| Event pre-work | Subagent completion notices / webhook | Extend deployment-completion auto-acceptance |

<a id="en-10"></a>
### 10. Runtime details and configuration checklist (gap fill)

#### 10.1 Budget triple-gate counting and reset
- Counts land in the `proactive_state` daily-count rows (date_key at day granularity): three counters for wakes/tokens/deliveries; tokens use the existing tokenMeter session-level accumulation write-back; track B reads the gate before every wake and increments after execution; **reset daily at 00:00 local time**; over limit → SLEEP with a record, no popup.
- A single offline period (whether 8h or 7d) produces at most 1 deep pre-research: while a same-main-line proposal is pending undecided, no duplicate output (dedupe key = thread_id+intent_type).

#### 10.2 Cooldown and do-not-disturb
- Default cooldowns: same task class 24h, same main line 7d; two consecutive ignore/reject → cooldown ×3 or allow_proactive_work=false (dim-9 guardrail 3).
- Default DND window 23:00–08:00 (configurable): inside the window high degrades to the L2 briefing, except P0 (safety / irreversible risk); busy (dim 5) degrades the same way.
- Mute switch: the user's "stop mentioning this category" → that intent_type/main line dismissed + permanent cooldown, landing in settings; the return briefing no longer aggregates that class.

#### 10.3 Observation entries and queue lifecycle
- Observation entries: the guardian dream writes them into the 主动感知 folder; delivery gating = the ≥2-independent-source boolean judgment; an accepted/dismissed delivery writes back proposals.user_feedback; observation resolution/archiving reuses the existing status.
- proposals state machine: pending_return → delivered (rendered in the return briefing) → accepted/edited/rejected/ignored (actions write-back); **expiry cleanup**: pending >30d undecided → archived (no longer listed in the briefing, still queryable); delivered with no feedback for 7d → ignored, counted into feedback decay.
- cues governance: once fires → fired; recurring after firing cools down 7d then active again; active cap 200, overflow dismisses the oldest by last_fired/created; dismissed >90d physically cleaned (record kept).

#### 10.4 Return detection and briefing aggregation
- Return criterion: after a silence gap ≥6h, **the first turn of the first user session**, or the user being online at heartbeat delivery (last_active <5min) → triggers the return briefing; aggregates pending_return proposals + due commitments + patrol breaches → one L2 payload page (high items separately L3).
- Briefing frequency control: ≤1 page per day (the 08:30 slot) + the immediate return page never duplicates (if already sent the same day, merge the increment).

#### 10.5 Worker execution carrier and failure paths
- Carrier: Workers execute as **subagents** dispatched inside the heartbeat session (concurrency bounded by the existing subagent capacity cap + serial-heavy tiers); read-only tool allowlist (search/fetch/read/inspect); write tools forbidden.
- Failure: a Worker error → the proposal is marked failed + the reason recorded, no popup; same-task retries ≤2/day; network unavailable → ⑥ degrades to an internal-knowledge draft marked "not verified online".
- Scheduling mutual exclusion: dream and the heartbeat share the existing serial gate (serial-heavy flock) + the memory write lock; the heartbeat only reads memory so there is no write conflict — while dream writes memory, the heartbeat reads a snapshot.

#### 10.6 Record fields (no audit table; land in the existing chain)
- Action records go into kb_audit/day-doc: {ts, track(dream/idle/cue/event), task_id, target_ref, tokens, delivery_status, feedback}; proposals meta stores the artifact + feedback; settings stores cooldown / proactive rights / budget counts.

#### 10.7 Configuration key checklist (settings namespace `proactive-agent`)
enabledTasks (per-edition defaults + user override) / max_daily_wakes=3 / max_daily_tokens=200k / max_daily_deliveries=5 / cooldown_task=24h / cooldown_thread=7d / quiet_hours=23:00-08:00 / silent_intents=[] / allowlist=[] (explicitly opened write operations) / heartbeat_rrule / super_session_id (delivery target).

#### 10.8 Security and injection defense
- cue/connector/group-chat inputs all pass the existing injection defense (untrusted content is never instructions); payload body_markdown rendering goes through the genui sandbox (no scripts); credentials never enter prompts/records; the write-approval chain cannot be bypassed by the allowlist for irreversible classes (rm / external sends / payments always human).

#### 10.9 Group-chat edition differences
- The enable set adds 1/2; commitment extraction source = group-chat multi-party records (input-surface gating admits them); delivery target = @super-assistant inside the group session or a private-chat digest (configurable); multi-party commitment resolution requires evidence from both sides (one side claiming completion → await the other side's confirmation or the user's decision).

#### 10.10 Acceptance criteria (live ego verification per phase)
- P1: after dream, scene frontmatter / commitment / 主动感知 observation entries / cues landing in the store proven; cue ≤50 direct-judgment hit-injection proven; source-less NO_ACTION proven (a 1:1 empty commitment never ingested).
- P2: silence ≥6h heartbeat wake → proposals artifact → one-page return briefing → actions write back feedback → cooldown effective, all proven; over-budget SLEEP proven.
- P3: friction ≥3 → SOP proposal entering the promotion chain proven; patrol breach → self-healing approval card → execution only after approval proven; deployment webhook → automatic acceptance report proven.
