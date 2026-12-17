# @sparkelf/dsh-proactive-agent

[English](README.md) | 中文

个人主动助手（Personal proactive agent）for DeepSeek Harness。一条常驻后台心跳会话 + 文件系统即状态的 `proactive-agent/` 账本 + 统一语义载荷投递，0 新表、不写记忆。

设计权威：`docs/design/proactive-agent.md` 与 `reports/proactive-agent-final-plan.md`（§二 触发和调度 / §四 决策 / §六 交付）。

## 它做什么

- **技能**：bundled `proactive-agent` 技能（25 件任务 reference，8 类文件夹），心跳会话按 schedule 唤醒加载执行；模型可调用性跟随 `proactive.enabled` 总开关。
- **调度**：`proactive:` 标题前缀的 schedule 集（heartbeat 30m 巡检 / digest 08:30 / friction 21:30 / idle-planner 03:00 / A2 周日 20:30，Asia/Shanghai），全部投同一常驻心跳会话——首条以 `new_once` 预留 session id，宿主按 id 复活复用（`sessionController.resolveAgent`），仅真缺失才 `create`，随后全部 schedule 指向该 session（guardian-schedule 同型先例）。
- **按智能体的记忆任务**：挂载 bot-agent 的 `botAgent` 服务时，主动调度由 bot-agent 的每智能体记忆任务接管（为每个绑定智能体创建的 `记忆任务:<taskId>` 自动化任务）；本插件跳过旧全局 schedule 集合，并暂停残留的 `proactive:` schedule。`proactive_deliver` 与 `proactive_ledger` 写入通过 `botAgent` 读取调用智能体的 `memoryPolicyFor(agentId)`，缺席时回退全局 `proactive.enabled`。没有 `botAgent` 时，旧全局 schedule 集合与 `enabledTasks` 仍作为回退。
- **常驻会话身份**：标题「超级助手后台」（`sessionTitle` 命名，用户改名后不再覆盖）；工作目录取稳定工作区锚（defaultWorkspace→已登记启动目录→首个非群聊工作区→进程 cwd，`cwd` 配置可显式覆盖），跨 release 切换不变；经 `workspaceRegistry.resolveByPath(cwd).attachSession` 登记工作区成员并 `pinSession` 置顶（守护会话同口径）。会话被归档（清理裁量）时视为缺失，在稳定目录下新建唯一 resident 并写 `summary/` 审计（旧会话留档不删）；重启/换 release 不再泄漏新会话。
- **超级助手同款头像**：`dressSession` 把 resident 的 agentPreset 绑到 bot-agent 的内置隐藏 resident bot（`RESIDENT_PRESET='bot-proactive-resident'`，avatar=`super`），侧栏头像由 bot-agent 按 preset→bot.avatar 渲染，与超级助手会话同款。仅当会话仍跑**部署默认 preset**（`agentPresets.defaultId`，即 `selectedDefault ?? default`，而非插件 ctx 的 `composedPreset`——插件 ctx 不挂在 preset generation 下、其 composed preset 恒 undefined）或无记录 preset（null）时绑定；用户手动选过的 preset 不覆盖（与标题同原则），跳过记 warn 日志可观测。该 resident bot 的 persona 是后台执行体、强化「不写记忆」铁律，不含超级助手的写记忆职责。
- **收尾兜底 summary**：常驻会话每个 schedule/webhook 轮次收尾时，若模型未经 `proactive_ledger` 写 summary（如 NO_ACTION/SLEEP 早退），代码按 turn 事件兜底落一份 `summary/`（outcome 按末条输出 NO_ACTION/SLEEP/error 推导 + tokens + 输出摘录）；总开关 off 时不写。
- **目录账本**（`<usersRoot>/<userId>/proactive-agent/`，默认 `$DSH_HOME/.memory/users/local/proactive-agent/`，不在记忆扫描根）：
  - `proposals/{design,diff,skill,fix,misc,archive}` + `index.md` 清单；frontmatter 6 字段 `id/task/type/thread_ref/feedback/created_at`；零 status：feedback 空=待拍板，有值→archive，>90d→archive。
  - `reports/` 信息类产物；`summary/` 每次运行一份 md + `index.md`（含增量游标 cursor）；`inbox/` 不可信外部输入快照。
- **工具**：`proactive_deliver`（auto-resume 同型投递：withoutInitiator→resolveAgent→superseded→followup(agent-message)→flush）与 `proactive_ledger`（目录读写；总开关 off 时写被拒、读与用户 feedback 保留；summary/proposal/report 写入必须带 `task`，缺失时报指引性错误「task is required for ledger action …; pass task=<task-id>」而非裸 segment 拒绝，读操作免 task）。
- **门控**：无真实输入源 NO_ACTION；1:1 无第三方证据不抽承诺；会议无连接器且无显式信息不猜；洞察 ≥2 独立信源+工程后果才交付。
- **Idle Planner**：一句 prompt 自判 + 4 只读 Worker（search/fetch/read/inspect 白名单，禁写；失败重试 ≤2/日按当日 summary 计数；联网降级标「未联网核验」）。
- **回归简报**：静默 ≥6h 后首个用户消息触发，聚合活跃 proposals+到期承诺（可选 `proactiveCommitments` seam）→一页 L2 载荷；每日 ≤1 页，同日合并。
- **启用开关联动**：settings key `proactive.enabled`（由通用设置 switch 包声明）；本包暴露 cordis 服务 `proactiveAgent.applyEnabled/isEnabled/listScheduleIds/heartbeatSessionId` 作唯一联动执行者：pause/resume 全部 `proactive:` schedule + 技能旗标 + 写入门控 + toggle summary 单写者。普通记忆/守护 dream 不受影响。

## 铁律

- **不写记忆**：记忆处理请求经 `memory_guardian_send` 投递记忆守护会话。
- **0 新表**：文件系统即状态；动作记录=summary/+现成审计链。
- **零副作用默认态**：只读预工作+提案；写操作/外发/不可逆一律人工审批。

## 配置

| key | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 部署级兜底（settings namespace 缺席时） |
| `usersRoot` | `''`→`$DSH_HOME/.memory/users` | 记忆用户根（与 kb 同根） |
| `userId` | `local` | 个人 scope owner |
| `cwd` | `''`→稳定工作区锚 | 心跳会话工作目录显式覆盖；空=默认工作区优先的稳定链（跨 release 不变） |
| `enabledTasks` | `['A1','A2','B1','14']` | 旧个人版默认启用集，仅在 bot-agent 的 `botAgent` 服务缺席时使用 |
| `archiveDays` | `90` | 待拍板提案归档窗 |

## 开发

```bash
pnpm --filter @sparkelf/dsh-proactive-agent build   # tsc 声明 + tsdown ESM
pnpm --filter @sparkelf/dsh-proactive-agent test    # 包级 vitest（含 bundled 技能校验 skill.spec.ts）
```

发布走仓库 tarball 闸门：`pnpm run publish:plugin -- --dir downstream/packages/plugins/proactive-agent`。
