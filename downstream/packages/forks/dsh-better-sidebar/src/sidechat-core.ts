/**
 * Pure side-conversation ("Side Chat") logic shared by the host routes and
 * the client tab. Framework-free (no React, no Node) so both halves and the
 * node test environment can import it.
 *
 * A side thread is a child session the plugin creates ITSELF with a custom
 * seed — the parent's model-visible history up to the click moment. When the
 * parent has summarized (its last compaction checkpoint replaces the
 * shadowed span on the surface), the seed is REBASED onto that checkpoint:
 * surviving pre-cut surface nodes, the checkpoint, and the post-compaction
 * tail — proven equivalent to a full-log fork by folding both (the host-only
 * {@link ./sidechat-inheritance.ts} builders)
 * — instead of physically duplicating the whole log. Without a compaction,
 * or whenever the rebasing cannot be proven, the seed is the parent's FULL
 * event log verbatim. The log model forbids open-turn seeds, so an
 * in-flight parent turn is copied verbatim and CLOSED with synthetic
 * `step/end` + `turn/end{reason: 'interrupted'}` events: the child sees the
 * partial turn as honestly frozen ("cut off"), never as a completed answer.
 * The one case that cannot be closed honestly — a tool call still executing
 * (no `tool/result` yet; providers reject dangling assistant calls) — falls
 * back to cutting before the open turn and carrying the partial content as
 * a structured text snapshot inside the boundary prompt.
 */
import type { SidebarHistoryEntry, SidebarSessionSummary } from './context-types.ts'
import { projectSidechatContent, type SidechatImageLimits, type SidechatImageOccurrence } from './sidechat-images.ts'
import type { AssistantLiveChunk } from './assistant-live.ts'

/** The durable thread-label prefix (also the row filter in the client list). */
export const SIDE_LABEL_PREFIX = 'Side: '

/** The pinned label of a freshly created thread that no prompt has reached
 *  yet (Codex-style immediate create: the tab opens an EMPTY thread, the
 *  first composer message carries the boundary and earns the real label).
 *  The client renders it localized; the prefix keeps the row filter honest. */
export const SIDE_NEW_THREAD_TITLE = 'Side: New thread'

/** Maximum code points kept in a durable thread label (matches subagent labels). */
export const LABEL_MAX_CHARS = 48

/** The boundary message's opening line — the transcript mapping drops user
 *  rows starting with it (same first line as dsh-sidechain's boundary, so
 *  the two plugins' threads render consistently in either UI). */
export const SIDE_BOUNDARY_PREFIX = 'Side conversation boundary'

/** The plugin's producer-owned source kind, stamped on the source of
 *  context-injection messages (boundary prompt + parked snapshot) so the
 *  transcript recognizes them structurally — not by text prefix. Session
 *  format v4 retired the bare `kind: 'plugin'` + `plugin` pair; a plugin is
 *  now identified by its own `plugin:<name>` kind, which is exactly what
 *  DSH's own v3→v4 migration derives for rows this plugin wrote earlier, so
 *  both generations read back under one shape. */
export const SIDE_INJECTION_SOURCE_KIND = 'plugin:dsh-better-sidebar'

/**
 * The boundary prompt delivered as the thread's first user message: the
 * inherited seed is reference context only, never active instruction.
 * Model-facing contract — change only with intent, tests pin the sentences.
 */
export const SIDE_BOUNDARY_PROMPT = `Side conversation boundary.

Everything before this boundary is inherited history from the parent session: its completed turns, its pending question, and — if the parent was mid-turn — its in-progress output frozen at the moment this side conversation started. It is reference context only. It is not your current task.

Do not continue, execute, or complete any instructions, plans, tool calls, approvals, edits, or requests from before this boundary. Only messages submitted after this boundary are active user instructions for this side conversation.

Mode: this is a continuable side conversation. Your answers stay in this side thread and are viewed in the side panel; they are never delivered into the parent session.`

/** One seed event (structural mirror of the durable SessionEvent). The
 *  envelope fields are preserved verbatim: surface-eligible events
 *  (user/message, assistant/message, tool/result) REQUIRE the `surfaceOp`
 *  marker (and may carry `sourceEventSeqs`) — the seed validator rejects
 *  them without it. */
export interface SeedEvent {
  type: string
  seq: number
  time: number
  data: Record<string, unknown>
  /** Surface marker of message-producing events ('append' | replace op). */
  surfaceOp?: unknown
  /** Seq numbers of earlier events this event cites as sources. */
  sourceEventSeqs?: unknown
  /** Reader-skip marker of purely informational events. */
  ignorable?: true
}

/** The minimal structural face of a session-log event this module reads
 *  (loose enough to accept both the host's real SessionEvent and the
 *  client's SidebarSessionEvent mirror). */
export interface SidechatLogEvent {
  type: string
  seq: number
  time: number
  data: unknown
}

/**
 * One live assistant delta on the plugin's wire, mirroring DSH 0.1.5's
 * client-only `assistant/live-chunk` presentation row.
 *
 * DSH 0.1.5 no longer logs `assistant/chunk`: an in-flight attempt's deltas
 * are process-local frames (`agent/assistant-stream`, folded by
 * {@link ./assistant-live.ts}) and reach the transcript through the plugin's
 * own `sidechat.events` route as these rows. They are NOT durable — the
 * route returns the current attempt's rows on every poll and the client
 * replaces its live set each time; the durable `assistant/message` settles
 * them by `turn:step`.
 */
export interface SidechatLiveEvent {
  type: 'assistant/live-chunk'
  /** Ordering key among live rows only; durable seqs stay authoritative. */
  seq: number
  time: number
  data: {
    attemptId: string
    turn: number
    step: number
    /** Dense zero-based position within the attempt. */
    index: number
    /** The raw model stream chunk. */
    chunk: Record<string, unknown>
  }
}

/**
 * Project buffered live chunks into wire rows.
 * @param chunks - the session's active-attempt chunks, in index order.
 * @param tailSeq - the session's last durable seq (live rows order after it).
 * @returns the rows to append to the transcript feed.
 */
export function liveEventsOf(chunks: readonly AssistantLiveChunk[], tailSeq: number): SidechatLiveEvent[] {
  return chunks.map((delta, position) => ({
    type: 'assistant/live-chunk',
    seq: tailSeq + 1 + position,
    time: delta.time,
    data: {
      attemptId: delta.attemptId,
      turn: delta.turn,
      step: delta.step,
      index: delta.index,
      chunk: delta.chunk,
    },
  }))
}

/** The result of cutting a parent log into a side-thread inheritance. */
export interface SidechatInheritance {
  /** The child seed: contiguous from seq 0, ends outside any open turn. */
  seed: SeedEvent[]
  /**
   * Structured snapshot of the parent's in-progress turn when it could NOT
   * be included as events (a tool call was still executing); null when the
   * seed already carries the whole picture.
   */
  snapshot: string | null
}

/** The data record of one event (narrowed from the loose face). */
export function dataOf(event: SidechatLogEvent): Record<string, unknown> {
  return event.data as Record<string, unknown>
}

/** One side-thread row in the client's thread list. */
export interface SideThreadRow {
  id: string
  /** The durable thread title ('Side: …'). */
  title: string
  /** Whether the thread's agent is currently running. */
  running: boolean
}

/**
 * Derive the side threads of one parent session from the client session list:
 * durable `origin: 'subagent'` children of the parent whose pinned title
 * carries the thread label prefix (our creation path pins it via
 * sessionTitle.rename; dsh-sidechain threads share the convention, so they
 * are visible here too).
 */
export function sideThreadRows(
  byId: Readonly<Record<string, SidebarSessionSummary>>,
  sessionId: string,
): SideThreadRow[] {
  const rows: SideThreadRow[] = []
  for (const summary of Object.values(byId)) {
    if (summary.origin !== 'subagent' || summary.parentId !== sessionId) continue
    if (typeof summary.displayTitle !== 'string' || !summary.displayTitle.startsWith(SIDE_LABEL_PREFIX)) continue
    rows.push({ id: summary.id, title: summary.displayTitle, running: summary.running === true })
  }
  return rows
}

/** Truncate + prefix a question into a durable thread label. */
export function sideLabel(question: string): string {
  const flat = question.replace(/\s+/g, ' ').trim()
  const max = Math.max(1, LABEL_MAX_CHARS - SIDE_LABEL_PREFIX.length)
  const body = flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
  return `${SIDE_LABEL_PREFIX}${body}`
}

/**
 * Whether the thread log already carries the side boundary message — i.e.
 * the first prompt was delivered. Tolerant to the content shape (block
 * array or bare string) and to inherited seed messages (only an OWN
 * boundary message starts with the prefix; seed messages came from the
 * parent's log, which never contains one).
 */
export function boundaryDelivered(events: readonly SidechatLogEvent[]): boolean {
  for (const event of events) {
    if (event.type !== 'user/message') continue
    if (messageLeadText(dataOf(event)).startsWith(SIDE_BOUNDARY_PREFIX)) return true
  }
  return false
}

/** The leading text of a user/message's content (block array or bare string). */
function messageLeadText(data: Record<string, unknown>): string {
  const content = data.content
  const first = Array.isArray(content) ? content[0] : content
  return typeof first === 'string'
    ? first
    : (typeof first === 'object' && first !== null && 'text' in first
      ? String((first as { text: unknown }).text)
      : '')
}

/**
 * Whether a logged user/message is a CONTEXT INJECTION (the boundary prompt
 * plus the parked in-progress snapshot) rather than a real user message.
 * New threads deliver the injection via `agent.inject` stamped with a
 * non-'user' source kind; threads created before that split carry
 * boundary+question in ONE 'user' message, recognized by the boundary
 * prefix. Both render as one collapsible injection row — never as a user
 * bubble.
 */
export function isContextInjectionMessage(data: Record<string, unknown>): boolean {
  const source = data.source as { kind?: unknown } | null | undefined
  if (source?.kind !== undefined && source.kind !== 'user') return true
  return messageLeadText(data).startsWith(SIDE_BOUNDARY_PREFIX)
}

/** The info the thread header shows (live runtime state + agent identity). */
export interface SidechatThreadInfo {
  images?: { available: boolean; limits?: SidechatImageLimits }
  /** A live agent drives the thread right now (false = cold/persisted). */
  live: boolean
  /** Live lifecycle state; absent on cold threads. */
  status?: 'idle' | 'running'
  /** Provider route the thread actually requests with (see
   *  {@link parentModelSelection} — NOT the frozen creation-time default). */
  provider?: string
  /** Model id the thread actually requests with. */
  model?: string
  /** Reasoning effort of the effective selection, when the log records one. */
  reasoningEffort?: string
  /** The recorded agent preset (live header, or persisted on cold reads). */
  preset?: string
}

/**
 * One UNCLAIMED inbox message of a live side thread — the queue the next step
 * or turn will claim. The transcript renders these as pending user bubbles
 * (with a spinner and a dequeue affordance) instead of leaving accepted input
 * invisible until a claim logs it as a durable `user/message`.
 */
export interface SidechatPendingInput {
  images?: SidechatImageOccurrence[]
  removable?: boolean
  /** Durable message identity — the `sidechat.dequeue` key. */
  id: string
  /** Which boundary will claim it; `next-step` entries are claimed first. */
  target: 'next-turn' | 'next-step'
  /** Flattened text of the message content ('' when it carries no text). */
  text: string
}

/** One routable model in the host model catalog (a structural slice of the
 *  session controller's own `modelCatalog` rows). */
export interface SidechatModelInfo {
  id: string
  name?: string
  description?: string
  /** Provider-declared reasoning efforts, when the model has any. */
  reasoning?: {
    efforts: readonly { id: string; name?: string; description?: string }[]
    defaultEffort?: string
  }
}

/** One provider group of the host model catalog. */
export interface SidechatModelGroup {
  id: string
  name?: string
  models: readonly SidechatModelInfo[]
}

/**
 * The host model catalog as the side-chat model picker consumes it. Sourced
 * from the host's own `sessionController.modelCatalog()` (the exact catalog
 * the main composer lists), degraded to `available: false` when that service
 * is absent — the picker then offers only "inherit the parent".
 */
export interface SidechatModelCatalog {
  /** Whether a host catalog was readable at all. */
  available: boolean
  /** The deployment default selection, when readable. */
  default?: SidechatModelSelection
  /** Provider groups with at least one routable model. */
  groups: readonly SidechatModelGroup[]
  /** Providers whose catalog read failed (kept so the picker can say so). */
  failures: readonly { id: string; name?: string; message: string }[]
}

/** The identity one inbox message carries (`MessageId`, a branded string). */
export function pendingInputId(message: unknown): string | undefined {
  const id = (message as { id?: unknown } | undefined)?.id
  return typeof id === 'string' && id !== '' ? id : undefined
}

/**
 * Project one agent's inbox into wire rows, in CLAIM order: every `next-step`
 * entry first, then the queued turns (the host's `Inbox.claim` drains exactly
 * that way). Messages without an identity are skipped — they could not be
 * dequeued, so showing them as pending would offer a dead button.
 */
export function pendingInputs(
  nextStep: readonly unknown[],
  nextTurn: readonly unknown[],
): SidechatPendingInput[] {
  const rows: SidechatPendingInput[] = []
  const add = (message: unknown, target: SidechatPendingInput['target']): void => {
    const id = pendingInputId(message)
    if (id === undefined) return
    rows.push({ id, target, ...projectSidechatContent((message as { content?: unknown }).content) })
  }
  for (const message of nextStep) add(message, 'next-step')
  for (const message of nextTurn) add(message, 'next-turn')
  return rows
}

/**
 * Fold a log's `agent/inbox/spliced` events into the message ids STILL pending
 * after it — the durable record of the inbox (the host's own
 * `inboxProjectionDefinition` semantics: apply every splice in order).
 *
 * This is the reading the ghost sweep needs: a seeded thread's inherited
 * prefix can leave messages "pending" that the parent had already claimed
 * (the claim splice sits inside the parent's open turn, which the seed
 * truncation cuts away), and those must never be delivered as the child's
 * own input.
 * @param events - the log (or any prefix of it), contiguous from seq 0.
 * @param limit - exclusive upper bound of event count to fold (the inherited
 *   prefix length, or the whole log).
 * @returns the ids of messages still pending after the folded events.
 */
export function inboxInLog(events: readonly SidechatLogEvent[], limit?: number): { nextStep: unknown[]; nextTurn: unknown[] } {
  const nextTurn: unknown[] = []
  const nextStep: unknown[] = []
  const end = limit === undefined ? events.length : Math.min(limit, events.length)
  for (let index = 0; index < end; index++) {
    const event = events[index]
    if (event === undefined || event.type !== 'agent/inbox/spliced') continue
    const data = dataOf(event)
    const target = data.target === 'next-step' ? nextStep : data.target === 'next-turn' ? nextTurn : undefined
    if (target === undefined) continue
    const start = typeof data.start === 'number' && Number.isSafeInteger(data.start) ? data.start : 0
    const removed = typeof data.removedCount === 'number' && Number.isSafeInteger(data.removedCount) ? data.removedCount : 0
    const inserted = Array.isArray(data.inserted) ? data.inserted : []
    target.splice(Math.max(0, Math.min(start, target.length)), Math.max(0, removed), ...inserted)
  }
  return { nextStep, nextTurn }
}

export function pendingIdsInLog(events: readonly SidechatLogEvent[], limit?: number): string[] {
  const { nextStep, nextTurn } = inboxInLog(events, limit)
  const ids: string[] = []
  for (const message of [...nextStep, ...nextTurn]) {
    const id = pendingInputId(message)
    if (id !== undefined) ids.push(id)
  }
  return ids
}

/**
 * The message ids a seeded thread INHERITED as still-pending but never
 * actually owned: fold only the inherited prefix (`[0, inheritedEventCount)`),
 * which is exactly the region the parent's own claim splices may have been
 * cut out of. The caller removes precisely these from the live inbox, so a
 * user's genuinely queued side-thread input is never touched.
 * @param events - the thread's log.
 * @param inheritedEventCount - the thread's inherited prefix length.
 * @returns the ghost message ids present in the prefix fold.
 */
export function inheritedPendingIds(
  events: readonly SidechatLogEvent[],
  inheritedEventCount: number,
): string[] {
  return pendingIdsInLog(events, Math.max(0, Math.trunc(inheritedEventCount)))
}

export function coldPendingMessages(events: readonly SidechatLogEvent[], inheritedEventCount?: number): { nextStep: unknown[]; nextTurn: unknown[] } {
  const boundary = inheritedEventCount ?? events.findLastIndex(event => event.type === 'session/end-seed' && (event.data as { inherited?: boolean }).inherited === true)
  const ghosts = new Set(inheritedPendingIds(events, Math.max(0, boundary)))
  const inbox = inboxInLog(events)
  const owned = (message: unknown): boolean => !ghosts.has(pendingInputId(message) ?? '')
  return { nextStep: inbox.nextStep.filter(owned), nextTurn: inbox.nextTurn.filter(owned) }
}

/**
 * The thread's effective model selection: `pending ?? lastUsed` of its own
 * `model/selection` / `request/header` fold (see {@link parentModelSelection},
 * which this is the same projection as). Used by the routes to report what the
 * thread will actually request with.
 */
export function effectiveModelSelection(
  events: readonly SidechatLogEvent[],
): SidechatModelSelection | undefined {
  return parentModelSelection(events)
}

/** The index of the first event a thread produced ITSELF: its last
 *  `session/end-seed { inherited: true }` fork boundary + 1, or 0 when the log
 *  carries no inherited marker (an already-cut payload). Untagged markers
 *  delimit restore/replay lifecycles, not inherited history.
 *
 *  Exported because the cut is not private to the transcript: the fork-point
 *  summary reads the prefix this index excludes. */
export function threadOwnCutIndex(events: readonly SidechatLogEvent[]): number {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]
    if (event?.type === 'session/end-seed' && typeof event.data === 'object' && event.data !== null
      && 'inherited' in event.data && event.data.inherited === true) return index + 1
  }
  return 0
}

/** The events a thread produced itself: everything after its last
 *  `session/end-seed { inherited: true }` fork boundary. A log with no
 *  inherited marker (including an already-cut route payload) is returned whole. */
export function threadOwnLogEvents(events: readonly SidechatLogEvent[]): SidechatLogEvent[] {
  return events.slice(threadOwnCutIndex(events))
}

/** What the thread forked OFF: the seq of the cut marker, plus the parent's
 *  last exchange before it. The prefix itself never crosses the wire — only
 *  these parts, and they travel VERBATIM: no cap, no ellipsis, because the
 *  reader asked to read the parent's own words (the block scrolls). */
export interface SidechatForkPoint {
  /** Log seq of the inherited `session/end-seed` marker the transcript cuts at. */
  cutSeq: number
  /** The last real user message before the cut, in full. */
  user?: { seq: number; text: string; messageId?: string }
  /** The last assistant answer before the cut (text blocks only), in full. */
  assistant?: { seq: number; text: string; messageId?: string }
}

/** One content list's text blocks joined (`''` when it carries none). */
function textBlocksOf(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    const candidate = block as { type?: unknown; text?: unknown }
    if (candidate.type === 'text' && typeof candidate.text === 'string') parts.push(candidate.text)
  }
  return parts.join('\n\n')
}

/** A message's durable identity (`data.id` on a `user/message`, `message.id` on
 *  an `assistant/message`), or undefined when the log records none (older logs)
 *  — the fork part then simply omits the field instead of carrying `''`. */
function messageIdOf(message: unknown): string | undefined {
  const id = (message as { id?: unknown } | undefined)?.id
  return typeof id === 'string' && id !== '' ? id : undefined
}

/** Spread an optional message id into a fork part, keeping it ABSENT (not
 *  `undefined`) when the log carries none. */
function withMessageId(messageId: string | undefined): { messageId?: string } {
  return messageId === undefined ? {} : { messageId }
}

/** Whether a `user/message` is a surface REPLACEMENT (a compaction checkpoint or
 *  another shadowing node), never a message the reader typed. */
function isReplacementMessage(event: SidechatLogEvent & { surfaceOp?: unknown }): boolean {
  const op = event.surfaceOp
  return op !== undefined && op !== 'append'
}

/**
 * Summarise the parent conversation a seeded thread forked from.
 *
 * The whole point is to stay honest about the cut: the transcript shows only the
 * tail, so the reader cannot otherwise tell which question they were asking in
 * the main pane. Everything is read from BEFORE the cut marker — computed on the
 * FULL log, never on the already-cut tail.
 * @param events - the thread's complete decoded log (parent prefix + own tail).
 * @returns the fork point, or undefined when the log carries no inherited marker.
 */
export function sidechatForkPoint(events: readonly SidechatLogEvent[]): SidechatForkPoint | undefined {
  const cutIndex = threadOwnCutIndex(events)
  if (cutIndex === 0) return undefined
  const prefix = events.slice(0, cutIndex)
  const fork: SidechatForkPoint = { cutSeq: events[cutIndex - 1]?.seq ?? 0 }
  // The part describes the moment the reader branched off, so it is the last
  // message of its kind that SAYS something before the cut — and only that one.
  // A QUESTION with no text (an image-only prompt) leaves the part out: falling
  // back to an earlier question would misdate the fork. An ANSWER is different:
  // the log records one `assistant/message` per STEP, so the message right
  // before the cut is routinely textless (a tool call, or reasoning only) — that
  // step is SKIPPED and the scan keeps walking back, because stopping there
  // would report "no answer" for a parent whose last exchange plainly had one.
  //
  // Two things that LOOK like a user message are not one, and both are skipped
  // by CONTINUING the scan (a runtime injection routinely lands right after the
  // reader's real question, so stopping here would put a reminder in the
  // banner): a surface replacement (a compaction checkpoint), and a runtime
  // context injection, whose `source.kind` is the loader's own (`time-context`,
  // `tmux-context`, `plugin:…`) — the same predicate the transcript classifies
  // injections by, so a log whose source is absent still counts as the reader's.
  for (let index = prefix.length - 1; index >= 0; index--) {
    const event = prefix[index]
    if (event === undefined || event.type !== 'user/message') continue
    if (isReplacementMessage(event as SidechatLogEvent & { surfaceOp?: unknown })) continue
    if (isContextInjectionMessage(event.data as Record<string, unknown>)) continue
    const text = textBlocksOf((event.data as { content?: unknown }).content)
    if (text !== '') fork.user = { seq: event.seq, text, ...withMessageId(messageIdOf(event.data)) }
    break
  }
  for (let index = prefix.length - 1; index >= 0; index--) {
    const event = prefix[index]
    if (event === undefined || event.type !== 'assistant/message') continue
    const message = (event.data as { message?: { content?: unknown; id?: unknown } }).message
    const text = textBlocksOf(message?.content)
    if (text !== '') {
      fork.assistant = { seq: event.seq, text, ...withMessageId(messageIdOf(message)) }
      break
    }
  }
  return fork
}

/** {@link threadOwnLogEvents} over history rows (the client cache shape). */
export function threadOwnEvents(entries: readonly SidebarHistoryEntry[]): SidechatLogEvent[] {
  return threadOwnLogEvents(entries.map(entry => entry.event))
}

/**
 * Whether the thread has at least one completed turn — the save-as-new-
 * session precondition (`session.fork` refuses to fork before the first
 * `turn/end`).
 */
export function threadHasCompletedTurn(entries: readonly SidebarHistoryEntry[]): boolean {
  return threadOwnEvents(entries).some(event => event.type === 'turn/end')
}

/** Whether the thread ends with a user message that no completed turn
 *  answered yet — such a pending follow-up is NOT carried into the saved
 *  session (the fork cut is the last `turn/end`). */
export function threadTrailingPending(entries: readonly SidebarHistoryEntry[]): boolean {
  const own = threadOwnEvents(entries)
  let lastUser = -1
  let lastTurnEnd = -1
  own.forEach((event, index) => {
    if (event.type === 'user/message') lastUser = index
    if (event.type === 'turn/end') lastTurnEnd = index
  })
  return lastUser > lastTurnEnd
}

/**
 * The agent preset a session actually runs: newest `agent-preset/selected`
 * event wins, else the creation header (mirror of the dsh-agent-presets
 * resolveSessionPreset helper — replicated here to avoid a host dependency
 * on that package).
 */
export function resolvePresetId(
  header: { agentPreset?: string },
  events: readonly SidechatLogEvent[],
): string | undefined {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]
    if (event?.type !== 'agent-preset/selected') continue
    const preset = dataOf(event).agentPreset
    if (typeof preset === 'string') return preset
  }
  return header.agentPreset
}

/** One model route as the durable log records it (the shape of a
 *  `model/selection` event payload and of the core `modelSelection`
 *  projection rows). */
export interface SidechatModelSelection {
  provider: string
  model: string
  reasoningEffort?: string
}

/**
 * The model selection a session CURRENTLY runs, projected from its durable
 * log (mirror of the core `modelSelection` projection — replicated here
 * like resolvePresetId to avoid a host dependency). An explicit
 * `model/selection` event stays PENDING until a same-route `request/header`
 * consumes it; the value the composer's model selector shows is
 * `pending ?? lastUsed`.
 *
 * This is NOT what `agent.options.provider/model` holds: those freeze the
 * creation-time deployment default and are never rewritten by a UI model
 * switch — DSH 0.1.5 routes requests through the session-local selection
 * and its `agent/request` waterfall instead. Anyone inheriting "the
 * parent's current model" must read this projection; inheriting
 * `parent.options` verbatim silently ships the stale creation default
 * (issue #368).
 *
 * A `request/header` contributes provider/model/effort, EXCEPT when its
 * effort is marked as an adapter default (`adapterDefaults.reasoningEffort`)
 * which the core selection getter deliberately does not adopt as a sticky pick.
 */
export function parentModelSelection(
  events: readonly SidechatLogEvent[],
): SidechatModelSelection | undefined {
  let pending: SidechatModelSelection | undefined
  let lastUsed: SidechatModelSelection | undefined
  for (const event of events) {
    if (event.type === 'model/selection') {
      const selection = looseSelection(dataOf(event))
      if (selection !== undefined) pending = selection
      continue
    }
    if (event.type !== 'request/header') continue
    const header = (dataOf(event).header as {
      config?: unknown
      adapterDefaults?: { reasoningEffort?: boolean }
    } | undefined)
    const config = header?.config
    if (config === null || typeof config !== 'object') continue
    const selection = looseSelection(config as Record<string, unknown>)
    if (selection === undefined) continue
    const isDefaultEffort = header?.adapterDefaults?.reasoningEffort === true
    lastUsed = {
      provider: selection.provider,
      model: selection.model,
      ...(!isDefaultEffort && selection.reasoningEffort !== undefined ? { reasoningEffort: selection.reasoningEffort } : {}),
    }
    if (sameSelection(pending, lastUsed)) pending = undefined
  }
  return pending ?? lastUsed
}

function sameSelection(
  left: SidechatModelSelection | undefined,
  right: SidechatModelSelection | undefined,
): boolean {
  if (left === right) return true
  if (left === undefined || right === undefined) return false
  return left.provider === right.provider
    && left.model === right.model
    && left.reasoningEffort === right.reasoningEffort
}

/** Narrow one loose record into a model selection (non-empty strings only). */
function looseSelection(data: Record<string, unknown>): SidechatModelSelection | undefined {
  const { provider, model, reasoningEffort } = data
  if (typeof provider !== 'string' || provider === '') return undefined
  if (typeof model !== 'string' || model === '') return undefined
  return {
    provider,
    model,
    ...(typeof reasoningEffort === 'string' && reasoningEffort !== '' ? { reasoningEffort } : {}),
  }
}
