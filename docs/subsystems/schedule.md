# Host Scheduled Tasks

English | [中文](schedule.zh.md)

Schedule owns Host-wide scheduled tasks that deliver an instruction to an existing or newly created Session at a chosen time or on a repeating rule. The [Host-owned storage](../../.agents/notes/implemented/architecture/2026-09-16-host-schedule-storage.md), [Session targets](../../.agents/notes/implemented/architecture/2026-09-17-standalone-schedules.md), and [typed rule storage](../../.agents/notes/implemented/architecture/2026-10-21-schedule-rule-storage.md) Agent Notes own persistence, delivery, and recurrence, and the [explicit time-zone boundary](../../.agents/notes/implemented/simplification/2026-08-09-explicit-schedule-time-zone.md) owns browser-local interpretation. This page records the durable and model-facing types from [`packages/schedule/schedule/src/types.ts`](../../packages/schedule/schedule/src/types.ts); the [package README](../../packages/schedule/schedule/README.md) owns composition, tool behavior, and the exact reminder framing.

## Durable records

`ScheduleId` is a [branded id](core.md#branded-ids), a Host-generated canonical identity unique across the Host and never reused. A task records one of seven timing kinds: a positive safe-integer `after_seconds` delay, an explicit absolute `at` target, a safe-integer `every_seconds` interval of at least one minute, a daily local wall-clock time, a weekly local time and weekday set, a five-field cron expression, or an RFC 5545 RRULE. Creation canonicalizes every first target into a four-digit-year RFC 3339 UTC `scheduledAt`; an `after` record retains its submitted delay, an `at` record stores only the resulting instant, and a recurring record retains its rule and next target. `ScheduleRecord` unions the one-shot and recurring variants; `RecurringScheduleRecord` unions `EveryScheduleRecord`, `DailyScheduleRecord`, `WeeklyScheduleRecord`, `CronScheduleRecord`, and `RRuleScheduleRecord`. Daily and weekly records keep a local wall-clock time with an explicit IANA zone, cron keeps a five-field Vixie expression with a zone, and RRULE keeps one normalized DTSTART line and one RRULE line; gaps skip a date and overlaps use the earlier instant.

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

## Absolute-time input

The `at` selector is either a strict offset-bearing RFC 3339 string or an exact local-calendar object. The local form keeps its interpretation explicit at the tool boundary:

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

The official Web overlay samples the browser's IANA zone for every prompt. Time-context tells the model to interpret otherwise-unqualified natural-language dates and times in that request-local zone when the open turn has one unambiguous browser zone; mixed or missing browser zones tell the model to ask. That guidance is not a durable Session default: the model must still pass an offset in the string form or `time_zone` in the local form, and Schedule never reads browser, Session, process, or model context.

Schedule rejects invalid offsets and zones, offset-free strings, non-future targets, and local times inside daylight-saving gaps. A daylight-saving overlap chooses its first, earlier instant. Successful creation stores only canonical UTC `scheduledAt`, so replay never depends on ambient time-zone state.

## Recurrence and catch-up

`every_seconds` is a per-record interval of at least 60 seconds, anchored to creation or its most recent interval edit. A committed target remains due even when newer time-zone data would resolve the rule differently; only later targets use that data. Schedule rejects a fixed-rate or RRULE rule that runs more often than supported (`frequency_too_high`).

The runtime keeps latest-only catch-up: it delivers the latest occurrence at or before the delivery decision and advances to the next future occurrence, without enumerating, persisting, or replaying missed intervals. An exhausted rule stays stored with `ended` status; a paused task has no timer. If the next target cannot fit in a four-digit UTC year, the final delivery ends the record.

## Durable changes and replay

Current Host tasks persist in the versioned `schedule` storage domain (version 2, compatible with version 1), whose whole-unit layout is authoritative: the JSON backend rejects an unreadable file, malformed document, unsupported version, or invalid task as a complete load failure rather than interpreting it as deletion. Tasks outlive Agents and are managed by id; no startup migration runs. The version-1 `schedule/change` Session event is a frozen historical union retained in Session event types: create stores a `LegacyScheduleRecord` (the pre-title `after`/`at`/`every` shapes), delete and one-shot dispatch are terminal id-only transitions, an Every dispatch carries the wall-clock decision time used to select its latest due occurrence, and `run` appends a durable `ScheduleRunRecord` receipt the run-log projection derives recent runs from. These historical events never become Host tasks. Dispatch means a delivery was synchronously queued, not that a model answer succeeded or the user read it.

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

The strict decoder and fold reject unknown versions, extra fields, reused ids, mismatched one-shot or Every dispatch shapes, and delete or dispatch transitions against inactive records; malformed durable data reports `corrupt_schedule_log`. A normal Session folds its complete historical event stream. A fork folds only events at or after its exact `inheritedEventCount`, so it retains history without adopting the parent Session's active reminders. Projection initialization receives that cut beside the immutable header, uses the shared transition, and persists the cut, active records, and used-id history so cached restore preserves strict replay. The `schedule/change` declaration and source location are also indexed in the [persistence catalog](../persistence-catalog.md#schedulechange--log-only).

## Active views and management

Management reads and writes never activate a target Session; only delivery creates or resumes one. The Host-wide catalog value combines the durable record with its delivery target and current lifecycle state.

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

`target` is the stored delivery destination (`session`, `new_once`, or `new`), independent of the Session that manages the task. `involvedSessionIds` lists the creating and editing Agent Sessions and each existing or reserved target Session in first-involvement order; Sessions a `new` target creates are excluded. Only `active` tasks carry a timer obligation; `paused` and `ended` tasks stay visible. `executionActive` marks the latest delivery queued or running in a reused target Session, which a `new` target never sets. `deliveryFloorEndsAt` is the end of the minimum delivery interval while it remains in the future, and `lastDelivery` is the most recent durably acknowledged inbox delivery.

The generated [tool catalog](../tool-catalog.md#deepseek-aidsh-tool-schedule) owns the argument and result schemas for `schedule_create`, `schedule_list`, `schedule_view`, and `schedule_edit`. The shared management API serializes mutations and due delivery in one FIFO queue; reads never activate target Sessions. Stable input error codes are `invalid_prompt`, `invalid_selector`, `invalid_rule`, `invalid_time_zone`, `not_future`, `time_out_of_range`, `frequency_too_high`, `subagent_session`, and `internal_error`; malformed durable data reports `corrupt_schedule_log`. Remote results additionally carry `schedule_not_found`, `schedule_conflict`, and `schedule_execution_pending`, and Remote input or destination failures report `schedule/input-invalid` or `schedule/target-archived`.

## Read-only Web catalog

The Web UI reads the shared Host catalog snapshot (`catalog()`, a `ScheduleCatalogEntry[]`) without reading a Session log; the Sidebar Session-row clock mark and its hover both read that snapshot. The shipped Web composition mounts [`dsh-client-ui-schedule`](../../packages/client/ui-schedule/README.md) with Host Schedule, and its Automation tasks sidebar entry opens the task list without selecting or activating a Session; [`dsh-client-ui-workspace`](../../packages/client/ui-workspace/README.md) owns list-row presentation. The catalog represents current task state and the latest acknowledged delivery, never model execution completion; due deliveries appear through the receiving Session's ordinary conversation.

## Live delivery

The process-local runtime derives its earliest timer from the stored tasks and rereads the wall clock after every bounded wait. Cold Sessions do no work; the Host must be running to deliver. Each delivery of one task, timed or manual, comes at least 60 seconds after the occurrence of the previous delivery; a `new` target, whose every delivery creates a Session, uses the configurable `newSessionIntervalSeconds` floor (default 60). A task delivered to a reused Session (`session` or `new_once`) holds its execution slot until the target Agent is idle, and occurrences due meanwhile coalesce into one later delivery, so that Session has at most one pending delivery of the task; a `new` target holds no slot and its launches run beside one another with only the delivery interval between them. Due tasks with a `session` target share one message per target Session, except After and At tasks.

Delivery resolves the target, persists the message to the Session inbox, then writes the task receipt. Inbox persistence precedes the task put, so a crash between the two stores can repeat a message and delivery is at-least-once rather than exactly-once. An archived destination Session is refused (`schedule/target-archived`). Manual run shares target resolution, the delivery interval, inbox persistence, the receipt, and the involvement update with timed delivery but keeps the next occurrence and status. After a committed create, update, or delete, Schedule queues a change notice on its own chain: each involved Session other than the actor whose Agent is loaded receives a `schedule`-sourced message for its next model step that does not start a turn, and `schedule/changed` tells clients to refetch the catalog.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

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

Types: [SessionId](core.md)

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

Types: [Agent](core.md) · [SessionId](core.md)

Source: [`packages/schedule/schedule/src/index.ts`](../../packages/schedule/schedule/src/index.ts)
<!-- END GENERATED cordis-surface -->
