# Host 级定时任务

[English](schedule.md) | 中文

Schedule 拥有 Host 级定时任务，在选定时间或按重复规则向既有或新创建的 Session 投递指令。[Host 自有存储](../../.agents/notes/implemented/architecture/2026-09-16-host-schedule-storage.zh.md)、[Session 目标](../../.agents/notes/implemented/architecture/2026-09-17-standalone-schedules.zh.md)与[类型化规则存储](../../.agents/notes/implemented/architecture/2026-10-21-schedule-rule-storage.zh.md) Agent Note 负责持久化、交付与循环，[显式时区边界](../../.agents/notes/implemented/simplification/2026-08-09-explicit-schedule-time-zone.zh.md) 负责浏览器本地解释。本页记录 [`packages/schedule/schedule/src/types.ts`](../../packages/schedule/schedule/src/types.ts) 中的持久与面向模型类型；[包 README](../../packages/schedule/schedule/README.zh.md) 负责组合、工具行为与确切的提醒 framing。

<a id="durable-records"></a>
## 持久记录

`ScheduleId` 是[品牌化 id](core.zh.md#branded-ids)，由 Host 生成的规范身份，在整个 Host 内唯一且绝不复用。任务记录七种计时 kind 之一：正的安全整数 `after_seconds` 延时、显式的绝对 `at` 目标、至少一分钟的安全整数 `every_seconds` 间隔、每日本地墙钟时间、每周本地时间与星期集合、五字段 cron 表达式，或 RFC 5545 RRULE。创建操作会将每个初始目标规范化为使用四位年份的 RFC 3339 UTC `scheduledAt`；`after` 记录保留提交的延时，`at` 记录只存储结果时点，循环记录保留其规则与下一个目标。`ScheduleRecord` 是一次性与循环变体的联合；`RecurringScheduleRecord` 联合 `EveryScheduleRecord`、`DailyScheduleRecord`、`WeeklyScheduleRecord`、`CronScheduleRecord` 与 `RRuleScheduleRecord`。daily 与 weekly 记录保留带显式 IANA 时区的本地墙钟时间，cron 保留带时区的五字段 Vixie 表达式，RRULE 保留一条规范化 DTSTART 行与一条 RRULE 行；缺口跳过日期，重叠使用较早时点。

```ts type-equiv
/** Durable one-shot reminder created from a positive delay. */
interface AfterScheduleRecord {
  /** Globally unique task identity. */
  readonly id: ScheduleId
  /** Rule discriminator for a delayed one-shot reminder. */
  readonly kind: 'after'
  /** Required stored task name; already trimmed, non-empty, and at most 120 characters. */
  readonly title: string
  /** Trimmed reminder content supplied at creation. */
  readonly prompt: string
  /** Positive safe-integer delay accepted at creation. */
  readonly afterSeconds: number
  /** Four-digit-year RFC 3339 UTC target. */
  readonly scheduledAt: string
}
```

```ts type-equiv
/** Durable one-shot reminder created from an absolute instant. */
interface AtScheduleRecord {
  /** Globally unique task identity. */
  readonly id: ScheduleId
  /** Rule discriminator for an absolute one-shot reminder. */
  readonly kind: 'at'
  /** Required stored task name; already trimmed, non-empty, and at most 120 characters. */
  readonly title: string
  /** Trimmed reminder content supplied at creation. */
  readonly prompt: string
  /** Four-digit-year RFC 3339 UTC target. */
  readonly scheduledAt: string
}
```

```ts type-equiv
/** Durable fixed-rate reminder aligned to creation or its most recent interval edit. */
interface EveryScheduleRecord {
  /** Globally unique task identity. */
  readonly id: ScheduleId
  /** Rule discriminator for a fixed-rate recurring reminder. */
  readonly kind: 'every'
  /** Required stored task name; already trimmed, non-empty, and at most 120 characters. */
  readonly title: string
  /** Trimmed reminder content supplied at creation. */
  readonly prompt: string
  /** Fixed safe-integer interval, never below one minute. */
  readonly everySeconds: number
  /** Next anchor-aligned occurrence while active, or final occurrence when inactive. */
  readonly scheduledAt: string
}
```

```ts type-equiv
/** One-shot task variants. */
type OneShotScheduleRecord = AfterScheduleRecord | AtScheduleRecord
```

```ts type-equiv
/** Current timing records; every kind is authoritative and uses the normal evaluator. */
type ScheduleRecord = OneShotScheduleRecord | RecurringScheduleRecord
```

## 绝对时间输入

`at` 选择器可以是严格且带偏移量的 RFC 3339 字符串，也可以是精确的本地日历对象。本地形式让这种解释在工具边界保持显式：

```ts type-equiv
/** Structured local-calendar input accepted by creation and timing edits. */
interface LocalAtInput {
  /** Four-digit ISO calendar date. */
  readonly date: string
  /** Local wall-clock time with optional one-to-three digit milliseconds. */
  readonly time: string
  /** Explicit UTC or IANA Area/Location zone. */
  readonly time_zone: string
}
```

```ts type-equiv
/** Absolute selector accepted by creation and timing edits. */
type AtInput = string | LocalAtInput
```

官方 Web overlay 会为每条提示词采样浏览器的 IANA 时区。当 open turn 只有一个无歧义的浏览器时区时，Time-context 会告诉模型按该请求本地时区解释未明确限定时区的自然语言日期和时间；浏览器时区混合或缺失时，则告诉模型询问用户。该指引不是持久 Session 默认值：模型仍必须在字符串形式中传入偏移量，或在本地形式中传入 `time_zone`；Schedule 绝不会读取浏览器、Session、进程或模型上下文。

Schedule 会拒绝无效偏移量与时区、不带偏移量的字符串、非未来目标，以及落在夏令时缺口内的本地时间。遇到夏令时重叠时，会选择第一次出现的较早时点。创建成功后只存储规范化后的 UTC `scheduledAt`，因此回放绝不依赖环境时区状态。

## 循环与追补

`every_seconds` 是每条记录单独拥有且至少为 60 秒的间隔，以创建或最近一次间隔编辑为锚点。已提交的目标即使在新时区数据会以不同方式解析规则时仍保持到期；只有后续目标使用新数据。Schedule 会拒绝运行频率高于支持范围的固定速率或 RRULE 规则（`frequency_too_high`）。

运行时保持仅最新追补：投递交付判断时刻或之前最新的一次触发，并推进到下一个未来触发，而不枚举、持久化或回放错过的间隔。已耗尽的规则以 `ended` 状态保留存储；暂停的任务没有 timer。如果下一个目标无法落在四位数年份的 UTC 范围内，最后一次交付将结束该记录。

## 持久变更与回放

当前 Host 任务持久化于版本化的 `schedule` 存储域（版本 2，兼容版本 1），其整体单元布局是权威的：JSON 后端将不可读文件、畸形文档、不支持版本或无效任务作为完整加载失败拒绝，而非解释为删除。任务比 Agent 存活更久并按 id 管理；不运行启动迁移。版本 1 的 `schedule/change` 会话事件是保留在会话事件类型中的冻结历史联合：create 存储 `LegacyScheduleRecord`（标题出现之前的 `after`/`at`/`every` 形状），delete 与一次性 dispatch 是终结性且仅含 id 的转换，Every dispatch 携带用于选择最新到期触发的墙钟判断时刻，`run` 追加一条持久 `ScheduleRunRecord` 回执，run-log projection 由其派生近期运行。这些历史事件绝不会成为 Host 任务。dispatch 表示交付已同步入队，而不表示模型答复成功或用户已读取。

```ts type-equiv
/** Historical Session-local reminder creation. */
interface ScheduleCreateChange {
  readonly version: 1
  readonly operation: 'create'
  readonly schedule: LegacyScheduleRecord
}
```

```ts type-equiv
/** Historical Session-local reminder deletion. */
interface ScheduleDeleteChange {
  readonly version: 1
  readonly operation: 'delete'
  readonly id: ScheduleId
}
```

```ts type-equiv
/** Historical one-shot reminder dispatch. */
interface OneShotScheduleDispatchChange {
  readonly version: 1
  readonly operation: 'dispatch'
  readonly id: ScheduleId
}
```

```ts type-equiv
/** Historical fixed-rate reminder dispatch. */
interface EveryScheduleDispatchChange {
  readonly version: 1
  readonly operation: 'dispatch'
  readonly id: ScheduleId
  /** Wall-clock decision time used to select the latest due occurrence. */
  readonly acceptedAt: string
}
```

```ts type-equiv
/** Frozen dispatch variants in historical Session logs. */
type ScheduleDispatchChange = OneShotScheduleDispatchChange | EveryScheduleDispatchChange
```

```ts type-equiv
/**
 * Version-1 Schedule mutation union retained in Session event types.
 *
 * Create, delete, and dispatch stay frozen historical variants; `run` appends a
 * durable receipt the run-log projection derives recent runs from.
 */
type ScheduleChange =
  | ScheduleCreateChange
  | ScheduleDeleteChange
  | ScheduleDispatchChange
  | ScheduleRunChange
```

严格 decoder 与 fold 会拒绝未知版本、额外字段、复用 id、不匹配的一次性提醒或 Every dispatch 形状，以及针对非活动记录的 delete 或 dispatch 转换；畸形持久数据报告 `corrupt_schedule_log`。普通 Session 折叠完整历史事件流。fork 只折叠精确 `inheritedEventCount` 位置及其后的事件，因此保留历史，但不会接管父 Session 的活动提醒。Projection 初始化会在不可变 header 旁接收该 cut，复用共享 transition，并持久化 cut、活动记录与已使用 id 历史，使缓存恢复继续保持严格回放。`schedule/change` 声明和源码位置也编入[持久化目录](../persistence-catalog.zh.md#schedulechange--log-only)。

## 活动视图与管理

管理读取与写入绝不激活目标 Session；只有交付会创建或恢复 Session。Host 级目录值将持久记录与其交付目标及当前生命周期状态组合起来。

```ts type-equiv
/** Browser-safe Host task state. */
type ScheduleCatalogEntry = ScheduleRecord & {
  /** Destination of the next delivery. */
  readonly target: ScheduleTarget
  /**
   * Sessions told about later changes while their Agent is live: the creating and editing Agent Sessions and each
   * existing or reserved target Session. Sessions created by a `new` target are excluded.
   */
  readonly involvedSessionIds: SessionId[]
  /** Only `active` tasks have a timer obligation; `paused` and `ended` tasks stay visible. */
  readonly status: 'active' | 'paused' | 'ended'
  /** Canonical UTC creation time. */
  readonly createdAt?: string
  /** Canonical UTC time of the latest stored change; editors send it back as `expectedUpdatedAt`. */
  readonly updatedAt?: string
  /**
   * The latest delivery is queued or running in its reused target Session; a `new` target, whose deliveries run beside one
   * another, never sets it.
   */
  readonly executionActive?: true
  /** End of the minimum delivery interval, present while it remains in the future. */
  readonly deliveryFloorEndsAt?: string
  /** Most recent durably acknowledged inbox delivery, when available. */
  readonly lastDelivery?: ScheduleDeliveryReceipt
}
```

`target` 是存储的交付目的地（`session`、`new_once` 或 `new`），独立于管理该任务的 Session。`involvedSessionIds` 按首次涉及顺序列出创建与编辑 Agent Session 以及每个既有或预留目标 Session；`new` 目标创建的 Session 不计入。只有 `active` 任务承担 timer 义务；`paused` 与 `ended` 任务保持可见。`executionActive` 标记最新交付正在复用目标 Session 中排队或运行，`new` 目标绝不设置它。`deliveryFloorEndsAt` 是最小交付间隔仍在未来时的结束时刻，`lastDelivery` 是最近一次持久确认的收件箱交付。

生成的[工具目录](../tool-catalog.zh.md#deepseek-aidsh-tool-schedule)负责 `schedule_create`、`schedule_list`、`schedule_view` 与 `schedule_edit` 的参数与结果 schema。共享管理 API 将变更与到期交付串行化于一条 FIFO 队列；读取绝不激活目标 Session。稳定输入错误代码为 `invalid_prompt`、`invalid_selector`、`invalid_rule`、`invalid_time_zone`、`not_future`、`time_out_of_range`、`frequency_too_high`、`subagent_session` 与 `internal_error`；畸形持久数据报告 `corrupt_schedule_log`。Remote 结果另携带 `schedule_not_found`、`schedule_conflict` 与 `schedule_execution_pending`，Remote 输入或目的地失败报告 `schedule/input-invalid` 或 `schedule/target-archived`。

## 只读 Web 目录

Web UI 读取共享 Host 目录快照（`catalog()`，一个 `ScheduleCatalogEntry[]`）而不读取 Session 日志；Sidebar Session 行时钟标记及其 hover 都读取该快照。shipped Web 组合将 [`dsh-client-ui-schedule`](../../packages/client/ui-schedule/README.zh.md) 与 Host Schedule 一同挂载，其 Automation 任务侧边栏入口打开任务列表而不选择或激活 Session；[`dsh-client-ui-workspace`](../../packages/client/ui-workspace/README.zh.md) 拥有列表行呈现。目录表示当前任务状态与最新确认交付，绝不表示模型执行完成；到期交付通过接收 Session 的普通对话出现。

<a id="live-delivery"></a>
## Live 交付

进程内运行时根据存储的任务派生最早 timer，并在每次有界等待后重新读取墙钟。cold Session 不执行任何工作；Host 必须运行才能交付。同一任务的每次交付（定时或手动）至少在前一次交付的触发之后 60 秒到来；`new` 目标每次交付都创建 Session，使用可配置的 `newSessionIntervalSeconds` 下限（默认 60）。交付到复用 Session（`session` 或 `new_once`）的任务会持有其执行槽直到目标 Agent idle，期间到期的触发合并为一次稍后交付，因此该 Session 对该任务至多有一个待处理交付；`new` 目标不持有槽，其启动彼此并行运行，之间只有交付间隔。带 `session` 目标的到期任务每个目标 Session 共享一条消息，After 与 At 任务除外。

交付先解析目标，将消息持久化到 Session 收件箱，再写入任务回执。收件箱持久化先于任务 put，因此两个存储之间的崩溃可能重复消息，交付是至少一次而非恰好一次。已归档的目的 Session 会被拒绝（`schedule/target-archived`）。手动 run 与定时交付共享目标解析、交付间隔、收件箱持久化、回执与涉及更新，但保留下一个触发与状态。在提交的 create、update 或 delete 之后，Schedule 在自己的链上排队变更通知：除执行者外每个已加载 Agent 的涉及 Session 会收到一条 `schedule` 来源消息，用于其下一个模型步骤而不启动轮次，`schedule/changed` 告诉客户端重新获取目录。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxschedule--scheduleservice"></a>

### `ctx.schedule` — `ScheduleService`

Shared management service; reads and management writes never activate a Session, and only delivery creates or resumes one.

`sessionPersistence` supplies header-only target validation and the `session/flush` listener that acknowledges durable inbox delivery through `ctx.sessions.flush()`.

```ts cordis-catalog
/**
 * Deliver an observation to an existing task without consuming its scheduled occurrence.
 * @param id - Task to deliver to.
 * @param candidate - Observed text to send alongside the stored instruction; its JSON string must fit in 10 MiB of UTF-8.
 * @returns Resolves when the Session inbox and task receipt are both persisted, not when the model responds.
 * @throws SOURCE_INPUT_TOO_LARGE before delivery if the encoded text exceeds the limit.
 * Submission also rejects if the caller is disposed, the runtime or task is unavailable, or delivery fails.
 * A receipt write can fail after the inbox is persisted; submission does not retry.
 */
async submit(id: ScheduleId, candidate: AutomationCandidate): Promise<void>

/** Read effective delivery limits without loading or activating a task.
 * @returns The configured minimum spacing between deliveries that each create a Session, in seconds.
 */
@Remote('deliveryLimits') deliveryLimits(): { readonly newSessionIntervalSeconds: number }

/**
 * Create one task with a Host-generated identity for a human Remote caller.
 * @param request - Title, prompt, recurrence, and delivery destination.
 * @param signal - Cancellation checked before the durable write begins, including after FIFO waits.
 * @returns The stored task. Cancellation does not roll back an in-flight write.
 */
@Remote('create') async remoteCreate(request: ScheduleCreateRequest, signal?: AbortSignal): Promise<ScheduleCatalogEntry>

/**
 * Create one task and record the acting Agent's Session as involved; the Remote form omits that Session.
 *
 * The record is built from the clock reading taken before the request joins the serialized queue. A `session`
 * target must exist and must not belong to a delegated child; a `new_once` target reserves its Session identity.
 * @param request - Title, prompt, recurrence, and delivery destination.
 * @param actorSessionId - Session of the acting Agent, or undefined for a human caller.
 * @param signal - Cancellation checked before the durable write begins, including after FIFO waits.
 * @returns The stored task. Cancellation does not roll back an in-flight write.
 */
async create( request: ScheduleCreateRequest, actorSessionId?: SessionId, signal?: AbortSignal, ): Promise<ScheduleCatalogEntry>

/**
 * Read one page of Host tasks without activating target Sessions.
 * @param request - Optional activity filter, page size, and offset.
 * @returns The requested page and total matching task count.
 */
async list(request: ScheduleListRequest = {}): Promise<ScheduleListResult>

/**
 * Remote form of the shared Host-wide list.
 * @param request - Optional activity filter, page size, and offset.
 * @returns The requested page and total matching task count.
 */
@Remote('list') async remoteList(request: ScheduleListRequest): Promise<ScheduleListResult>

/**
 * Read every Host task without a page bound or Session activation.
 * @returns All tasks, active first, with target and execution metadata.
 */
@Remote('catalog') async catalog(): Promise<ScheduleCatalogEntry[]>

/**
 * Read one task without activating its target Sessions.
 * @param request - Task identity.
 * @returns The task, or a non-mutating miss.
 */
@Remote('view') async view(request: ScheduleViewRequest): Promise<ScheduleViewResult>

/**
 * Read one page of saved deliveries without activating or reading a target Session.
 * @param request - Task identity, explicit page size, and optional exclusive cursor.
 * @returns Newest-first saved deliveries, or a task/cursor lookup failure.
 */
async history(request: ScheduleDeliveryHistoryRequest): Promise<ScheduleDeliveryHistoryResult>

/**
 * Remote form of the target-based {@link ScheduleService.history}; an invalid limit rejects with
 * `schedule/input-invalid`.
 * @param request - Task identity, explicit limit, and optional exclusive message cursor.
 * @returns Newest-first deliveries in append order, or a task/cursor lookup failure.
 */
@Remote('history') async remoteHistory(request: ScheduleDeliveryHistoryRequest): Promise<ScheduleDeliveryHistoryResult>

/**
 * Deliver one task now without consuming or moving its scheduled occurrence; an archived destination Session rejects
 * with `schedule/target-archived`.
 * @param request - Task identity.
 * @param signal - Cancellation checked after entering the delivery transaction and before delivery.
 * @returns Task state after Session persistence acknowledged the delivery, `schedule_execution_pending` while
 * another execution of the task is queued, running, or inside its delivery floor, or a non-mutating miss.
 */
@Remote('run') async run(request: ScheduleRunRequest, signal?: AbortSignal): Promise<ScheduleRunResult>

/**
 * Delete every ended Host task, leaving active tasks armed.
 *
 * Ended tasks never schedule another delivery, so the removal changes no pending
 * target and no timer is recomputed. Rows are enumerated and removed in one FIFO
 * slot, so a delivery ordered behind this call ends its task after the
 * enumeration rather than during it. The batch is one domain write: a normal
 * failure rejects with every listed row still stored, while a backend
 * `unknown-state` failure may have removed rows and quarantines the Host
 * domain, so later schedule operations reject until the domain is reopened.
 * A successful nonempty batch emits `schedule/changed` without Agent notices.
 * A rejected batch announces `schedule/changed` because it does not establish
 * which rows landed, and clients then re-read the catalog.
 * @returns Count of removed rows; zero when the Host held no ended task.
 */
@Remote('deleteInactive') async deleteInactive(): Promise<ScheduleDeleteInactiveResult>

/**
 * Update or delete one task for a human Remote caller; an invalid patch rejects with `schedule/input-invalid`.
 * @param request - Task identity and one update or delete operation.
 * @param signal - Cancellation checked before the durable write begins, including after FIFO waits.
 * @returns The updated task, the deletion outcome, or a non-mutating miss or conflict.
 */
@Remote('edit') async remoteEdit(request: ScheduleEditRequest, signal?: AbortSignal): Promise<ScheduleEditResult>

/**
 * Update or delete one task and record the acting Agent's Session as involved; the Remote form omits that Session.
 *
 * An update applies every patch field in one write and recomputes the next occurrence when the rule changes or
 * the task resumes. A supplied `expectedUpdatedAt` that differs from the stored value returns `schedule_conflict`.
 * @param request - Task identity and one update or delete operation.
 * @param actorSessionId - Session of the acting Agent, or undefined for a human caller.
 * @param signal - Cancellation checked before the durable write begins, including after FIFO waits.
 * @returns The updated task, the deletion outcome, or a non-mutating miss or conflict.
 */
async edit( request: ScheduleEditRequest, actorSessionId?: SessionId, signal?: AbortSignal, ): Promise<ScheduleEditResult>
```

Types: [SessionId](core.zh.md)

Source: [`packages/schedule/schedule/src/index.ts`](../../packages/schedule/schedule/src/index.ts)

<a id="schedule-events"></a>

### `schedule/*` events

<a id="schedulechanged--emit"></a>

#### `schedule/changed` — emit

Durable task set changed; clients refetch global task and Session-active catalogs.

```ts cordis-catalog
/** Durable task set changed; clients refetch global task and Session-active catalogs.
 * @mode emit
 */
'schedule/changed'(): void
```

Source: [`packages/schedule/schedule/src/types.ts`](../../packages/schedule/schedule/src/types.ts)

<a id="scheduleresolve-agent--waterfall"></a>

#### `schedule/resolve-agent` — waterfall

Restore a reminder's Session through its embedding's owning controller. Call next() to use the Web Session controller.

```ts cordis-catalog
/**
 * Restore a reminder's Session through its embedding's owning controller.
 * Call next() to use the Web Session controller.
 * @param sessionId - Original Session receiving the reminder.
 * @mode waterfall
 */
'schedule/resolve-agent'(sessionId: SessionId, next: () => Promise<Agent>): Promise<Agent>
```

Types: [Agent](core.zh.md) · [SessionId](core.zh.md)

Source: [`packages/schedule/schedule/src/index.ts`](../../packages/schedule/schedule/src/index.ts)
<!-- END GENERATED cordis-surface -->
