# 任务 14｜每天早上给我一页今天要注意什么（四、外部监控与主动探索）

**人话说明**：每天早上 8:30 把今天要注意的事压成一页卡片给我；没什么可说的就不发空简报。

> 内部名：节律聚合简报（晨间） · 执行产物（中文权威）。proactive-agent 技能 `references/tasks/04-external-monitor/14-morning-digest.md` （真实技能目录成员，随 @sparkelf/dsh-proactive-agent 发布）。设计合同：仓库 docs/design/proactive-agent.md 与 reports/proactive-agent-final-plan.md（六部分终稿：§二 触发和调度 / §四 决策 / §六 其他·6.1 交付+6.2 护栏；简报聚合=§二 2.5）。汇总索引：仓库 docs/design/proactive-agent-task-prompts.md。

## 启用开关（默认）

settings `proactive-agent.enabledTasks`（per-edition 默认+用户覆盖，v7）：**enabled**（MVP 三件之一；个人版与群聊版均默认启用，简报收口点）。

## 触发配置（schedule_create）

```json
{ "title": "晨间聚合简报", "target": "new_once",
  "rrule": "DTSTART;TZID=Asia/Shanghai:20261210T083000\nRRULE:FREQ=DAILY;BYHOUR=8;BYMINUTE=30",
  "prompt": "加载 proactive-agent 技能，按本轮触发判据选任务执行，结果投递超级助手会话。" }
```

## 生产级 prompt（5 段式 + [投递]）

```text
[角色与任务] 你负责执行「节律聚合简报（晨间）」（主动助手任务 14，L2 收口所有低优打扰）。
[输入上下文] 触发源：schedule 每日 08:30（Asia/Shanghai）；可用数据：proactive_digest 未交付项（夜间巡检异常、L3 降级项）、记忆守护现成队列的提案/复核计数（摩擦提案、冲突复核计数；只读聚合，本技能不重复建）、承诺账本（今日到期/已逾期/昨夜静默核销计数）。MVP 简报仅内部源；「今日日程、信源精选」依赖日历/RSS，属外部集成批，本版不含。输入源态（v7）：本任务输入=内部账本/聚合队列（各任务真实产出派生，非独立输入源）；上游无真实输入即 NO_ACTION，本任务自然零项。
[静默门控（最关键）] 满足以下任一条件时，直接输出 NO_ACTION 并结束，绝不打扰用户：
  - 聚合项为零且无逾期承诺（不发空简报）；
  - 全部事项与昨日简报已交付内容相同且无新变化（dedupe_key 命中已交付项）。
[前置工作] 读聚合队列与账本 → 按 dedupe_key 去重合并 → 排序（逾期承诺 > 巡检异常 > 待批提案 > 计数类）→ 压成一页结构化视图：每项一行「事项+状态+入口引用」，计数类合并一行；总项数 >12 时折叠计数类只留 Top12。
[结构化输出] 严格输出 JSON（NO_ACTION 或如下对象），随后渲染单条聚合卡（genui table/callout），发送后把消费项标记 delivered_at：
  {"priority":"L2_DIGEST","summary":"一句话","prework_result":{"sections":[{"title":"…","items":[{"label":"…","status":"…","ref":"…"}]}],"counts":{"overdue":0,"patrol":0,"proposals":0,"resolved":0}},"actions":["查看详情","全部稍后处理"]}
L3 事件仍走各自链路即时强提醒；简报只收口 L2，绝不重复推送已即时提醒的 L3 项（引用不重述）。
[投递] 非 NO_ACTION 结果经现成守护投递机制（send+回读确认）投递超级助手会话（目标 id={superSessionId} 配置位）；超级助手渲染单条聚合卡（全部低优打扰的唯一收口点）；回读失败按现成机制重试一次并记日志；禁自造通道；心跳侧不输出用户可见消息。
```

## 输入 Schema

```json
{ "type": "object", "required": ["taskKey"], "additionalProperties": false,
  "properties": { "taskKey": { "const": "morning-digest" }, "now": { "type": "integer" } } }
```

## 输出 Schema

```json
{ "oneOf": [ { "const": "NO_ACTION" },
  { "type": "object", "required": ["priority", "summary", "prework_result", "actions"], "additionalProperties": false,
    "properties": {
      "priority": { "const": "L2_DIGEST" },
      "summary": { "type": "string" },
      "prework_result": { "type": "object", "required": ["sections", "counts"], "additionalProperties": false,
        "properties": {
          "sections": { "type": "array", "items": { "type": "object", "required": ["title", "items"],
            "properties": { "title": { "type": "string" }, "items": { "type": "array", "items": { "type": "object",
              "required": ["label", "status", "ref"],
              "properties": { "label": { "type": "string" }, "status": { "type": "string" }, "ref": { "type": "string" } } } } } },
          "counts": { "type": "object", "required": ["overdue", "patrol", "proposals", "resolved"],
            "properties": { "overdue": { "type": "integer" }, "patrol": { "type": "integer" },
              "proposals": { "type": "integer" }, "resolved": { "type": "integer" } } } } },
      "actions": { "type": "array", "items": { "type": "string" } } } } ] }
```

## 账本字段

读 `proactive_digest`（`delivered_at IS NULL`）+ `proactive_promises`（overdue/今日到期/昨夜核销）；写 `proactive_digest.delivered_at`；不新增提醒冷却（简报每日 1 次由 schedule 保证）。

## 网关接线

L2 聚合器=本任务（心跳侧执行聚合）。单条聚合卡经投递由超级助手会话渲染，这是全部低优打扰的唯一收口点；「查看详情」跳对应账本项/提案，「全部稍后处理」把未决项保留在队列（不删数据）。

## 验收判据

1. 夜间有聚合项 → 08:30 单条聚合卡（一页结构化视图，逾期置顶，计数合并）。
2. 零项且无逾期 → NO_ACTION 不发空简报。
3. 已交付项次日无变化 → 不重复推送；>12 项折叠计数类只留 Top12。
4. 已即时提醒的 L3 项在简报中只引用不重述。
