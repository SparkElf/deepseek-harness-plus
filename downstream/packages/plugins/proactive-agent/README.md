# @sparkelf/dsh-proactive-agent

个人主动助手（Personal proactive agent）for DeepSeek Harness。一条常驻后台心跳会话 + 文件系统即状态的 `proactive-agent/` 账本 + 统一语义载荷投递，0 新表、不写记忆。

设计权威：`docs/design/proactive-agent.md` 与 `reports/proactive-agent-final-plan.md`（§二 触发和调度 / §四 决策 / §六 交付）。

## 它做什么

- **技能**：bundled `proactive-agent` 技能（25 件任务 reference，8 类文件夹），心跳会话按 schedule 唤醒加载执行；模型可调用性跟随 `proactive.enabled` 总开关。
- **调度**：`proactive:` 标题前缀的 schedule 集（heartbeat 30m 巡检 / digest 08:30 / friction 21:30 / idle-planner 03:00 / A2 周日 20:30，Asia/Shanghai），全部投同一常驻心跳会话——首条以 `new_once` 预留 session id，经 `sessionController.createSession` 认领后全部指向该 session（guardian-schedule 同型先例）。
- **目录账本**（`<usersRoot>/<userId>/proactive-agent/`，默认 `$DSH_HOME/.memory/users/local/proactive-agent/`，不在记忆扫描根）：
  - `proposals/{design,diff,skill,fix,misc,archive}` + `index.md` 清单；frontmatter 6 字段 `id/task/type/thread_ref/feedback/created_at`；零 status：feedback 空=待拍板，有值→archive，>90d→archive。
  - `reports/` 信息类产物；`summary/` 每次运行一份 md + `index.md`（含增量游标 cursor）；`inbox/` 不可信外部输入快照。
- **工具**：`proactive_deliver`（auto-resume 同型投递：withoutInitiator→resolveAgent→superseded→followup(agent-message)→flush）与 `proactive_ledger`（目录读写；总开关 off 时写被拒、读与用户 feedback 保留）。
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
| `cwd` | `''`→进程 cwd | 心跳会话工作目录 |
| `enabledTasks` | `['A1','A2','B1','14']` | 个人版默认启用集（per-edition+用户覆盖） |
| `archiveDays` | `90` | 待拍板提案归档窗 |

## 开发

```bash
pnpm --filter @sparkelf/dsh-proactive-agent build   # tsc 声明 + tsdown ESM
pnpm exec vitest run packages/proactive-agent --maxWorkers=1
node scripts/validate-skills.mjs packages/proactive-agent
```

发布走仓库 tarball 闸门：`pnpm run publish:package -- --dir packages/proactive-agent`。