# Proactive Agent（个人主动助手）

设计状态：**终稿**。口径权威=reports/proactive-agent-final-plan.md（六部分终稿）；本稿为仓内双语展开，正文 §1–§10 即最终方案（架构/感知/存储 0 新表/触发和调度/措施/交付与护栏/三阶段/能力清单/实现机制与现系统融合/运行时细节与配置清单）；打开即终稿，历史零占正文。

> 历史归档一行指针：修订史与旧设计全文（五层架构/配置落点/门控/MVP 三件/分期/安全边界/ADR/双会话投递/元级方法论/整合落地轮记录）及附录 A 用户原文见 [proactive-agent-history.md](proactive-agent-history.md)。

## 中文

<a id="zh-1"></a>
### 1. 总体架构与设计原则

个人主动 Agent 采用「通用个人助理核心（默认开启）＋按需接入的专业能力」的两层结构：核心只依赖对话、记忆、时间和基础只读能力，不绑定具体职业场景；巡检、日历、邮箱、代码库、部署钩子等外部工具按需接入，群聊社交场景独立另议。

```text
感知层（9 维正交：增量采集 + 纯 LLM 研判）
   ▼
触发和调度（守护 dream 扩展 + 多 schedule 同会话 + 事件 webhook + 启用开关）
   ▼
决策（Idle Planner 一句 prompt 自判 + 措施 15 任务 + 洞察布尔门控）
   ▼
存储（0 新表：主动感知文件夹 + 普通记忆 cue + proactive-agent 四文件夹 + 检索三参）
   ▼
交付（统一格式的交付内容 → dsh genui 按紧急程度调整显示方式 + timeline 跟踪 + summary 记录）
```

**三个会话分工协作（不嵌套子代理）**：

* **后台心跳会话**：读感知/裁决/做非记忆预工作（调研/设计/评审 Diff）/写 summary/投递；**不写记忆**。
* **记忆守护会话**：一切记忆写入（感知观察落文件夹、主线/承诺更新、冲突标记、cue 核销）；后台会话把记忆相关处理**投递消息派发**给它（auto-resume 同型注入 API）；其技能加「接收 proactive 投递的处理职责」节。
* **超级助手用户会话**：用户面，收决策投递+建/改 timeline task 跟踪待拍板（拍板=任务 done）。
* 不用子代理承载记忆守护：子代理工具集受限（无 timeline/会话面板等 host 能力）、无独立持久会话与调度。
* 投递矩阵：心跳→守护（记忆处理请求）；心跳→用户会话（决策/简报）；守护→用户会话（冲突复核告知，可选）；schedule/事件→心跳（唤醒）。

四条硬设计约束锁死在架构底线：

* **默认不改动任何东西：** 默认启用的后台任务严格限定在**只读 + 沙盒草稿**范围，只做调研、分析、起草和优化 Diff，不改原文件、不发外部消息；写操作/外发/不可逆一律人工审批（现成批准链）。
* **确定性门控替代打分：** 砍掉大模型自评浮点数分数，统一用「离散标签 + ≥2 独立信源硬性条件判断」控制是否允许交付；不设状态机、不建预算闸，防烧钱靠 prompt 自律（没高价值活 SLEEP/别硬凑/一次离线≤1 次深度预研）。
* **写入时补全未来可能用到的叫法，查询时更容易找到：** 写入 cue 时把未来场景扩写进 aliases/keywords；读取侧用现成上位召回（不够再可选小改），用最朴素的方式拉高交集命中率。
* **全程留记录、少打扰：** 后台一切动作先落记录（summary/ + 现成记忆审计链），非紧急产出不弹窗，优先在用户回归时聚合交付。

<a id="zh-2"></a>
### 2. 感知层：9 个正交维度

感知层同时承担**增量采集**和**后台纯 LLM 研判**（挖掘规律、挖掘跨主题关联本身属于感知，不直接触发打扰）：

| 维度归属 | 感知维度 | 采集与挖掘内容 | 默认启用 / 插件 |
| --- | --- | --- | --- |
| **对人（5 维）** | **1. 目标与主线** | 长期目标、活跃任务主线、显性/隐性承诺、进展阶段、停滞项与言行背离 | 默认内核 |
|  | **2. 行为习惯与反复遇到的小麻烦** | 活跃作息窗口、固定偏好、反复提的要求、跨会话重复人工操作（LLM 研判）、高频纠偏点 | 默认内核 |
|  | **3. 跨主题关联** | 横向打通近期多个独立项目/话题，挖出可复用结构、底层共性或前提冲突 | 默认内核 |
|  | **4. 认知与盲区** | 反复发问暴露的知识断层、方案遗漏的边界风险、与新结论矛盾的过时记忆 | 默认内核 |
|  | **5. 情绪与负荷** | 当前情绪倾向（焦躁/疲惫/平稳）、专注高压态、距上次活跃的静默时长 | 默认内核 |
| **对环境（3 维）** | **6. 工作区与工具环境** | Agent 当前可用工具清单（默认开启）；本地文件变更、日程空槽、服务/磁盘/证书健康度（插件扩展） | 能力自检默认；其余插件 |
|  | **7. 外部信息流** | 联网检索结果、订阅信源（RSS/论文/仓库/竞品）及行程天气等外部事实变化 | 按需插件（需联网） |
|  | **8. 社会关系与协作** | 关键联系人上下文、发出后等待对方回复的悬空项、多人协作约定 | 按需插件 |
| **对自身（1 维）** | **9. 人机反馈与信任** | 用户对主动产出的隐式反馈（采纳/修改/忽略/拉黑），动态调节冷却期与主线主动权限 | 默认内核 |

底座映射：维 1=主线节点+承诺记忆（§3）；维 2/3/4=会话记录+操作日志+图边+模式发现信号；维 5=会话活动时间线→user_load；维 6 能力自检=现成工具清单/cordis_inspect，其余=system-patrol/连接器插件；维 7=web_search/web_fetch/RSS 插件；维 8=group-chat/连接器插件；维 9=proposals frontmatter feedback 回写（ignored→schedule pause）。

<a id="zh-3"></a>
### 3. 核心数据底座（0 新表：文件夹维度 + 普通记忆 + 文件系统账本）

记忆现底座为 **per-entry md 文件 + SQLite meta 权威 + Relate 图**三层；**不建新表、不加状态机、不扩 meta 列**，新增维度用**目录**表达（与现类型文件夹同构），后台产出用文件系统账本承载。

#### 3.1 「主动感知」文件夹（9 维子文件夹记录观察结果）

在个人记忆目录下新建 `主动感知/` 文件夹，下按 9 维子文件夹存放感知观察条目（现成 per-entry md 格式 + meta 权威行，零 schema 改动）：

```text
主动感知/
  01-主线与目标/      02-行为习惯与反复遇到的小麻烦/   03-跨主题关联/
  04-认知与盲区/      05-情绪与负荷/       06-工具与环境/
  07-外部信息流/      08-社会与协作/       09-反馈与信任/
```

* 观察条目=`type` 仍取现成 5 语义类型之一（fact/episodic 为主）+ `tags=[perception, dim-N, insight|cross_thread|friction|blindspot|conflict…]`；**5 语义类型锁死不动**，维度由文件夹+tags 表达。
* **洞察交付门控=硬性条件判断**：tags 含 insight/cross_thread 且 `source_refs` ≥2 条独立会话/文档锚点且指向明确工程后果 → 才允许进发现卡/简报；否则只作观察存档不打扰。**不设状态机**。
* 观察条目**默认进召回池**（strength=reference + BM25 自然降权）；kb 树可见标「主动感知」分组（不挂 scene 不进聚类）；生命周期复用现成 status（active/archived）。总开关 `proactive.enabled` off 时停止写入并从主动召回排除（§4 启用开关）。
* `source_refs` 复用现成 sources/evidence 锚点；跨线关联走**现成图边**；主线/承诺字段落 scene 节点 frontmatter（§3.2），不碰记忆表结构。索引接入四改与检索三参见§3.5。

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

#### 3.2 活跃主线与承诺（复用 curated scene/topic 节点 + 记忆条目，frontmatter 扩字段）

主线=记忆图谱 **curated scene/topic 节点**（现成聚类按会话+语义）；承诺=`type=commitment` 的记忆条目 + `due_at`（不另建承诺表，防第二权威）。节点 frontmatter 扩字段承载（不扩 meta 列）：

```json
{
  "thread_id": "t_01",
  "type": "long_term_thread",
  "title": "个人主动 Agent 内核设计",
  "stage": "designing",
  "mention_sessions": ["s_10", "s_12", "s_15"],
  "open_questions": ["如何让离线预研低成本命中用户主线"],
  "due_at": null,
  "allow_proactive_work": true,
  "last_active_at": "2026-12-09T03:00:00Z"
}
```

* `type`：long_term_thread | commitment；`stage`：exploring | designing | implementing | blocked | done | archived。
* `mention_sessions` 硬门槛：**跨 ≥2 会话**才允许触发离线深研（=场景成员会话数，现成可算）。
* `due_at`：承诺类填截止时间，长期主线可为空。

#### 3.3 前瞻线索=普通记忆（不建表）

无固定截止日期的"条件 → 动作"意图落**普通记忆条目**：`tags=[cue, conditional]` + 正文写条件与动作 + 写入时把未来场景扩写进 `aliases`/`keywords`（守护 dream 执行，§4 会话结束后的整理）。**仅普通 pull 召回**——无主动匹配器、无独立小表、无状态列；核销由记忆守护收"已完成"投递执行：once 触发即核销，recurring 核销后不再活跃。

示例：用户说"以后买云服务器避开出站流量死贵的，买完关 SSH 密码登录"→ 一条 `tags=[cue, conditional]` 记忆，正文记条件（选购/部署云服务器）与动作（提醒核对出站流量计费+禁用 SSH 密码登录脚本），aliases/keywords 扩写「云服务器/VPS/Lightsail/EC2/出站流量/SSH 安全」等未来场景词。

#### 3.4 proactive-agent 目录（后台产出，不建表）

根目录 `<usersRoot>/<userId>/proactive-agent/`（个人 scope owner 隔离；**不进记忆体系**：不在扫描根/meta/FTS/图谱，值得沉淀的经守护提炼为记忆）：

```text
proactive-agent/
  proposals/          待拍板产物按类型分子目录 + index.md 清单
    design/ diff/ skill/ fix/ misc/ archive/
    frontmatter: id/task/type/thread_ref/feedback/created_at（source_refs 进正文）
  reports/            信息类产物（调研报告/信源摘要，无拍板语义）
  summary/            每次心跳/事件一份 md + index.md（含增量游标 cursor）
  inbox/              不可信外部输入快照（连接器/事件/web；只读隔离；心跳读内部记忆不进 inbox）
```

* **文件系统即状态，零 status 字段**：待拍板=在类型子目录且 feedback 空；已处理=feedback 有值→移 `archive/`；过期=feedback 空且 created_at>90d→移 `archive/`。每次心跳做 90d 归档清理并重建 `proposals/index.md`。
* **分类判据=要不要用户决策**：评审整改并入 diff/；nudge 无 md 产物直走载荷+summary；调研建议采纳结论→design/misc 提案，纯信息留 reports/。
* 去冗余：无 drafts（feedback 空未定稿即中间稿）；summary 取代 runs；无 state 存储；无 outbox（现成会话消息机制即投递队列）；待拍板跟踪=timeline task。
* 命名 `<date>-<task>-<slug>.md`（date=宿主本地时区日期）；统一 90d 归档。
* **不建审计表**：动作记录=summary/ + 现成 kb_audit/day-doc。

#### 3.5 检索三参与索引接入（memory_search P1 新增）

现状 5 有效参（query/includeUniversal/format/limit/offset），maxChars 废弃。新增三参：

| 参数 | 类型 | 语义 |
| --- | --- | --- |
| include_globs | string[] | OR 命中文件集（SQLite path GLOB） |
| exclude_globs | string[] | 排除优先 |
| dims | `number[](1–9)` | 语法糖→主动感知/0N-* 并入 include 集 |

优先级 exclude > include∪dims；集内 FTS+BM25。dims≠5 语义类型（9 感知维管观察角度）。示例 `{"query":"调度网关 限流","dims":[1,3],"limit":10}`。

**索引接入四改（P1 必改代码非 schema）**：现扫描根硬编码 {preference, lesson, fact} + 记忆日志/SOP，`isPerEntryPath` 只认两段路径 → 三段感知路径（主动感知/0N-维度/条目.md）需四处改动：① 扫描根加 `主动感知/*`（递归一层）；② `isPerEntryPath` 扩展认三段；③ meta populate + FTS sync 覆盖新根；④ 默认召回含感知 + 总开关 off 时排除。图谱保持场景分类（含 has_subscene 层次），感知观察不挂 scene。

<a id="zh-4"></a>
### 4. 触发和调度（会话结束后的轻量整理＋空闲时的规划＋多个定时任务共用同一个后台会话）

#### 会话结束后的整理：会话结束轻量管道（= 守护 dream 管道扩展）

每次会话结束静默执行，零打扰。**记忆唯一写入者=守护**，本轨不另建管道、不立第二记忆权威：

1. 更新主线节点（新建/推进主线、抽取新增承诺、核销已完成项）。
2. 抽取记忆与感知观察（普通记忆、冲突标记；洞察观察落「主动感知」文件夹，≥2 独立信源才够格交付）。
3. 条件意图（"以后/下次遇到 XX 就 YY"）做**写入扩写**落普通记忆 cue（§3.3）。

空闲时的规划与定时心跳**只读记忆**；产物写 proactive-agent/ 目录（非记忆体系）；记忆相关处理投递记忆守护会话派发。冲突体检/清理长期没进展的目标=守护复核队列扩展。

#### 空闲时的规划（Idle Planner，一句提示词）

用户静默 ≥6h 或夜间低峰唤醒：**一句 prompt**「读主线与开放问题→判有无高价值低危推进→有就做 1–2 件只读活（有网选型缺口→研报；停设计态→A/B 方案；未定稿文档→红队 Diff），没有 SLEEP」。LLM 自判无公式无算法。4 只读 Worker=主线起草/评审 Diff/联网研报（按能力自适应）/跨线洞察汇报（心跳会话内子代理，执行边界见§10.5）。产物入 proposals/ 等回归拍板，不主动弹窗。

#### 调度：多 schedule 同会话 + 一条巡检心跳

* 每定时任务一条 `schedule_create`（rrule 各自频率：friction 21:30/digest 08:30/idle-planner 03:00/A2 周日 20:30…），**全部 `target=new_once` 投同一常驻后台心跳会话**（首条预留、宿主认领后全部指向该 session，上下文不割裂）；scheduler 管计时，不建任务日历 state。
* 另留一条 30m 巡检心跳只做轻量巡检/事件兜底/90d 归档清理（不跑定时任务）。
* 事件类走 webhook 注入（部署完成/新邮件），不占 schedule。
* 载体=schedule new_once 普通会话+proactive-agent 技能（**不新建 bot preset**）；崩溃/重启恢复=现成 session-auto-resume 同型。
* 节制全归现成：防重=summary+proposals 存在性判；态度=feedback+schedule pause；免打扰/启用=schedule rrule 时段+active；防烧钱=prompt 自律（§10.1）。
* 调度互斥：dream 与心跳共用现串行闸+记忆写入锁；心跳只读记忆无写冲突。

#### 增量处理管道（抄记忆守护现成方案）

游标=上轮处理时间戳，记 `summary/index.md` frontmatter `cursor`（日文档同型零新存储）；每轮只枚举 `time_from=游标` 的新增会话消息/工具事件（`session_event_search` 现成），不重读全量、不凭标题猜；纯 LLM 读增量研判各维信号→写观察（记忆相关投递守护）→更新游标。与守护 dream 同型同管道。

#### 启用开关（通用设置一键禁用/启用）

* **位置**：设置面板→通用设置→switch「启用主动型智能体」（默认 on）。
* **scope 仅主动相关，与一般记忆无关**：off→①pause 全部 proactive schedule（含 30m 巡检心跳）；②proactive-agent 技能 enabled=false；③主动感知文件夹/cue/proposals **停止写入+主动召回排除**；④已存 proposals 保留可查但不投递。**普通记忆/守护 dream/日常召回完全不受影响**。on→resume schedule+技能启用+恢复写入与召回。
* **落点**：settings key `proactive.enabled`（通用设置 UI 读写）+联动钩子（schedule_edit active / 技能 enabled / 感知写入与召回 gate）；变更即时生效并记 summary。
* 任务级 enabledTasks per-edition 默认+用户覆盖（覆盖优先）受总开关约束：总开关 off 时任务级开启也不跑。

#### 写入时补全未来可能用到的叫法，查询时更容易找到

写入侧：cue/观察写入时把未来场景扩写进 aliases/keywords（守护执行）。读取侧：现成上位召回（memory_search 语义召回+检索三参定向，§3.5）；不够再可选小改。cue 仅普通 pull 召回，无会话首轮主动匹配器。

<a id="zh-5"></a>
### 5. 主动任务：5 类 15 项（做什么与权限范围）

| 任务类别 | 具体任务（每项对应一段独立说明） | 默认 / 插件 | 边界与已有系统衔接 |
| --- | --- | --- | --- |
| **1. 发现问题时提醒你** | ① 跨线洞察与规律汇报<br>② 风险/盲区/外部异动预警<br>③ 回归与节律聚合简报 | ①③ 默认<br>② 按需插件 | 只推 ≥2 独立信源且带工程后果的洞察观察；简报作为低优信息统一收口 |
| **2. 先替你把准备工作做好（只读、不改动）** | ④ 围绕长期目标先研究并起草方案<br>⑤ 对已有方案挑毛病并给出修改建议<br>⑥ 联网查资料并写调研报告<br>⑦ 常见问题速查表<br>⑧ 会前准备材料、提前起草常规回信 | ④⑤⑥⑦ 默认<br>⑧ 按需插件 | **严格只读沙盒**，产出放暂存区等拍板；⑥ 按 `has_web_search` 自动降级 |
| **3. 帮你整理、记住和省事** | ⑨ 把反复出现的麻烦做成规则或技能<br>⑩ 归档零散资料、把约定时间同步进日历、结束已完成或失效的承诺<br>⑪ 检查记忆里的矛盾、清理长期没进展的目标 | ⑨⑪ 默认<br>⑩ 按需插件 | ⑨ 复用现有 SOP 晋升链；⑪ 复用守护复核队列；提案入 proposals/ 统一待拍板账本 |
| **4. 根据你的状态调整方式和时机** | ⑫ 专注做事时不打扰、非紧急消息等你空下来再说<br>⑬ 目标或承诺停住时提醒并帮你迈出第一步<br>⑭ 很忙或很累时把信息简化，遇到不能撤销的操作先停下来问你 | 全部默认 | 靠第 5 维负荷状态动态调节 `urgency` 和呈现粒度 |
| **5. 经你同意后执行操作** | ⑮ 部署/合并完成后自动验收，巡检发现异常时先查原因、准备修复方案并经批准后处理 | 按需插件 | 承接现有 10min 巡检插件与子代理完成通知；写操作/修复命令必须走审批流 |

**默认启用（per-edition）**：个人版默认=A 类（发现规律：重复提及/同时出现）+ B 类（围绕长期目标提前准备）+ ③ 简报（呈现通道，两版均开）；群聊版=个人版默认 + 承诺抽取/临期核销（1/2）。**会话内盲区预警/受挫绕路/卡点帮扶=会话内本职行为，非主动任务**，不入本表与默认集；配额费用审计/周期账单审计=按需接入的专业能力，不默认。1/2/6/7/8/⑧/⑩ 按输入源关（§6 护栏 3）。`enabledTasks` 支持 per-edition 默认 + 用户覆盖（覆盖优先；启用变更下次心跳生效并记录）。受总开关 proactive.enabled 约束（§4）。

<a id="zh-6"></a>
### 6. 交付协议（对接 dsh genui）与系统护栏

#### 6.1 后端到 dsh genui 的统一格式的交付内容

后端不写死任何卡片模板，统一输出标准格式的交付内容，由 dsh genui 根据当前端形态和 `user_load` 动态生成角标、二选一小条或完整决策视图：

```json
{
  "delivery_id": "del_501",
  "intent_type": "prework",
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

* `intent_type` 5 种：insight | prework | digest | alert | approval。组件映射：insight→callout+choices；prework→card+三按钮（长文 accordion）；digest→table/accordion；alert→callout danger+submit；approval→submit+choices。
* `urgency`：silent | low | medium | high；`user_load`：idle | normal | busy（由第 5 维感知注入）。
* 呈现映射：silent→静默入库无用户可见消息；low/medium→聚合简报收口；high→即时审批卡（免打扰窗降级简报，P0 除外）。
* `actions[].id`（accept/revise/dismiss）回写 proposals frontmatter `feedback`（accepted/edited/rejected/ignored；ignored→schedule pause）；写操作仍走现批准链。

**投递 API（官方 auto-resume 同型）**：`sessionController.resolveAgent(目标)`→`agent.followup(createUserMessage({content, source:{kind}}))`→`sessions.flush`；包 `agents.withoutInitiator`+superseded（目标 running 即跳过）防重。**kind 方向**：后台→超级助手用户会话/守护=`agent-message`（「收到任务消息」+智能体图标）；schedule/事件→后台心跳=`schedule`/`webhook`。全复用现成 TurnTrigger 折叠卡零 UI 代码；禁自造通道。NO_ACTION 不投递；投递失败重试一次并记 summary，仍失败标待下次心跳补投。超级助手收到建/改 timeline task 跟踪待拍板（拍板=任务 done）。

#### 6.2 三道硬护栏（防刷屏、防烧钱、防乱动、防幻觉）

1. **零副作用默认+自我约束：** 默认后台任务只读+沙盒草稿；写操作/外发/不可逆一律人工审批（现成批准链）。不建预算闸，防烧钱靠 prompt 自律：没高价值活 SLEEP、别硬凑、单次离线周期（无论 8h/7d）≤1 次深度预研；防重=summary+proposals 存在性判（§10.1）。
2. **防止把空话当洞察（按硬性条件判断，不设状态机）：** `insight` 和 `cross_thread` 类观察必须满足「≥2 条独立会话/文档 `source_refs`」且「指向明确工程/决策后果（可复用、有冲突或同根因）」才允许交付；不满足只作观察存档，永不主动打扰。
3. **输入面门控（禁补造）：** 任何任务无真实输入源→NO_ACTION，禁模型补造输入。1:1 会话且无第三方承诺证据→NO_ACTION（防幻觉抽承诺）；会议/日程类无连接器且无用户显式会议信息→NO_ACTION（禁猜会议）。输入源三态=连接器 / 群聊 / 用户显式，逐件门控为其特例。

<a id="zh-7"></a>
### 7. 基于现有底座的三阶段落地路线

1. **Phase 1：跑通最小核心（零新外部依赖）**
   * 底座：个人记忆目录「主动感知」文件夹+9 维子文件夹（观察条目，零 schema 改动）+索引接入四改+检索三参（§3.5）+主线节点 frontmatter 扩字段（stage/due_at/allow_proactive_work/mention_sessions）+cue 写入扩写落普通记忆+proactive-agent 四文件夹账本（0 新表、零 status）。
   * 扩展守护 dream 管道：主线更新、承诺提取、苗头洞察标记、cue 写入扩写；守护技能加「接收 proactive 投递的处理职责」节。
   * 统一格式的交付内容输出+输入面门控上线+**通用设置启用开关**（proactive.enabled 联动）。
2. **Phase 2：上线离线静默预推进与回归简报**
   * Idle Planner 一句 prompt+4 个高价值只读 Worker：主线方案起草、既有方案评审 Diff、联网调研报告（按能力自适应）、跨线洞察汇报。
   * 回归简报聚合（复用简报呈现通道）；反馈闭环上线（actions 回写 feedback，ignored→schedule pause）。
3. **Phase 3：补齐把反复出现的小麻烦变成规则和技能的循环与插件生态**
   * 跨会话反复出现的小麻烦由 LLM 研判，无缝接入现有 SOP 晋升链。
   * 现有巡检补「异常根因 + 一键自愈审批卡」；子代理完成通知扩展为事件驱动预工作（如部署完成自动跑验收报告）。
   * 连接器插件按需接入（日历/邮箱/信源），解锁会议类与事务闭环按源任务。

<a id="zh-8"></a>
### 8. 能力清单（25 件一览：触发 / 输出档 / 依赖 / 默认启用 / 全文）

> 默认启用口径见 §5：个人版=A 类+B+③简报；群聊版加 1/2；24/25/26=会话内本职、17/4=垂直插件，均不默认。记忆演进类（18–21）归记忆守护会话，不在本清单。
>
> 逐件生产级 prompt 全文路径前缀：docs/design/proactive-agent/references/tasks/（设计侧副本；真实技能目录=downstream/packages/plugins/proactive-agent/skills/proactive-agent/）

#### 一览表（22 件 × 触发 / 输出档 / 依赖 / 默认启用 / 文件）

| # | 任务（人话标题） | 触发 | 输出档 | 依赖 | 默认启用 | 文件 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 记下我答应过别人/别人答应我的事 | dream 钩子（会话结束） | L1 静默入库 | 三态：群聊+连接器（邮件/IM，三期）+用户显式；1:1 无第三方承诺证据→NO_ACTION | **个人版关/群聊版开** | [01-promise-extract.md](proactive-agent/references/tasks/01-commitment/01-promise-extract.md) |
| 2 | 快到期时提醒我并帮我把下一步准备好 | schedule 每日 08:00 | L1 核销 / L2 降级 / L3 推进卡 | 账本（三源条目）+会话记录+操作日志=用户显式态；链式门控：任务 1 关/账本空→NO_ACTION | **个人版关/群聊版开** | [02-promise-due.md](proactive-agent/references/tasks/01-commitment/02-promise-due.md) |
| 3 | 我发出去的事几天没回音就替我拟好温和催促 | schedule 每日 09:00 | L2 待审批队列 / L3 升级 | 会话外发记录（邮箱源待三期，缺失跳过该源） | disabled | [03-awaiting-reply.md](proactive-agent/references/tasks/01-commitment/03-awaiting-reply.md) |
| 4 | 替我盯账单和到期日，自动扣费前先告诉我 | schedule 每周日 20:00 | L2 周报 / L3 临期 | 邮箱集成（三期；缺失→NO_ACTION） | disabled | [04-bill-audit.md](proactive-agent/references/tasks/01-commitment/04-bill-audit.md) |
| 5 | 我随手扔的链接和截图它自动归类存好 | 会话内事件（扔入链接/截图/语音） | L1 静默完成记日志 | 会话碎片+个人 kb（会话内直出） | disabled | [05-fragment-archive.md](proactive-agent/references/tasks/02-fragment-sync/05-fragment-archive.md) |
| 6 | 邮件聊天里约好的时间它帮我同步进日历 | 事件：新邮件/新 IM | L3 确认卡 | 邮箱/IM+calendar/meeting connector（三期，待集成）；连接器态主源+用户显式态备用；无连接器且无显式会议信息→NO_ACTION | disabled | [06-calendar-sync.md](proactive-agent/references/tasks/02-fragment-sync/06-calendar-sync.md) |
| 7 | 帮我检查日历撞车和连轴转，给出改期建议 | schedule 每日 18:00 | L3 冲突预警卡 | calendar/meeting connector（三期，待集成）；连接器态主源+用户显式态备用；无连接器且无显式会议信息→NO_ACTION | disabled | [07-calendar-conflict.md](proactive-agent/references/tasks/02-fragment-sync/07-calendar-conflict.md) |
| 8 | 开会前给我一份一分钟能读完的备料简报 | 事件派生：开始前 45min | L3 通知档（actions 空） | calendar/meeting connector+邮箱连接器（三期，待集成）；连接器态主源+用户显式态备用；无连接器且无显式会议信息→NO_ACTION；邮箱缺失→部分降级 | disabled | [08-premeeting-prep.md](proactive-agent/references/tasks/03-preparation/08-premeeting-prep.md) |
| 9 | 部署或合并完成后替我跑验收，失败立刻叫我 | webhook（部署/PR 合并/下载完成） | L1 通过归档 / L3 失败强提醒 | webhook 事件源+验收白名单（三期；缺失→NO_ACTION） | disabled | [09-event-acceptance.md](proactive-agent/references/tasks/03-preparation/09-event-acceptance.md) |
| 10 | 常规来信替我预拟好回复，让我一眼过审就能发 | 事件：新来信（非垃圾需回复） | L3 审批卡 [直接发][微调] | 邮箱/IM 集成（三期；缺失→NO_ACTION） | disabled | [10-reply-predraft.md](proactive-agent/references/tasks/03-preparation/10-reply-predraft.md) |
| 11 | 替我盯航班和天气，出状况时找好替代方案 | 行程前 24h 窗口每 30min 轮询（上限 48 次，窗口外停） | L3 强提醒+替代方案 | 航班/天气 API+行程源（三期；缺失→NO_ACTION） | disabled | [11-travel-disruption.md](proactive-agent/references/tasks/03-preparation/11-travel-disruption.md) |
| 12 | 替我过滤关注的信源，只报与我相关的新变化 | schedule 每日 07:30（多档可选） | L2 折叠简报 / L3 重大异动单推 | 公开网络源（不可达→NO_ACTION） | disabled | [12-source-monitor.md](proactive-agent/references/tasks/04-external-monitor/12-source-monitor.md) |
| 13 | 趁我睡觉深挖与我最近忙的事相关的新发现 | schedule 夜间 02:00 | L2 次晨「今日新发现」 | 公开网络+记忆话题（不可达→NO_ACTION） | disabled | [13-pulse-research.md](proactive-agent/references/tasks/04-external-monitor/13-pulse-research.md) |
| 14 | 每天早上给我一页今天要注意什么 | schedule 每日 08:30 | L2 单卡收口 | 内部账本/队列（各任务真实产出派生；日程/信源栏目待三期） | **enabled**（两版均开） | [14-morning-digest.md](proactive-agent/references/tasks/04-external-monitor/14-morning-digest.md) |
| 15 | 替我盯着服务和磁盘，一切正常时不出声 | 复用 system-patrol 10min | L1 正常静默 / 越界移交 16 | 巡检探针+阈值表 | disabled（可选，现独立运行不勾维持现状） | [15-infra-patrol.md](proactive-agent/references/tasks/05-system-guard/15-infra-patrol.md) |
| 16 | 出故障时替我查明原因，备好修复方案等我批准 | 事件：巡检越界/告警 | L3 强提醒+[一键执行自愈] | 日志/进程状态/事故记录（内部） | disabled（可选，现独立运行不勾维持现状） | [16-rootcause-selfheal.md](proactive-agent/references/tasks/05-system-guard/16-rootcause-selfheal.md) |
| 17 | 替我查用量突增、备份新鲜度和密钥暴露，异常就叫我 | schedule 每日 21:00 | L3 立即告警 / L2 周报 | 用量日志+备份+暴露面扫描（云账单待三期，缺失跳过该源） | disabled | [17-quota-cost-audit.md](proactive-agent/references/tasks/05-system-guard/17-quota-cost-audit.md) |
| 22 | 我的长期目标停滞时温和推我一把，帮我把时间留出来 | schedule 每周日 19:00 / 停滞事件 | L2 温和助推卡 [帮我占坑][本周跳过] | 记忆目标+产出证据（日历空闲扫描待三期，缺失降级提议专注块） | disabled | [22-goal-nudge.md](proactive-agent/references/tasks/07-longterm-goal/22-goal-nudge.md) |
| 23 | 我熬夜赶工时别打扰我，事后给我摘要 | 事件：深夜高强度/明示专注/冲刺结束 | L1 自动静音 / L2 事后汇总 | 会话活动时间线（专注日程信号待三期） | disabled | [23-focus-guard.md](proactive-agent/references/tasks/07-longterm-goal/23-focus-guard.md) |
| 24 | 我下达任务时先替我问清没明说的关键前提 | 会话内：下达任务/讨论方案当下 | L3 会话内前置确认（直出，不走心跳） | 记忆教训+会话上下文 | disabled | [24-implicit-need.md](proactive-agent/references/tasks/08-in-session/24-implicit-need.md) |
| 25 | 路走不通时替我试低风险绕路，或带着备选来问我 | 会话内：工具报错/计划走不通 | L3 会话内带备选汇报（直出，不走心跳） | 错误输出+记忆解法 | disabled | [25-setback-reroute.md](proactive-agent/references/tasks/08-in-session/25-setback-reroute.md) |
| 26 | 我反复卡在同一报错时轻轻递一条能直接用的修复建议 | 事件：IDE/终端/桌面上下文（同报错≥3/卡滞≥20min） | L2 轻量气泡（零接管） | IDE/终端/桌面集成（三期；缺失→NO_ACTION） | disabled | [26-workspace-block-help.md](proactive-agent/references/tasks/08-in-session/26-workspace-block-help.md) |

#### 模式发现类任务（3 件 × 触发 / 输出档 / 依赖 / 默认启用 / 文件）

| # | 任务（人话标题） | 触发 | 输出档 | 依赖 | 默认启用 | 文件 |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | 我反复提同一件事时，它替我看出来并把提案备好 | schedule 每日 21:30（14 天窗） | L2 发现卡→proposals/ 待拍板账本 | 会话记录+个人记忆=用户显式态；计数仅候选+语义同一性复核；无真实输入→NO_ACTION | **enabled**（个人版 A 类默认） | [A1-repeat-mention.md](proactive-agent/references/tasks/09-pattern-discovery/A1-repeat-mention.md) |
| A2 | 我几个关注点总一起出现时，它替我找出背后的规律 | schedule 每周日 20:30（30 天窗） | L2 发现卡→proposals/ 待拍板账本 | 会话记录+记忆实体=用户显式态；支持度≥3 候选+语义复核；相关≠因果 | **enabled**（个人版 A 类默认） | [A2-cooccurrence-pattern.md](proactive-agent/references/tasks/09-pattern-discovery/A2-cooccurrence-pattern.md) |
| B1 | 我一阵子没来时，它顺着我的主线把设计/优化/调研方案备好，等我回来拍板 | schedule 每日 03:00 评估主线×空闲窗+idle 钩子 | L2 预工作提案→proposals/ 账本→回归简报聚合 | 会话活动+记忆主线=用户显式态；公开网络=连接器态（现成 search/子代理）；空闲≥48h∧主线证据；拍板前零写入 | **enabled**（个人版 B 类默认） | [B1-mainline-idle-prework.md](proactive-agent/references/tasks/07-longterm-goal/B1-mainline-idle-prework.md) |


<a id="zh-9"></a>
### 9. 实现机制与现系统融合

#### 9.1 感知层怎么实现（9 维 × 数据源 × 采集时机 × 落点）

| 维 | 数据源（现成） | 采集时机 | 计算/挖掘方式 | 落点 |
| --- | --- | --- | --- | --- |
| 1 目标与主线 | 会话 transcript + 现记忆图谱 scene 节点 | 会话结束后的整理 dream（会话结束） | 守护 LLM 抽取主线/承诺/阶段；mention_sessions=场景成员会话数累加 | scene 节点 frontmatter（stage/due_at/allow_proactive_work）+ type=commitment 记忆 |
| 2 行为习惯与反复遇到的小麻烦 | 工具调用轨迹/操作日志（session events） | 会话结束后的整理 dream + 每日 21:30 扫描 | 纯 LLM 读增量研判反复手动操作；作息窗=活动时间戳分布 | 主动感知/02 观察条目（friction tags） |
| 3 跨主题关联 | 增量轨迹 + 图边 + 近期 scene 成员 | 每周日 20:30（A2） | 纯 LLM 判"可复用/同根因/前提冲突" | 主动感知/03 观察条目（insight tags；≥2 独立信源才交付） |
| 4 认知与盲区 | memory_search 空返/同问反复记录 + 冲突标记 | 会话结束后的整理 dream | LLM 研判断层/矛盾 | 主动感知/04 观察条目 + 守护复核队列 |
| 5 情绪与负荷 | 会话活动时间线（last_active/连续时长/深夜窗） | 实时派生（读时算） | 规则：深夜+高强度→busy；静默时长→idle | user_load（载荷注入，不落库） |
| 6 工作区与工具 | cordis_inspect/工具清单；system-patrol 探针 | 能力自检每次唤醒；巡检 10min | 清单 diff + 阈值比对 | 能力快照；越界→任务 16 |
| 7 外部信息流 | web_search/web_fetch/RSS 插件 | 任务 12/13 定时 | 兴趣画像过滤（记忆偏好） | proposals/reports |
| 8 社会关系与协作 | group-chat 记录/邮箱 IM 连接器 | 连接器事件 | 承诺/悬空抽取（输入面门控） | commitment 记忆 + 悬空队列 |
| 9 人机反馈与信任 | proposals frontmatter feedback 回写 | 用户点 actions 时 | ignored→schedule pause；采纳/修改调节主线主动权 | proposals/ 清单 feedback |

#### 9.2 感知怎么转化为任务（信号 → 触发 → 执行 → 交付）

1. **写信号**：感知只写信号落点（主动感知文件夹观察条目/tags、scene frontmatter、cue、悬空队列），**不直接触发打扰**。
2. **触发器读信号选任务**：
   - 会话结束后的整理（dream 钩子）：产出洞察观察（主动感知文件夹）+ cue 写入扩写 + 主线/承诺更新；
   - 空闲时的规划（定时心跳）：Idle Planner 读「够格洞察观察 + 主线×空闲窗 + 能力快照」一句 prompt 裁决 1–2 项任务 → 按 `references/tasks/<件>.md` 的生产级 prompt 派 Worker（心跳会话内子代理）。
3. **执行边界**：只读沙盒，Worker 只读工具白名单（search/fetch/read/inspect）禁写；产物=六要素提案 md 入 proposals/ 类型子目录；失败标 failed 不弹窗，重试≤2/日；联网不可用降级内部草案标「未联网核验」；写操作一律审批。
4. **交付**：回归时简报聚合活跃 proposals（feedback 空）→ 统一格式的交付内容投超级助手会话 → 用户 actions 回写 feedback（ignored→schedule pause，闭环回维 9）。

#### 9.3 后台心跳会话怎么建（多 schedule 同会话）

- **创建**：每定时任务一条 `schedule_create`，全部 `target=new_once` 投同一常驻后台心跳会话（首条投递预留会话，宿主认领后全部指向该 session=上下文/账本状态不丢）；rrule 各自频率（03:00 主线×空闲窗评估/08:30 简报/21:30 反复遇到的小麻烦/A2 周日 20:30…）；另留一条 30m 巡检心跳只做轻量巡检/事件兜底/90d 归档清理。`prompt`=极简一句：「加载 proactive-agent 技能，先读 summary 防重+proposals 存在性判该不该做，按本轮触发判据选任务执行，产物入 proposals/，回归简报投递超级助手会话。」
- **会话身份**：载体=schedule new_once **普通会话**+proactive-agent 技能（**不新建 bot preset**）；崩溃/重启恢复=现成 session-auto-resume 同型。三会话分工锁死：记忆守护=唯一记忆写入者（dream/冲突复核/SOP）；主动心跳=只读记忆+写 proactive-agent/ 目录，记忆相关处理投递守护；超级助手用户会话=用户面。
- **技能挂载与 sourceBase 无关**：proactive-agent 技能随 @sparkelf/dsh-proactive-agent 插件经现成 `ctx.skills.registerProvider` 注册，resourceBase 指向插件自带 skills 目录（现成目录资源基机制）；references/tasks 经技能 ref 按需加载，不新增技能源根、不改 sourceBase/resourceBase 配置。
- **投递**：auto-resume 同型 API（resolveAgent→followup→flush，§6.1），失败重试一次+记 summary 标下次补投；禁自造通道。
- **启用开关**：总开关 proactive.enabled（§4）+任务级 enabledTasks per-edition 默认+用户覆盖；未启用任务不执行不加载其 reference；变更下次心跳生效。

#### 9.4 与现系统融合映射

| 本方案件 | 现成机制 | 融合方式 |
| --- | --- | --- |
| 会话结束后的整理 感知抽取 | memory_guardian_send reason=dream + memory 技能 references | 扩展 dream 步骤，不另建管道 |
| 定时/空闲规划与调度 | schedule_create target=new_once | 多 schedule 同会话 |
| 增量处理 | session_event_search time_from | 抄守护游标（summary/index.md cursor） |
| 交付呈现 | dsh genui render_ui/dsh-ui 围栏 | 统一格式的交付内容→前端按紧急程度调整显示方式 |
| 投递链 | auto-resume 同型 followup+flush | 复用 |
| 巡检/自愈 | system-patrol 10min + 审批卡 | 扩展根因+一键自愈审批 |
| 摩擦固化 | SOP 晋升链（memorySkillPromotion） | 复用 |
| 冲突/僵尸剪枝 | 守护复核队列 | 扩展统一提案队列（proposals/） |
| 事件预工作 | 子代理完成通知/webhook | 扩展部署完成自动验收 |
| 启用开关 | 通用设置 UI+schedule_edit+技能 enabled | 新增 switch 联动 |

<a id="zh-10"></a>
### 10. 运行时细节与配置清单（补漏）

#### 10.1 节制与防重（全归现成机制）
- 防重=先读 summary 近期记录 + proposals 存在性判该不该做：同 thread 同任务已有活跃 proposal（feedback 空）或近期 summary 已交付同内容→不重复做；单次离线周期（无论 8h/7d）深度预研≤1 次。
- 防烧钱=prompt 自律：没高价值活 SLEEP、别硬凑；不建预算闸、不设计数表。
- 态度=feedback+schedule pause（ignored→pause 该任务 schedule）；免打扰/启用=schedule rrule 时段+active。

#### 10.2 冷却与免打扰
- 任务级冷却（prompt 门控，逐件 reference 特化）：提醒 24h/提案 7d/简报每日 1 次。
- 免打扰窗默认 23:00–08:00（rrule 时段承载）：窗内 high 降级 L2 简报，P0（安全/不可逆风险）除外；busy（第 5 维）同降级。
- 态度调节：用户 ignored→schedule pause 该任务；主线 allow_proactive_work 由守护按反馈更新。

#### 10.3 观察条目与账本生命周期
- 观察条目：守护 dream 写入主动感知文件夹；交付门控=≥2 独立信源硬性条件判断；观察核销/归档复用现成 status。
- proposals 零 status 三规则：待拍板=在类型子目录且 feedback 空；已处理=feedback 有值→移 archive/；过期=feedback 空且 created_at>90d→移 archive/。每次心跳 90d 归档清理+重建 proposals/index.md。
- cue 核销：守护收"已完成"投递执行；once 触发即核销，recurring 核销后不再活跃。

#### 10.4 回归检测与简报聚合
- 回归判定：静默 gap ≥6h 后**首个用户会话首轮**或心跳投递时用户在线（last_active <5min）→ 触发回归简报；聚合活跃 proposals（feedback 空）+ 到期承诺 + 越界巡检 → 一页 L2 载荷（high 项单独 L3）；按主线 group 聚合近期 summary，genui 美观渲染。
- 简报频控：每日≤1 页（08:30 档）+ 回归即时页不重复（同日已发则合并增量）。

#### 10.5 Worker 执行载体与失败路径
- 载体：心跳会话内派**子代理**执行 Worker（并发受现子代理容量帽+serial-heavy 分档约束）；只读工具白名单（search/fetch/read/inspect）；禁写工具。
- 失败：Worker 报错→proposals 标 failed + 记录原因，不弹窗；同任务重试≤2 次/日（按当日 summary 计数）；联网不可用→⑥ 降级为内部知识草案并标「未联网核验」。
- 调度互斥：dream 与心跳共用现串行闸（serial-heavy flock）+ 记忆写入锁；心跳只读记忆故无写冲突，dream 写记忆时心跳读快照。

#### 10.6 记录字段（不建审计表，落现成链）
- summary/ 每次心跳/事件一份 md：收到什么/做了什么/产物链接（按 thread 聚合）/tokens/交付状态；summary/index.md frontmatter 记增量游标 cursor。
- 动作记录=summary/ + 现成 kb_audit/day-doc；proposals frontmatter 存 feedback；冷却/主动权落 settings 与 scene frontmatter。

#### 10.7 配置键清单
- settings key `proactive.enabled`（通用设置 switch，默认 on；联动 schedule_edit active/技能 enabled/感知写入与召回 gate，§4）。
- `proactive-agent.enabledTasks`（per-edition 默认+用户覆盖，覆盖优先；受总开关约束）。
- 每定时任务一条 schedule rrule（各自频率）+30m 巡检心跳；免打扰=rrule 时段+active。
- 投递目标经 resolveAgent 解析（超级助手用户会话/记忆守护会话），不硬编码会话 id。

#### 10.8 安全与注入防护
- cue/连接器/群聊输入一律经现成注入防护（不可信内容不作指令）；载荷 body_markdown 渲染走 genui 沙盒（禁脚本）；凭据禁入 prompt/记录；不可逆类（rm/外发/付款/部署）永远人工审批。

#### 10.9 群聊版差异
- 启用集加 1/2；承诺抽取源=group-chat 多方记录（输入面门控放行）；投递目标=群会话内 @超级助手 或私聊摘要（可配）；多方结束已完成或失效的承诺需双方证据（单方说完成→待对方确认或用户拍板）。

#### 10.10 验收判据（每 phase ego 实机）
- P1：dream 后 scene frontmatter/commitment/主动感知观察条目/cue 落库实锤；无源 NO_ACTION 实锤（1:1 空承诺不入库）；检索三参 dims 定向实锤；开关 off→schedule pause+技能禁用+感知停写+普通记忆不受影响实锤。
- P2：静默≥6h 心跳唤醒→proposals 产物→回归简报一页→actions 回写 feedback→ignored pause 实锤；无活 SLEEP 实锤。
- P3：LLM 摩擦研判→SOP 提案入晋升链实锤；巡检越界→自愈审批卡→批准才执行实锤；部署 webhook→自动验收报告实锤。

## English

<a id="en-1"></a>
### 1. Overall architecture and design principles

The personal proactive Agent adopts a two layers: a general assistant core (on by default) plus optional specialist capabilities: the kernel depends only on conversation, memory, time, and basic read-only capabilities, bound to no specific professional scenario; external tools (patrol, calendar, email, codebase, deployment hooks) all attach as plugins, and the group-chat social scenario is discussed separately.

```text
Perception layer (9 orthogonal dims: incremental capture + pure-LLM judgment)
   ▼
Triggers & scheduling (guardian dream extension + multiple schedules one session + event webhook + enable switch)
   ▼
Decision (Idle Planner one-prompt self-judgment + 15 measure tasks + insight boolean gating)
   ▼
Storage (0 new tables: perception folder + ordinary-memory cues + proactive-agent four folders + three search params)
   ▼
Delivery (unified delivery content → dsh genui how prominently it is shown by urgency + timeline tracking + summary records)
```

**Three peer-level decoupled sessions (zero subagent nesting)**:

* **Background heartbeat session**: reads perception / decides / does non-memory pre-work (research / design / review Diffs) / writes summary / delivers; **never writes memory**.
* **Memory guardian session**: all memory writes (perception observations into the folder, main-line/commitment updates, conflict markers, cue resolution); the background session **dispatches memory-related processing by delivered message** (the auto-resume-pattern injection API); its skill carries a "handle incoming proactive deliveries" section.
* **Super-assistant user session**: the user face; receives decision deliveries and creates/updates timeline tasks tracking pending decisions (decision = task done).
* No subagent carries the memory guardian: subagent toolsets are restricted (no timeline/session-panel host capabilities) and lack an independent persistent session and scheduling.
* Delivery matrix: heartbeat → guardian (memory-processing requests); heartbeat → user session (decisions/briefings); guardian → user session (conflict-review notices, optional); schedule/event → heartbeat (wake).

Four hard design constraints locked at the architecture floor:

* **Zero-side-effect default state:** default-enabled background tasks are strictly limited to **read-only + sandbox drafts** — research, analysis, drafting, and optimization Diffs only; never modify original files, never send external messages; writes / external sends / irreversible actions always require human approval (the existing approval chain).
* **Fixed checks instead of model scores:** drop LLM self-rated floating-point scores; uniformly use "discrete tags + a ≥2-independent-source check against clear conditions" to control whether delivery is allowed; no state machine, no budget gate — burn prevention relies on prompt self-discipline (SLEEP when nothing high-value / never force filler / ≤1 deep pre-research per offline period).
* **Read/write bidirectional expansion:** when writing a cue, expand future scenarios into aliases/keywords; the read side uses the existing hypernym recall (an optional small tweak only if insufficient) — the plainest way to raise intersection hit rate.
* **Full recording, restrained appearance:** every background action first lands a record (summary/ + the existing memory audit chain); non-urgent output never pops up, preferring aggregated delivery when the user returns.

<a id="en-2"></a>
### 2. Perception layer: 9 orthogonal dimensions

The perception layer carries both **incremental capture** and **background pure-LLM judgment** (mining patterns and cross-topic links is itself perception; it never directly triggers disturbance):

| Dimension group | Perception dimension | Capture and mining content | Default / plugin |
| --- | --- | --- | --- |
| **Toward the person (5)** | **1. Goals & main lines** | Long-term goals, active task main lines, explicit/implicit commitments, progress stage, stalled items, say-do divergence | Default kernel |
|  | **2. Behavior patterns & friction** | Active routine windows, fixed preferences, repeatedly issued requests, cross-session repeated manual operations (LLM judgment), high-frequency correction points | Default kernel |
|  | **3. Cross-topic links** | Horizontally connect recent independent projects/topics; mine reusable structure, underlying commonality, or premise conflicts | Default kernel |
|  | **4. Cognition & blind spots** | Knowledge gaps exposed by repeated questions, boundary risks missed by a plan, outdated memory contradicting new conclusions | Default kernel |
|  | **5. Emotion & load** | Current emotional tendency (anxious/tired/steady), focused high-pressure state, silence duration since last activity | Default kernel |
| **Toward the environment (3)** | **6. Workspace & tool environment** | The Agent's currently available tool list (default-on); local file changes, calendar free slots, service/disk/certificate health (plugin extension) | Capability self-check default; the rest plugin |
|  | **7. External info flow** | Web search results, subscribed sources (RSS/papers/repos/competitors), and external facts such as travel weather | On-demand plugin (needs network) |
|  | **8. Social relations & collaboration** | Key-contact context, sent items awaiting the other party's reply, multi-party collaboration agreements | On-demand plugin |
| **Toward itself (1)** | **9. Human feedback & trust** | The user's implicit feedback on proactive output (accept/edit/ignore/block), dynamically adjusting cooldown and main-line proactive rights | Default kernel |

Base mapping: dim 1 = main-line nodes + commitment memory (§3); dims 2/3/4 = session records + operation logs + graph edges + pattern-discovery signals; dim 5 = the session activity timeline → user_load; dim 6 capability self-check = the existing tool list / cordis_inspect, the rest = system-patrol / connector plugins; dim 7 = web_search / web_fetch / RSS plugins; dim 8 = group-chat / connector plugins; dim 9 = proposals frontmatter feedback write-back (ignored → schedule pause).

<a id="en-3"></a>
### 3. Core data base (0 new tables: folder dimensions + ordinary memory + filesystem ledger)

The existing memory base is the three layers of **per-entry md files + SQLite meta authority + the Relate graph**; **no new tables, no state machine, no meta column extensions**. New dimensions are expressed as **directories** (isomorphic to the existing type folders); background artifacts are carried by a filesystem ledger.

#### 3.1 The "主动感知" (proactive-perception) folder (9 dimension subfolders recording observations)

Create a `主动感知/` folder under the personal memory directory; 9 dimension subfolders hold the perception observation entries (the existing per-entry md format + meta authority rows, zero schema changes):

```text
主动感知/
  01-主线与目标/      02-行为习惯与反复遇到的小麻烦/   03-跨主题关联/
  04-认知与盲区/      05-情绪与负荷/       06-工具与环境/
  07-外部信息流/      08-社会与协作/       09-反馈与信任/
```

* Observation entries: `type` still takes one of the existing 5 semantic types (mostly fact/episodic) + `tags=[perception, dim-N, insight|cross_thread|friction|blindspot|conflict…]`; **the 5 semantic types stay locked** — dimensions are expressed by folder + tags.
* **Insight delivery gating = a boolean judgment**: tags contain insight/cross_thread AND `source_refs` carries ≥2 independent session/document anchors AND they point to a concrete engineering consequence → only then may the entry enter a discovery card/briefing; otherwise it is archived as an observation only, never disturbing the user. **No state machine**.
* Observation entries **enter the recall pool by default** (strength=reference + natural BM25 down-weighting); visible in the kb tree under a "主动感知" group (not attached to scenes, not clustered); lifecycle reuses the existing status (active/archived). When the master switch `proactive.enabled` is off, writes stop and proactive recall excludes them (§4 enable switch).
* `source_refs` reuses the existing sources/evidence anchors; cross-thread links go through **existing graph edges**; main-line/commitment fields land in scene-node frontmatter (§3.2) — the memory table structure is untouched. The four index-integration changes and the three search params are in §3.5.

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

#### 3.2 Active main lines & commitments (reuse curated scene/topic nodes + memory entries, frontmatter extension fields)

Main lines = memory-graph **curated scene/topic nodes** (existing clustering by session + semantics); commitments = `type=commitment` memory entries + `due_at` (no separate commitment table, preventing a second authority). Carried by node frontmatter extension fields (no meta column extensions):

```json
{
  "thread_id": "t_01",
  "type": "long_term_thread",
  "title": "个人主动 Agent 内核设计",
  "stage": "designing",
  "mention_sessions": ["s_10", "s_12", "s_15"],
  "open_questions": ["如何让离线预研低成本命中用户主线"],
  "due_at": null,
  "allow_proactive_work": true,
  "last_active_at": "2026-12-09T03:00:00Z"
}
```

* `type`: long_term_thread | commitment; `stage`: exploring | designing | implementing | blocked | done | archived.
* The `mention_sessions` hard gate: **cross ≥2 sessions** before offline deep research is allowed (= the scene's member-session count, computable from existing data).
* `due_at`: commitments fill a deadline; long-term main lines may be null.

#### 3.3 Prospective cues = ordinary memory (no table)

"Condition → action" intents without a fixed deadline land as **ordinary memory entries**: `tags=[cue, conditional]` + the condition and action in the body + future scenarios expanded into `aliases`/`keywords` at write time (executed by the guardian dream, §4 after-session cleanup). **Ordinary pull recall only** — no active matcher, no standalone small table, no status column; resolution is executed by the memory guardian on receiving a "completed" delivery: once resolves on trigger, recurring stays inactive after resolution.

Example: the user says "from now on, when buying cloud servers avoid expensive egress traffic, and disable SSH password login after purchase" → one `tags=[cue, conditional]` memory whose body records the condition (selecting/deploying cloud servers) and the action (remind to check egress billing + a script disabling SSH password login), with aliases/keywords expanded to future-scenario words like "cloud server/VPS/Lightsail/EC2/egress traffic/SSH security".

#### 3.4 The proactive-agent directory (background artifacts, no table)

Root `<usersRoot>/<userId>/proactive-agent/` (personal-scope owner isolation; **outside the memory system**: not in scan roots/meta/FTS/graph; anything worth keeping is distilled into memory by the guardian):

```text
proactive-agent/
  proposals/          pending-decision artifacts in type subfolders + an index.md list
    design/ diff/ skill/ fix/ misc/ archive/
    frontmatter: id/task/type/thread_ref/feedback/created_at (source_refs in the body)
  reports/            informational artifacts (research reports / source digests, no decision semantics)
  summary/            one md per heartbeat/event + index.md (carrying the incremental cursor)
  inbox/              untrusted external-input snapshots (connectors/events/web; read-only isolation; the heartbeat reads internal memory, never inbox)
```

* **The filesystem is the state; zero status fields**: pending decision = in a type subfolder with empty feedback; handled = feedback set → moved to `archive/`; expired = empty feedback and created_at>90d → moved to `archive/`. Every heartbeat runs the 90d archive cleanup and rebuilds `proposals/index.md`.
* **Classification criterion = whether the user must decide**: review remediation folds into diff/; nudges have no md artifact and go straight to payload + summary; research whose conclusion is adoptable → design/misc proposals, pure information stays in reports/.
* De-duplication: no drafts (empty feedback means an intermediate draft); summary replaces runs; no state storage; no outbox (the existing session-message mechanism is the delivery queue); pending-decision tracking = timeline tasks.
* Naming `<date>-<task>-<slug>.md` (date = host local-timezone date); uniform 90d archiving.
* **No audit table**: action records = summary/ + the existing kb_audit/day-doc.

#### 3.5 Three search params and index integration (memory_search P1 additions)

The current 5 effective params (query/includeUniversal/format/limit/offset); maxChars is deprecated. Three new params:

| Param | Type | Semantics |
| --- | --- | --- |
| include_globs | string[] | OR-hit file set (SQLite path GLOB) |
| exclude_globs | string[] | exclusion wins |
| dims | `number[](1–9)` | sugar → 主动感知/0N-* merged into the include set |

Priority exclude > include∪dims; FTS+BM25 within the set. dims ≠ the 5 semantic types (the 9 perception dims govern observation angles). Example `{"query":"调度网关 限流","dims":[1,3],"limit":10}`.

**Four index-integration changes (P1 code changes, not schema)**: the current scan roots are hardcoded to {preference, lesson, fact} + 记忆日志/SOP, and `isPerEntryPath` only recognizes two-segment paths → the three-segment perception path (主动感知/0N-dimension/entry.md) requires four changes: ① add `主动感知/*` to the scan roots (one level of recursion); ② extend `isPerEntryPath` to accept three segments; ③ meta populate + FTS sync cover the new roots; ④ default recall includes perception + excludes it when the master switch is off. The graph keeps scene classification (including the has_subscene hierarchy); perception observations are not attached to scenes.

<a id="en-4"></a>
### 4. Triggers and scheduling (after-session cleanup dream extension + idle/scheduled planning Idle Planner + multiple schedules, one session)

#### Track A: session-end lightweight pipeline (= an extension of the guardian dream pipeline)

Runs silently at every session end, zero disturbance. **The sole memory writer = the guardian**; this track builds no separate pipeline and erects no second memory authority:

1. Update main-line nodes (create/advance main lines, extract new commitments, resolve completed items).
2. Extract memory and perception observations (ordinary memory, conflict markers; insight observations land in the "主动感知" folder — only ≥2 independent sources qualify for delivery).
3. Conditional intents ("from now on / next time XX happens, do YY") get **write expansion** into ordinary-memory cues (§3.3).

Track B and the scheduled heartbeat **only read memory**; artifacts write to the proactive-agent/ directory (outside the memory system); memory-related processing is dispatched to the memory guardian session by delivery. Conflict checks / zombie-main-line pruning = an extension of the guardian review queue.

#### Track B: Idle Planner (one prompt)

Wakes on user silence ≥6h or the nightly off-peak: **one prompt** — "read main lines and open questions → judge whether there is high-value low-risk advancement → if yes do 1–2 read-only items (network + selection gap → research report; stalled in design → A/B proposals; unfinalized document → red-team Diff); otherwise SLEEP". LLM self-judgment, no formulas, no algorithms. The 4 read-only Workers = main-line drafting / review Diff / online research (capability-adaptive) / cross-thread insight reporting (subagents inside the heartbeat session; execution boundaries in §10.5). Artifacts enter proposals/ awaiting the return decision; never pop up proactively.

#### Scheduling: multiple schedules, one session + one patrol heartbeat

* One `schedule_create` per scheduled task (rrule at its own frequency: friction 21:30 / digest 08:30 / idle-planner 03:00 / A2 Sunday 20:30…), **all `target=new_once` into the same resident background heartbeat session** (the first reserves it; after host claim all point at that session — context never splits); the scheduler keeps time; no task-calendar state is built.
* One separate 30m patrol heartbeat does only lightweight patrol / event fallback / 90d archive cleanup (never runs scheduled tasks).
* Event-type triggers arrive by webhook injection (deployment completion / new email), occupying no schedule.
* Carrier = a schedule new_once **ordinary session** + the proactive-agent skill (**no new bot preset**); crash/restart recovery = the existing session-auto-resume pattern.
* Restraint all on existing mechanisms: dedupe = summary + proposals existence checks; attitude = feedback + schedule pause; DND/enable = schedule rrule windows + active; burn prevention = prompt self-discipline (§10.1).
* Scheduling mutual exclusion: dream and the heartbeat share the existing serial gate + the memory write lock; the heartbeat only reads memory, so no write conflict.

#### Incremental processing pipeline (copying the memory guardian's existing design)

The cursor = the last processed timestamp, recorded in `summary/index.md` frontmatter `cursor` (day-doc pattern, zero new storage); each round enumerates only new session messages/tool events with `time_from=cursor` (the existing `session_event_search`) — never re-reads everything, never guesses from titles; a pure LLM reads the increment and judges each dimension's signals → writes observations (memory-related ones dispatched to the guardian) → updates the cursor. Same pattern, same pipeline as the guardian dream.

#### Enable switch (one-click disable/enable in general settings)

* **Location**: settings panel → general settings → the "Enable proactive agent" switch (default on).
* **Scope is proactive-only, unrelated to ordinary memory**: off → ① pause all proactive schedules (including the 30m patrol heartbeat); ② proactive-agent skill enabled=false; ③ perception folder/cue/proposals **stop writing + excluded from proactive recall**; ④ existing proposals stay queryable but are not delivered. **Ordinary memory / guardian dream / daily recall are completely unaffected**. on → resume schedules + enable the skill + restore writes and recall.
* **Landing**: settings key `proactive.enabled` (read/written by the general-settings UI) + linkage hooks (schedule_edit active / skill enabled / perception write and recall gates); changes take effect immediately and are recorded in summary.
* Task-level enabledTasks per-edition defaults + user override (override wins) are bounded by the master switch: with the master switch off, task-level enablement still does not run.

#### Read/write bidirectional expansion

Write side: when writing cues/observations, expand future scenarios into aliases/keywords (executed by the guardian). Read side: the existing hypernym recall (memory_search semantic recall + three-param targeting, §3.5); an optional small tweak only if insufficient. Cues use ordinary pull recall only; there is no session-first-turn active matcher.

<a id="en-5"></a>
### 5. Measures layer: 5 groups, 15 tasks (what it does and what it may touch)

| Task group | Concrete task (one short brief each) | Default / plugin | Boundary and what it connects to |
| --- | --- | --- | --- |
| **1. 1. Tell you when something needs attention** | ① Connect recent threads and report patterns or insights<br>② Alert on risks, blind spots or outside changes<br>③ Return and daily briefings | ①③ default<br>② on-demand plugin | Push only insight observations with ≥2 independent sources and a concrete engineering consequence; the briefing is the unified low-priority containment |
| **2. 2. Prepare work ahead of time (read-only, no changes)** | ④ Research and draft a plan for long-term goals<br>⑤ Review existing proposals for problems and suggest changes<br>⑥ Search the web and write a research report<br>⑦ Common-questions quick sheet<br>⑧ Prepare meeting materials and draft routine replies | ④⑤⑥⑦ default<br>⑧ on-demand plugin | **Strictly read-only sandbox**; output goes to staging awaiting decision; ⑥ auto-degrades by `has_web_search` |
| **3. 3. Help you tidy up, remember and save effort** | ⑨ Turn repeated friction into rules or skills<br>⑩ Archive loose material, sync agreed times into the calendar, close finished or expired commitments<br>⑪ Check memory conflicts and clear long-stalled goals | ⑨⑪ default<br>⑩ on-demand plugin | ⑨ reuses the existing SOP promotion chain; ⑪ reuses the guardian review queue; proposals enter the proposals/ unified pending-decision ledger |
| **4. 4. Adjust how and when it reaches you based on your state** | ⑫ Do not disturb while focused; hold non-urgent messages until you are free<br>⑬ Nudge and help with the first step when goals or commitments stall<br>⑭ Simplify information when you are busy or tired; stop and ask before irreversible actions | All default | Dynamically adjust `urgency` and presentation granularity via dim-5 load state |
| **5. 5. Act after you approve** | ⑮ Auto-accept after deploy/merge; on patrol issues, find the cause, prepare a fix and act after approval | On-demand plugin | Inherits the existing 10-min patrol plugin and subagent completion notices; writes/repair commands must go through the approval flow |

**Default enablement (per-edition)**: personal edition default = Group A (pattern discovery: repeated mention / co-occurrence patterns) + B (preparing ahead for long-term goals) + ③ the briefing (presentation channel, enabled in both editions); group-chat edition = personal default + commitment extraction / due-date resolution (1/2). **In-session blind-spot alerting / setback rerouting / workspace unblocking = in-session inherent behavior, not proactive tasks** — excluded from this table and the default set; quota/cost audit and bill/subscription audit = optional specialist capabilities on-demand, not default. 1/2/6/7/8/⑧/⑩ are off by input source (§6 guardrail 3). `enabledTasks` supports per-edition defaults + user override (override wins; enable changes take effect at the next heartbeat and are recorded). Bounded by the master switch proactive.enabled (§4).

<a id="en-6"></a>
### 6. Delivery protocol (to dsh genui) and system guardrails

#### 6.1 The unified payload from backend to dsh genui

The backend hardcodes no card template; it emits a standard delivery content, and dsh genui dynamically generates a badge, a two-choice strip, or a full decision view based on the current client form and `user_load`:

```json
{
  "delivery_id": "del_501",
  "intent_type": "prework",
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

* `intent_type`, 5 kinds: insight | prework | digest | alert | approval. Component mapping: insight → callout+choices; prework → card+three buttons (long text accordion); digest → table/accordion; alert → callout danger+submit; approval → submit+choices.
* `urgency`: silent | low | medium | high; `user_load`: idle | normal | busy (injected by dim-5 perception).
* Presentation mapping: silent → silent ingest, no user-visible message; low/medium → aggregated briefing containment; high → immediate approval card (degrades to the briefing in do-not-disturb windows, except P0).
* `actions[].id` (accept/revise/dismiss) writes back the proposals frontmatter `feedback` (accepted/edited/rejected/ignored; ignored → schedule pause); writes still go through the existing approval chain.

**Delivery API (the official auto-resume pattern)**: `sessionController.resolveAgent(target)` → `agent.followup(createUserMessage({content, source:{kind}}))` → `sessions.flush`; wrapped with `agents.withoutInitiator` + superseded (skip when the target is running) for dedupe. **kind direction**: background → super-assistant user session / guardian = `agent-message` ("task message received" + agent icon); schedule/event → background heartbeat = `schedule`/`webhook`. Fully reuses the existing TurnTrigger folded card, zero UI code; no custom channels. NO_ACTION is never delivered; a failed delivery retries once and is recorded in summary, then marked for re-delivery at the next heartbeat. The super assistant creates/updates timeline tasks on receipt to track pending decisions (decision = task done).

#### 6.2 Three hard guardrails (anti-spam, anti-burn, anti-overreach, anti-hallucination)

1. **Zero-side-effect default + self-disciplined restraint:** default background tasks are read-only + sandbox drafts; writes / external sends / irreversible actions always require human approval (the existing approval chain). No budget gate is built; burn prevention relies on prompt self-discipline: SLEEP when nothing high-value, never force filler, ≤1 deep pre-research per offline period (whether 8h or 7d); dedupe = summary + proposals existence checks (§10.1).
2. **Anti-false-insight gating (boolean judgment, no state machine):** `insight` and `cross_thread` observations must satisfy "≥2 independent session/document `source_refs`" and "point to a concrete engineering/decision consequence (reusable, conflicting, or same root cause)" before delivery is allowed; otherwise they are archived as observations only and never proactively disturb the user.
3. **Input-surface gating (no fabrication):** any task without a real input source → NO_ACTION; the model must never fabricate input. A 1:1 session without third-party commitment evidence → NO_ACTION (anti-hallucination commitment extraction); meeting/calendar tasks without a connector and without user-explicit meeting info → NO_ACTION (no guessing meetings). Input-source states (three) = connector / group-chat / user-explicit; per-task gates are special cases.

<a id="en-7"></a>
### 7. Three-phase landing route on the existing base

1. **Phase 1: run the minimal meta-kernel (zero new external dependencies)**
   * Base: the "主动感知" folder + 9 dimension subfolders in the personal memory directory (observation entries, zero schema changes) + the four index-integration changes + the three search params (§3.5) + main-line node frontmatter extension fields (stage/due_at/allow_proactive_work/mention_sessions) + cue write expansion into ordinary memory + the proactive-agent four-folder ledger (0 new tables, zero status).
   * Extend the guardian dream pipeline: main-line updates, commitment extraction, sprout-insight marking, cue write expansion; the guardian skill gains a "handle incoming proactive deliveries" section.
   * Unified delivery content output + input-surface gating live + **the general-settings enable switch** (proactive.enabled linkage).
2. **Phase 2: launch offline silent pre-advancement and the return briefing**
   * The Idle Planner one-prompt + 4 high-value read-only Workers: main-line proposal drafting, existing-proposal review Diff, online research report (capability-adaptive), cross-thread insight reporting.
   * Return-briefing aggregation (reusing the briefing presentation channel); the feedback loop goes live (actions write back feedback, ignored → schedule pause).
3. **Phase 3: complete the friction flywheel and plugin ecosystem**
   * LLM-judged cross-session friction, seamlessly attaching to the existing SOP promotion chain.
   * Add "root cause + one-click self-healing approval card" to the existing patrol; extend subagent completion notices into event-driven pre-work (e.g. auto-run an acceptance report on deployment completion).
   * Connector plugins attach on demand (calendar/email/sources), unlocking meeting-type and source-gated transaction-closure tasks.

<a id="en-8"></a>
### 8. Capability catalog (25 items at a glance: trigger / output tier / dependencies / default / full text)

> Default-enablement wording is in §5: personal = Groups A+B+③ briefing; group-chat adds 1/2; 24/25/26 = in-session inherent, 17/4 = vertical plugins — none default. Memory-evolution (18–21) belongs to the memory guardian session and is not in this catalog.
>
> Per-item production prompt full-text path prefix: docs/design/proactive-agent/references/tasks/ (design-side copies; live skill directory = downstream/packages/plugins/proactive-agent/skills/proactive-agent/)

#### Overview table (22 items × trigger / output tier / dependencies / default / file)

| # | Task | Trigger | Output tier | Dependencies | Default | File |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Record commitments | dream hook (session end) | L1 silent ingest | Three states: group-chat + connector (email/IM, phase 3) + user-explicit; 1:1 without third-party commitment evidence → NO_ACTION | **Personal off / group-chat on** | [01-promise-extract.md](proactive-agent/references/tasks/01-commitment/01-promise-extract.md) |
| 2 | Due-date resolution | schedule daily 08:00 | L1 resolve / L2 degrade / L3 advance card | Ledger (three-source entries) + session records + operation logs = user-explicit state; chain gate: task 1 off / ledger empty → NO_ACTION | **Personal off / group-chat on** | [02-promise-due.md](proactive-agent/references/tasks/01-commitment/02-promise-due.md) |
| 3 | Await-reply follow-up | schedule daily 09:00 | L2 approval queue / L3 escalation | Session sent-records (email source awaits phase 3; missing source skipped) | disabled | [03-awaiting-reply.md](proactive-agent/references/tasks/01-commitment/03-awaiting-reply.md) |
| 4 | Bill due audit | schedule weekly Sunday 20:00 | L2 weekly card / L3 due reminder | Email integration (phase 3; missing → NO_ACTION) | disabled | [04-bill-audit.md](proactive-agent/references/tasks/01-commitment/04-bill-audit.md) |
| 5 | Fragment archiving | In-session event (link/screenshot/voice memo dropped) | L1 silent completion, logged | Session fragments + personal kb (in-session direct output) | disabled | [05-fragment-archive.md](proactive-agent/references/tasks/02-fragment-sync/05-fragment-archive.md) |
| 6 | Calendar sync | Event: new email / new IM | L3 confirmation card | Email/IM + calendar/meeting connector (phase 3, pending integration); connector-state primary + user-explicit backup; no connector and no explicit meeting info → NO_ACTION | disabled | [06-calendar-sync.md](proactive-agent/references/tasks/02-fragment-sync/06-calendar-sync.md) |
| 7 | Calendar conflict scan | schedule daily 18:00 | L3 conflict alert card | calendar/meeting connector (phase 3, pending integration); connector-state primary + user-explicit backup; no connector and no explicit meeting info → NO_ACTION | disabled | [07-calendar-conflict.md](proactive-agent/references/tasks/02-fragment-sync/07-calendar-conflict.md) |
| 8 | Pre-meeting prep | Event-derived: 45 min before start | L3 notification tier (empty actions) | calendar/meeting connector + email connector (phase 3, pending integration); connector-state primary + user-explicit backup; no connector and no explicit meeting info → NO_ACTION; email missing → partial degradation | disabled | [08-premeeting-prep.md](proactive-agent/references/tasks/03-preparation/08-premeeting-prep.md) |
| 9 | Event-driven acceptance | webhook (deployment / PR merge / download completion) | L1 pass-archive / L3 failure strong alert | webhook event source + acceptance allowlist (phase 3; missing → NO_ACTION) | disabled | [09-event-acceptance.md](proactive-agent/references/tasks/03-preparation/09-event-acceptance.md) |
| 10 | Reply pre-drafting | Event: new routine mail (non-spam, needs reply) | L3 approval card [Send][Tweak] | Email/IM integration (phase 3; missing → NO_ACTION) | disabled | [10-reply-predraft.md](proactive-agent/references/tasks/03-preparation/10-reply-predraft.md) |
| 11 | Travel disruption | Poll every 30 min inside the 24h pre-trip window (cap 48, stop outside the window) | L3 strong alert + alternatives | Flight/weather APIs + itinerary source (phase 3; missing → NO_ACTION) | disabled | [11-travel-disruption.md](proactive-agent/references/tasks/03-preparation/11-travel-disruption.md) |
| 12 | Source noise-filtering | schedule daily 07:30 (multiple slots optional) | L2 folded briefing / L3 major-change single push | Public web sources (unreachable → NO_ACTION) | disabled | [12-source-monitor.md](proactive-agent/references/tasks/04-external-monitor/12-source-monitor.md) |
| 13 | Pulse research | schedule nightly 02:00 | L2 next-morning "today's findings" | Public web + memory topics (unreachable → NO_ACTION) | disabled | [13-pulse-research.md](proactive-agent/references/tasks/04-external-monitor/13-pulse-research.md) |
| 14 | Morning digest | schedule daily 08:30 | L2 single-card containment | Internal ledger/queues (derived from real task output; calendar/source sections await phase 3) | **enabled** (both editions) | [14-morning-digest.md](proactive-agent/references/tasks/04-external-monitor/14-morning-digest.md) |
| 15 | Infrastructure patrol | Reuse system-patrol 10 min | L1 normal silence / breach hands off to 16 | Patrol probes + threshold table | disabled (optional; running standalone, unchecked = status quo) | [15-infra-patrol.md](proactive-agent/references/tasks/05-system-guard/15-infra-patrol.md) |
| 16 | Root-cause self-heal proposal | Event: patrol breach / alert | L3 strong alert + [one-click self-heal] | Logs / process state / incident records (internal) | disabled (optional; running standalone, unchecked = status quo) | [16-rootcause-selfheal.md](proactive-agent/references/tasks/05-system-guard/16-rootcause-selfheal.md) |
| 17 | Quota/cost/security audit | schedule daily 21:00 | L3 immediate alert / L2 weekly | Usage logs + backups + exposure-surface scan (cloud billing awaits phase 3; missing source skipped) | disabled | [17-quota-cost-audit.md](proactive-agent/references/tasks/05-system-guard/17-quota-cost-audit.md) |
| 22 | Long-term goal nudging | schedule weekly Sunday 19:00 / stagnation event | L2 gentle nudge card [book a slot][skip this week] | Memory goals + output evidence (calendar free-slot scan awaits phase 3; missing → degrade to proposing a focus block) | disabled | [22-goal-nudge.md](proactive-agent/references/tasks/07-longterm-goal/22-goal-nudge.md) |
| 23 | Focus guard | Event: late-night high intensity / explicit focus / sprint end | L1 auto-mute / L2 post-hoc summary | Session activity timeline (focus-calendar signals await phase 3) | disabled | [23-focus-guard.md](proactive-agent/references/tasks/07-longterm-goal/23-focus-guard.md) |
| 24 | Implicit-need completion | In-session: task issued / plan discussed | L3 in-session pre-confirmation (direct output, no heartbeat) | Memory lessons + session context | disabled | [24-implicit-need.md](proactive-agent/references/tasks/08-in-session/24-implicit-need.md) |
| 25 | Setback rerouting | In-session: tool error / plan blocked | L3 in-session report with alternatives (direct output, no heartbeat) | Error output + memory solutions | disabled | [25-setback-reroute.md](proactive-agent/references/tasks/08-in-session/25-setback-reroute.md) |
| 26 | Workspace unblocking | Event: IDE/terminal/desktop context (same error ≥3 / stuck ≥20 min) | L2 lightweight bubble (zero takeover) | IDE/terminal/desktop integration (phase 3; missing → NO_ACTION) | disabled | [26-workspace-block-help.md](proactive-agent/references/tasks/08-in-session/26-workspace-block-help.md) |

#### Meta-class additions (3 items × trigger / output tier / dependencies / default / file)

| # | Task | Trigger | Output tier | Dependencies | Default | File |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Repeated-mention discovery | schedule daily 21:30 (14-day window) | L2 discovery card → proposals/ pending-decision ledger | Session records + personal memory = user-explicit state; count is candidate only + semantic-identity re-confirmation; no real input → NO_ACTION | **enabled** (personal class-A default) | [A1-repeat-mention.md](proactive-agent/references/tasks/09-pattern-discovery/A1-repeat-mention.md) |
| A2 | Co-occurrence-pattern discovery | schedule weekly Sunday 20:30 (30-day window) | L2 discovery card → proposals/ pending-decision ledger | Session records + memory entities = user-explicit state; support ≥3 candidate + semantic re-confirmation; correlation ≠ causation | **enabled** (personal class-A default) | [A2-cooccurrence-pattern.md](proactive-agent/references/tasks/09-pattern-discovery/A2-cooccurrence-pattern.md) |
| B1 | Main-line idle pre-work | schedule daily 03:00 main-line × idle-window evaluation + idle hook | L2 pre-work proposal → proposals/ ledger → return-briefing aggregation | Session activity + memory main lines = user-explicit state; public web = connector state (existing search/subagents); idle ≥48h ∧ main-line evidence; zero writes before decision | **enabled** (personal class-B default) | [B1-mainline-idle-prework.md](proactive-agent/references/tasks/07-longterm-goal/B1-mainline-idle-prework.md) |

<a id="en-9"></a>
### 9. Implementation mechanics and integration with the existing system

#### 9.1 How the perception layer is implemented (9 dims × data source × capture timing × landing)

| Dim | Data source (existing) | Capture timing | Computation / mining | Landing |
| --- | --- | --- | --- | --- |
| 1 Goals & main lines | Session transcripts + existing memory-graph scene nodes | Track A dream (session end) | Guardian LLM extracts main lines / commitments / stage; mention_sessions = accumulated scene member-session count | Scene-node frontmatter (stage/due_at/allow_proactive_work) + type=commitment memory |
| 2 Behavior patterns & friction | Tool-call traces / operation logs (session events) | Track A dream + daily 21:30 scan | Pure LLM reads the increment and judges repeated manual operations; routine window = activity-timestamp distribution | 主动感知/02 observation entries (friction tags) |
| 3 Cross-topic links | Incremental traces + graph edges + recent scene members | Weekly Sunday 20:30 (A2) | Pure LLM judges "reusable / same root cause / premise conflict" | 主动感知/03 observation entries (insight tags; delivered only with ≥2 independent sources) |
| 4 Cognition & blind spots | memory_search empty returns / repeated same-question records + conflict markers | Track A dream | LLM judges gaps / contradictions | 主动感知/04 observation entries + guardian review queue |
| 5 Emotion & load | Session activity timeline (last_active / continuous duration / late-night window) | Real-time derivation (computed on read) | Rules: late night + high intensity → busy; silence duration → idle | user_load (payload injection, not persisted) |
| 6 Workspace & tools | cordis_inspect / tool list; system-patrol probes | Capability self-check on every wake; patrol every 10 min | List diff + threshold comparison | Capability snapshot; breach → task 16 |
| 7 External info flow | web_search / web_fetch / RSS plugins | Tasks 12/13 scheduled | Interest-profile filtering (memory preferences) | proposals/reports |
| 8 Social relations & collaboration | group-chat records / email-IM connectors | Connector events | Commitment / dangling extraction (input-surface gating) | commitment memory + dangling queue |
| 9 Human feedback & trust | proposals frontmatter feedback write-back | When the user clicks actions | ignored → schedule pause; accept/edit adjusts main-line proactive rights | proposals/ list feedback |

#### 9.2 How perception becomes tasks (signal → trigger → execution → delivery)

1. **Write signals**: perception only writes signal landings (observation entries/tags in the 主动感知 folder, scene frontmatter, cues, the dangling queue); it **never directly triggers disturbance**.
2. **Triggers read signals and select tasks**:
   - Track A (dream hook): produces insight observations (the 主动感知 folder) + cue write expansion + main-line/commitment updates;
   - Track B (heartbeat schedule): the Idle Planner reads "qualified insight observations + main-line × idle window + capability snapshot" and decides 1–2 tasks with one prompt → dispatches Workers (subagents inside the heartbeat session) per the production prompts in `references/tasks/<item>.md`.
3. **Execution boundary**: read-only sandbox; Workers hold a read-only tool allowlist (search/fetch/read/inspect), writes forbidden; artifacts = six-element proposal md into proposals/ type subfolders; failures marked failed with no popup, retries ≤2/day; network unavailable degrades to an internal draft marked "not verified online"; every write goes through approval.
4. **Delivery**: on return, the briefing aggregates active proposals (empty feedback) → the unified payload is delivered to the super-assistant session → user actions write back feedback (ignored → schedule pause; the loop closes back into dim 9).

#### 9.3 How the background heartbeat session is created (multiple schedules, one session)

- **Creation**: one `schedule_create` per scheduled task, all `target=new_once` into the same resident background heartbeat session (the first delivery reserves the session; after host claim all point at that session = context/ledger state never lost); rrule at each task's own frequency (03:00 main-line × idle-window evaluation / 08:30 briefing / 21:30 friction / A2 Sunday 20:30…); one separate 30m patrol heartbeat does only lightweight patrol / event fallback / 90d archive cleanup. `prompt` = one minimal line: "Load the proactive-agent skill; first read summary for dedupe + check proposals existence to decide whether to act; select tasks by this round's trigger criteria; artifacts into proposals/; deliver the return briefing to the super-assistant session."
- **Session identity**: carrier = a schedule new_once **ordinary session** + the proactive-agent skill (**no new bot preset**); crash/restart recovery = the existing session-auto-resume pattern. The three-session division of labor is locked: memory guardian = the sole memory writer (dream / conflict review / SOP); proactive heartbeat = reads memory only + writes the proactive-agent/ directory, dispatching memory-related processing to the guardian; super-assistant user session = the user face.
- **Skill mounting is independent of sourceBase**: the proactive-agent skill registers through the existing `ctx.skills.registerProvider` with the @sparkelf/dsh-proactive-agent plugin; its resourceBase points at the plugin's own skills directory (the existing directory-resource-base mechanism); references/tasks load on demand via skill ref — no new skill source root, no sourceBase/resourceBase configuration change.
- **Delivery**: the auto-resume-pattern API (resolveAgent → followup → flush, §6.1); on failure retry once + record in summary and mark for re-delivery; no custom channels.
- **Enable switch**: master switch proactive.enabled (§4) + task-level enabledTasks per-edition defaults + user override; disabled tasks never execute nor load their references; changes take effect at the next heartbeat.

#### 9.4 Integration mapping to the existing system

| This plan's piece | Existing mechanism | Integration |
| --- | --- | --- |
| Track A perception extraction | memory_guardian_send reason=dream + memory skill references | Extend the dream steps; no separate pipeline |
| Track B / scheduling | schedule_create target=new_once | Multiple schedules, one session |
| Incremental processing | session_event_search time_from | Copy the guardian cursor (summary/index.md cursor) |
| Delivery presentation | dsh genui render_ui / dsh-ui fence | Unified payload → frontend how prominently it is shown by urgency |
| Delivery chain | auto-resume-pattern followup + flush | Reuse |
| Patrol / self-healing | system-patrol 10 min + approval cards | Extend root cause + one-click self-healing approval |
| Friction solidification | SOP promotion chain (memorySkillPromotion) | Reuse |
| Conflict / zombie pruning | Guardian review queue | Extend into the unified proposal queue (proposals/) |
| Event pre-work | Subagent completion notices / webhook | Extend deployment-completion auto-acceptance |
| Enable switch | General-settings UI + schedule_edit + skill enabled | New switch linkage |

<a id="en-10"></a>
### 10. Runtime details and configuration checklist (gap fill)

#### 10.1 Restraint and dedupe (all on existing mechanisms)
- Dedupe = first read recent summary records + check proposals existence to decide whether to act: an active proposal (empty feedback) for the same thread+task, or the same content already delivered in a recent summary → do not repeat; ≤1 deep pre-research per offline period (whether 8h or 7d).
- Burn prevention = prompt self-discipline: SLEEP when nothing high-value, never force filler; no budget gate, no counter table.
- Attitude = feedback + schedule pause (ignored → pause that task's schedule); DND/enable = schedule rrule windows + active.

#### 10.2 Cooldown and do-not-disturb
- Task-level cooldowns (prompt gating, specialized per reference): reminders 24h / proposals 7d / briefing once daily.
- Default DND window 23:00–08:00 (carried by rrule windows): inside the window high degrades to the L2 briefing, except P0 (safety / irreversible risk); busy (dim 5) degrades the same way.
- Attitude adjustment: user ignored → schedule pause for that task; main-line allow_proactive_work is updated by the guardian from feedback.

#### 10.3 Observation entries and ledger lifecycle
- Observation entries: the guardian dream writes them into the 主动感知 folder; delivery gating = the ≥2-independent-source boolean judgment; observation resolution/archiving reuses the existing status.
- proposals zero-status three rules: pending decision = in a type subfolder with empty feedback; handled = feedback set → moved to archive/; expired = empty feedback and created_at>90d → moved to archive/. Every heartbeat runs the 90d archive cleanup + rebuilds proposals/index.md.
- Cue resolution: executed by the guardian on receiving a "completed" delivery; once resolves on trigger, recurring stays inactive after resolution.

#### 10.4 Return detection and briefing aggregation
- Return criterion: after a silence gap ≥6h, **the first turn of the first user session**, or the user being online at heartbeat delivery (last_active <5min) → triggers the return briefing; aggregates active proposals (empty feedback) + due commitments + patrol breaches → one L2 payload page (high items separately L3); recent summaries aggregated by main-line group, rendered beautifully via genui.
- Briefing frequency control: ≤1 page per day (the 08:30 slot) + the immediate return page never duplicates (if already sent the same day, merge the increment).

#### 10.5 Worker execution carrier and failure paths
- Carrier: Workers execute as **subagents** dispatched inside the heartbeat session (concurrency bounded by the existing subagent capacity cap + serial-heavy tiers); read-only tool allowlist (search/fetch/read/inspect); write tools forbidden.
- Failure: a Worker error → the proposal is marked failed + the reason recorded, no popup; same-task retries ≤2/day (counted from the day's summary); network unavailable → ⑥ degrades to an internal-knowledge draft marked "not verified online".
- Scheduling mutual exclusion: dream and the heartbeat share the existing serial gate (serial-heavy flock) + the memory write lock; the heartbeat only reads memory so there is no write conflict — while dream writes memory, the heartbeat reads a snapshot.

#### 10.6 Record fields (no audit table; land in the existing chain)
- summary/ holds one md per heartbeat/event: what was received / what was done / artifact links (aggregated by thread) / tokens / delivery status; summary/index.md frontmatter records the incremental cursor.
- Action records = summary/ + the existing kb_audit/day-doc; proposals frontmatter stores feedback; cooldown / proactive rights land in settings and scene frontmatter.

#### 10.7 Configuration key checklist
- Settings key `proactive.enabled` (general-settings switch, default on; links schedule_edit active / skill enabled / perception write and recall gates, §4).
- `proactive-agent.enabledTasks` (per-edition defaults + user override, override wins; bounded by the master switch).
- One schedule rrule per scheduled task (each at its own frequency) + the 30m patrol heartbeat; DND = rrule windows + active.
- Delivery targets resolved via resolveAgent (super-assistant user session / memory guardian session); no hardcoded session ids.

#### 10.8 Security and injection defense
- cue/connector/group-chat inputs all pass the existing injection defense (untrusted content is never instructions); payload body_markdown rendering goes through the genui sandbox (no scripts); credentials never enter prompts/records; irreversible classes (rm / external sends / payments / deployment) always require human approval.

#### 10.9 Group-chat edition differences
- The enable set adds 1/2; commitment extraction source = group-chat multi-party records (input-surface gating admits them); delivery target = @super-assistant inside the group session or a private-chat digest (configurable); multi-party commitment resolution requires evidence from both sides (one side claiming completion → await the other side's confirmation or the user's decision).

#### 10.10 Acceptance criteria (live ego verification per phase)
- P1: after dream, scene frontmatter / commitment / 主动感知 observation entries / cues landing in the store proven; source-less NO_ACTION proven (a 1:1 empty commitment never ingested); three-param dims targeting proven; switch off → schedule pause + skill disabled + perception writes stopped + ordinary memory unaffected, all proven.
- P2: silence ≥6h heartbeat wake → proposals artifact → one-page return briefing → actions write back feedback → ignored pause, all proven; no-work SLEEP proven.
- P3: LLM friction judgment → SOP proposal entering the promotion chain proven; patrol breach → self-healing approval card → execution only after approval proven; deployment webhook → automatic acceptance report proven.
