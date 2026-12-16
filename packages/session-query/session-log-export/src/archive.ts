/**
 * Host-side session-log download: streams one ZIP archive whose files are the
 * sessions' logical session logs plus every referenced attachment. Each log
 * is read through a persistence read handle and serialized here as canonical
 * JSONL — one header line, then one line per validated event — so every
 * backend (JSONL, SQLite, future) exports identically. The root log uses the
 * current generation's canonical `session[.vN].jsonl` name; each subagent
 * descendant uses `subagents/<id>/session[.vN].jsonl`; each image referenced by any included log
 * under `media/<attachmentId>.<ext>` (content-addressed, so one archive never
 * duplicates a shared image); each generic file sits under
 * `files/<prefix>/<digest>/<name>` and streams from the attachment store. No
 * manifest is written; brief mode adds two reading summaries,
 * `timeline-summary.json` (terminal task trees) and `schedule-tasks.json`
 * (Host tasks involving the exported sessions), when they have content. Before each live session's log read, the SessionStore
 * flush barrier makes the current in-memory log durable; cold sessions need no
 * barrier. Request abort and response-consumer cancellation share one producer
 * signal and terminate the active compressor.
 * Compression runs on the host with fflate's streaming Zip API, so the archive
 * bytes are produced incrementally and the host never holds the whole archive
 * in one buffer; production waits for consumer pull whenever the response queue
 * reaches its byte high-water mark, so a slow consumer bounds accumulation to
 * the fixed 64 KiB response queue plus one synchronous fflate push.
 * @module
 */

import { Zip, ZipDeflate } from 'fflate'
import type { Context } from '@deepseek-ai/cordis'
import type {
  AttachmentStore, FileAttachmentRef, ImageAttachmentRef,
} from '@deepseek-ai/dsh-attachment'
import type { SessionLineageNode, SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import { SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import { sessionFormatLogFilename } from '@deepseek-ai/dsh-session-format'
import type { SessionEvent, SessionHeader, SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import type { SessionHandle, SessionPersistence } from '@deepseek-ai/dsh-session-persistence'
import { SessionPersistenceNotFoundError } from '@deepseek-ai/dsh-session-persistence'
import { DEFAULT_SESSION_LOG_EXPORT_MODE, type SessionLogExportMode } from './routes.ts'

/** Valid fflate DEFLATE levels accepted by session-log export. */
export type SessionLogCompressionLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9

/** Balanced default used when Session export configuration omits a compression level. */
export const DEFAULT_SESSION_LOG_COMPRESSION_LEVEL: SessionLogCompressionLevel = 6

/** The services a session-log export needs (the live-session store and schedule catalog are optional). */
export interface SessionLogExportDeps {
  readonly sessionQuery: SessionQueryEngine | undefined
  readonly sessionPersistence: SessionPersistence | undefined
  readonly attachments: AttachmentStore | undefined
  readonly sessions: SessionStore | undefined
  readonly schedule: ScheduleCatalogReader | undefined
}

/** The export services narrowed to the mounted ones streaming actually reads. */
export interface SessionLogExportReady {
  readonly sessionQuery: SessionQueryEngine
  readonly sessionPersistence: SessionPersistence
  readonly attachments: AttachmentStore
  readonly sessions: SessionStore | undefined
  readonly schedule: ScheduleCatalogReader | undefined
}

/**
 * Resolve the persistence, session-query, attachment, and optional schedule services a log export needs.
 * @param ctx - the composed host context.
 * @returns the export services (absent when the deployment does not mount them).
 */
export function sessionLogExportDeps(ctx: Context): SessionLogExportDeps {
  return {
    sessionQuery: ctx.get('sessionQuery'),
    sessionPersistence: ctx.get('sessionPersistence'),
    attachments: ctx.get('attachments'),
    sessions: ctx.get('sessions'),
    // The schedule service is optional and undeclared here; read it through the
    // global service store and narrow to the catalog-only consumer surface.
    schedule: ctx.get('schedule') as ScheduleCatalogReader | undefined,
  }
}

/**
 * Flush one currently live session through the store's authoritative durability
 * barrier immediately before its logical log is read. A cold or absent id has
 * no in-memory work to flush.
 * @param deps - export services, including the optional live-session store.
 * @param id - the session whose artifact is about to be read.
 * @param signal - optional cancellation observed around the flush barrier.
 */
export async function flushLiveSessionLog(
  deps: Pick<SessionLogExportDeps, 'sessions'>,
  id: SessionId,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted()
  const sessions = deps.sessions
  if (sessions === undefined) return
  const session = sessions.get(id)
  if (session === undefined) return
  await sessions.flush(session)
  signal?.throwIfAborted()
}

/** One exported file: a serialized session log or one referenced attachment object. */
export type SessionLogZipEntry =
  | { readonly path: string; readonly content: string }
  | { readonly path: string; readonly data: Uint8Array }
  | { readonly path: string; readonly chunks: AsyncIterable<Uint8Array> }

/** The current generation's canonical base filename for every exported session log. */
export const SESSION_LOG_FILENAME = sessionFormatLogFilename(SESSION_FORMAT_VERSION)

/** Assistant content blocks a brief export keeps: visible text and durable attachment references. */
const BRIEF_ASSISTANT_BLOCKS: ReadonlySet<string> = new Set(['text', 'image', 'file'])

/**
 * Reduce one log to its brief export events. Kept verbatim: every `user/message`
 * (human input, agent-message relay, subagent settlement notices, and schedule
 * deliveries), every `agent/inbox/spliced` semantic inbox event, and every
 * `schedule/change` event. Kept as ignorable Timeline plugin records: every
 * `plugin:timeline/*` record, with the captured model request stripped from
 * `plugin:timeline/request`. Each `assistant/message` is limited to its text,
 * image, and file blocks. The embedded provider stream — reasoning and tool-call
 * deltas — is emptied, and an assistant message left with no content block is
 * dropped. Every other event (tool calls and results, attempts, boundaries,
 * runtime records) is omitted, so no tool-call payload reaches a brief log.
 * The assistant source is reduced to its route identity: the provider replay
 * state is a second carrier of reasoning summaries and adapter-private
 * envelopes, so spreading the original source would leak thinking content the
 * brief mode promises to omit.
 * @param events - the validated committed events in seq order.
 * @returns the brief export events in their original order; the input is not mutated.
 */
export function briefSessionEvents(events: readonly SessionEvent[]): SessionEvent[] {
  const kept: SessionEvent[] = []
  for (const event of events) {
    // `schedule/change` is declared by the schedule package, which this package
    // does not import, so the retained-type check reads the tag as a string.
    const type: string = event.type
    if (type === 'user/message' || type === 'agent/inbox/spliced' || type === 'schedule/change') {
      kept.push(event)
      continue
    }
    if (isTimelinePluginRecord(event)) {
      kept.push(briefTimelineRecord(event))
      continue
    }
    if (event.type !== 'assistant/message') continue
    const content = event.data.message.content.filter(block => BRIEF_ASSISTANT_BLOCKS.has(block.type))
    if (content.length === 0) continue
    const source = event.data.message.source
    kept.push({
      ...event,
      data: {
        ...event.data,
        message: {
          ...event.data.message,
          content,
          source: { kind: 'model' as const, provider: source.provider, model: source.model },
        },
        stream: [],
      },
    })
  }
  return kept
}

/**
 * Whether one committed event is an ignorable Timeline plugin record. Timeline
 * records live outside `SessionEventMap`; the export reads them generically and
 * never imports the experimental Timeline package.
 * @param event - one committed event.
 * @returns whether the event is a `plugin:timeline/*` record.
 */
function isTimelinePluginRecord(event: SessionEvent): boolean {
  return event.ignorable === true && event.type.startsWith('plugin:timeline/')
}

/**
 * Keep one Timeline record for brief export. The report-request record carries a
 * captured model request (`request`) whose messages hold reasoning and tool-call
 * payloads, so brief strips that field and keeps the record's identity
 * (`id`, `contextSeq`, `prefixLength`). Every other Timeline record is kept
 * verbatim; none carries a provider stream or replay state.
 * @param event - one `plugin:timeline/*` record.
 * @returns the brief record; the input is not mutated.
 */
function briefTimelineRecord(event: SessionEvent): SessionEvent {
  const type: string = event.type
  if (type !== 'plugin:timeline/request') return event
  const data = event.data as { request?: unknown }
  if (data.request === undefined) return event
  const rest = { ...data }
  delete rest.request
  return { ...event, data: rest } as SessionEvent
}

/**
 * Serialize one session's logical log as canonical JSONL text: the header
 * line, then one line per event, with a trailing newline.
 * @param header - the session's immutable header.
 * @param events - the validated committed events in seq order.
 * @param mode - `full` writes the complete log unchanged; `brief` adds one
 * `{"exportMode":"brief"}` marker line after the unchanged header and writes
 * only {@link briefSessionEvents}.
 * @returns the JSONL text.
 */
export function serializeSessionLog(
  header: SessionHeader,
  events: readonly SessionEvent[],
  mode: SessionLogExportMode = DEFAULT_SESSION_LOG_EXPORT_MODE,
): string {
  // Match the current v2 physical header. The inherited cut is already
  // represented by the tagged session/end-seed event in `events`;
  // `delegationDepth` is required on disk, so an omitted top-level depth is 0.
  /* jscpd:ignore-start -- deliberately mirrors the JSONL backend's
     `toHeaderLine`: the exported text is the canonical v2 physical header
     line, and this backend-agnostic package must not depend on one backend
     implementation. */
  const lines = [JSON.stringify({
    type: 'session',
    version: header.version,
    id: header.id,
    createdAt: header.createdAt,
    ...header.cwd !== undefined ? { cwd: header.cwd } : {},
    ...header.parentSession !== undefined ? { parentSession: header.parentSession } : {},
    isSeeded: header.isSeeded,
    ...header.origin !== undefined ? { origin: header.origin } : {},
    delegationDepth: header.delegationDepth ?? 0,
    ...header.agentPreset !== undefined ? { agentPreset: header.agentPreset } : {},
    ...header.agentId !== undefined ? { agentId: header.agentId } : {},
  })]
  /* jscpd:ignore-end */
  if (mode === 'brief') lines.push(JSON.stringify({ exportMode: 'brief' }))
  for (const event of mode === 'brief' ? briefSessionEvents(events) : events) lines.push(JSON.stringify(event))
  return `${lines.join('\n')}\n`
}

/**
 * Read one session's complete logical log through a read handle and serialize
 * it. The read observes the committed log only — persistence never returns a
 * torn tail — and a handle read after a resolved flush observes at least the
 * flushed prefix.
 * @param persistence - the mounted persistence backend.
 * @param id - the session to read.
 * @param signal - optional cancellation forwarded to the open and read.
 * @param mode - export mode forwarded to {@link serializeSessionLog}; omitted reads the complete log.
 * @returns the serialized JSONL text, or `undefined` when the session does not exist.
 */
export async function readSessionLogText(
  persistence: SessionPersistence,
  id: SessionId,
  signal?: AbortSignal,
  mode: SessionLogExportMode = DEFAULT_SESSION_LOG_EXPORT_MODE,
): Promise<string | undefined> {
  const options = signal === undefined ? {} : { signal }
  let handle: SessionHandle
  try {
    handle = await persistence.open(id, 'read', options)
  } catch (error) {
    // Absence is `open`'s decision; every other failure (corruption,
    // unsupported format, I/O, cancellation) stays fail-loud.
    if (error instanceof SessionPersistenceNotFoundError) return undefined
    throw error
  }
  try {
    const { events } = await handle.read(0, undefined, options)
    return serializeSessionLog(handle.header, events, mode)
  } finally {
    await handle.close()
  }
}

/** Zip extension for each accepted raster media type. */
const MEDIA_TYPE_EXTENSIONS: Record<ImageAttachmentRef['mediaType'], string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

/**
 * The zip path for one media object: content-addressed by the opaque
 * attachment id so shared images land once and the id in the log maps back to
 * the archive entry without a manifest.
 * @param ref - the durable reference from a session log.
 * @returns the archive path.
 */
function mediaEntryPath(ref: ImageAttachmentRef): string {
  return `media/${String(ref.attachmentId)}.${MEDIA_TYPE_EXTENSIONS[ref.mediaType]}`
}

/** Archive path that preserves one stored file reference's digest and name. */
function fileEntryPath(ref: FileAttachmentRef): string {
  const digest = String(ref.attachmentId).replace(/^sha256:/u, '')
  const name = ref.name.replace(/[\\/\u0000-\u001f\u007f]/gu, '_')
  const safeName = name === '.' || name === '..' || name === '' ? 'file' : name
  return `files/${digest.slice(0, 2)}/${digest}/${safeName}`
}

/**
 * Collect direct attachment blocks from one declared V4 content array.
 * @param content - an event or message content array.
 * @param images - image dedupe map keyed by attachment id.
 * @param files - file dedupe map keyed by attachment id and stored name.
 */
function collectAttachmentRefs(
  content: unknown,
  images: Map<string, ImageAttachmentRef>,
  files: Map<string, FileAttachmentRef>,
): void {
  if (!Array.isArray(content)) return
  for (const value of content) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) continue
    const block = value as { type?: unknown; attachment?: unknown }
    if (block.type === 'image' && typeof block.attachment === 'object' && block.attachment !== null) {
      const ref = block.attachment as ImageAttachmentRef
      images.set(String(ref.attachmentId), ref)
    }
    if (block.type === 'file' && typeof block.attachment === 'object' && block.attachment !== null) {
      const ref = block.attachment as FileAttachmentRef
      files.set(`${String(ref.attachmentId)}\u0000${ref.name}`, ref)
    }
  }
}

/**
 * Collect references only from declared first-party content fields and completed
 * Assistant blocks. Unknown events and unrelated payload fields remain opaque.
 * @param event - one parsed JSONL event object.
 * @param images - image dedupe map keyed by attachment id.
 * @param files - file dedupe map keyed by attachment id and stored name.
 */
function collectEventAttachmentRefs(
  event: unknown,
  images: Map<string, ImageAttachmentRef>,
  files: Map<string, FileAttachmentRef>,
): void {
  if (typeof event !== 'object' || event === null || Array.isArray(event)) return
  const row = event as { type?: unknown; data?: unknown }
  const data = row.data
  if (typeof data !== 'object' || data === null) return
  const carrier = data as {
    content?: unknown
    message?: { content?: unknown }
    inserted?: unknown
    summary?: unknown
    rawOutput?: unknown
    stream?: Array<{ type?: unknown; chunk?: { type?: unknown; block?: unknown } }>
  }
  switch (row.type) {
    case 'user/message': case 'tool/ptc-dispatch':
      collectAttachmentRefs(carrier.content, images, files)
      return
    case 'system/message': case 'developer/message': case 'tool/result': case 'team/message/queued':
      collectAttachmentRefs(carrier.message?.content, images, files)
      return
    case 'agent/inbox/spliced': {
      const messages = carrier.inserted
      if (!Array.isArray(messages)) return
      for (const message of messages as readonly unknown[]) {
        if (typeof message !== 'object' || message === null || Array.isArray(message)) continue
        collectAttachmentRefs((message as { readonly content?: unknown }).content, images, files)
      }
      return
    }
    case 'compaction/summary':
      collectAttachmentRefs(carrier.summary, images, files)
      collectAttachmentRefs(carrier.rawOutput, images, files)
      return
    case 'assistant/message':
      collectAttachmentRefs(carrier.message?.content, images, files)
      break
    case 'assistant/attempt': break
    default: return
  }
  if (carrier.stream !== undefined) {
    for (const record of carrier.stream) {
      if (record.type === 'chunk' && record.chunk?.type === 'block-end') {
        collectAttachmentRefs([record.chunk.block], images, files)
      }
    }
  }
}

/**
 * Collect the distinct attachment references one stored artifact text names.
 * Lines that fail to parse cannot reference attachments and are skipped (the
 * artifact text itself is exported verbatim regardless).
 * @param content - the stored artifact text.
 * @returns image and file dedupe maps.
 */
function attachmentRefsInArtifact(content: string): {
  readonly images: Map<string, ImageAttachmentRef>
  readonly files: Map<string, FileAttachmentRef>
} {
  const images = new Map<string, ImageAttachmentRef>()
  const files = new Map<string, FileAttachmentRef>()
  for (const line of content.split('\n')) {
    if (line === '') continue
    let event: unknown
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    collectEventAttachmentRefs(event, images, files)
  }
  return { images, files }
}

/** One task in a terminal Timeline tree summary. */
export interface BriefTimelineTask {
  readonly id: string
  readonly parent: string | null
  readonly title: string
  readonly status: string
  readonly note: string
  readonly progress: number
}

/** One terminal Timeline task tree summarized from the retained records of one session. */
export interface BriefTimelineTree {
  readonly sessionId: string
  readonly id: string
  readonly title: string
  readonly tasks: readonly BriefTimelineTask[]
}

/** A narrowed terminal task snapshot read from a Timeline tree record. */
interface TimelineTaskSnapshot {
  readonly id: string
  readonly parent: string | null
  readonly title: string
  readonly status: string
  readonly note: string
  readonly done: readonly [number, number]
  readonly timeShare: number
}

/** A narrowed terminal tree snapshot read from a Timeline tree or import record. */
interface TimelineTreeSnapshot {
  readonly id: string
  readonly title: string
  readonly tasks: readonly TimelineTaskSnapshot[]
}

/**
 * Narrow one restored task record. Timeline records are durable plugin-owned
 * JSON, so the export guards the fields it summarizes and skips a malformed task
 * rather than trusting the shape; the log itself is exported verbatim regardless.
 * @param value - one parsed task record.
 * @returns the snapshot, or undefined when the record cannot contribute a task.
 */
function narrowTimelineTask(value: unknown): TimelineTaskSnapshot | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const task = value as Record<string, unknown>
  if (typeof task.id !== 'string' || typeof task.title !== 'string' || typeof task.status !== 'string') return undefined
  const done: readonly [number, number] = Array.isArray(task.done)
    && typeof task.done[0] === 'number' && typeof task.done[1] === 'number' && task.done[1] > 0
    ? [task.done[0], task.done[1]]
    : [0, 1]
  return {
    id: task.id,
    parent: typeof task.parent === 'string' ? task.parent : null,
    title: task.title,
    status: task.status,
    note: typeof task.note === 'string' ? task.note : '',
    done,
    timeShare: typeof task.timeShare === 'number' && task.timeShare > 0 ? task.timeShare : 1,
  }
}

/**
 * Narrow one restored tree record to its id, title, and tasks.
 * @param value - the parsed `tree` field of a Timeline tree or import record.
 * @returns the snapshot, or undefined when the record cannot contribute a tree.
 */
function narrowTimelineTree(value: unknown): TimelineTreeSnapshot | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const tree = value as Record<string, unknown>
  if (typeof tree.id !== 'string' || typeof tree.title !== 'string' || !Array.isArray(tree.tasks)) return undefined
  const tasks = tree.tasks.map(narrowTimelineTask).filter((task): task is TimelineTaskSnapshot => task !== undefined)
  return { id: tree.id, title: tree.title, tasks }
}

/**
 * Measure terminal task progress and group status, mirroring the Timeline
 * plugin's task measure: a leaf is `done` when complete else its done fraction;
 * a group derives status from its children and progress as their timeShare-weighted
 * mean. The Timeline package owns the live measure; this reproduces only the
 * progress and status the reading summary reports.
 * @param tasks - the terminal tree's task snapshots.
 * @returns progress and status by task id.
 */
function measureTimelineTasks(tasks: readonly TimelineTaskSnapshot[]): Map<string, { progress: number; status: string }> {
  const children = new Map<string | null, TimelineTaskSnapshot[]>()
  for (const task of tasks) {
    if (task.status === 'retired') continue
    const siblings = children.get(task.parent)
    if (siblings === undefined) children.set(task.parent, [task])
    else siblings.push(task)
  }
  const result = new Map<string, { progress: number; status: string }>()
  const visit = (id: string | null): { progress: number; status: string } | undefined => {
    const rows = children.get(id)
    if (rows === undefined) return undefined
    const values = rows.map((task) => {
      const value = visit(task.id) ?? {
        progress: task.status === 'done' ? 1 : task.done[0] / task.done[1],
        status: task.status,
      }
      result.set(task.id, value)
      return { task, value }
    })
    const largest = Math.max(...rows.map(task => task.timeShare))
    const total = values.reduce((sum, { task }) => sum + task.timeShare / largest, 0)
    const states = values.map(({ value }) => value.status)
    const status = states.every(state => state === 'done') ? 'done'
      : states.includes('active') ? 'active'
        : states.includes('blocked') ? 'blocked'
          : states.includes('paused') ? 'paused'
            : 'pending'
    const progress = status === 'done' ? 1
      : Math.min(0.9999, values.reduce((sum, { task, value }) => sum + (task.timeShare / largest) * value.progress, 0) / total)
    const value = { progress, status }
    if (id !== null) result.set(id, value)
    return value
  }
  visit(null)
  return result
}

/**
 * Accumulate the terminal Timeline task trees across the included brief logs.
 * Each tree or import record carries a full tree snapshot, so the last snapshot
 * per tree is its terminal state and a remove record deletes that tree. Only
 * terminal trees are retained, never whole logs, preserving the export's bound
 * of one descendant log in memory at a time.
 */
class TimelineTerminalFold {
  private readonly bySession = new Map<string, Map<string, TimelineTreeSnapshot>>()

  /**
   * Fold one included brief log's Timeline records.
   * @param artifact - the serialized brief JSONL text.
   */
  absorb(artifact: string): void {
    for (const line of artifact.split('\n')) {
      if (line === '') continue
      let event: unknown
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      if (typeof event !== 'object' || event === null) continue
      const row = event as { type?: unknown; ignorable?: unknown; data?: unknown }
      if (row.ignorable !== true || typeof row.type !== 'string' || !row.type.startsWith('plugin:timeline/')) continue
      const data = row.data
      if (typeof data !== 'object' || data === null) continue
      const record = data as { sessionId?: unknown; tree?: unknown; treeId?: unknown }
      if (typeof record.sessionId !== 'string') continue
      const sessionId = record.sessionId
      if (row.type === 'plugin:timeline/tree' || row.type === 'plugin:timeline/import') {
        const tree = narrowTimelineTree(record.tree)
        if (tree === undefined) continue
        let trees = this.bySession.get(sessionId)
        if (trees === undefined) {
          trees = new Map()
          this.bySession.set(sessionId, trees)
        }
        trees.set(tree.id, tree)
      } else if (row.type === 'plugin:timeline/remove' && typeof record.treeId === 'string') {
        this.bySession.get(sessionId)?.delete(record.treeId)
      }
    }
  }

  /**
   * Project the terminal trees, excluding internal bookkeeping (call ids,
   * revision history, task details, and receipts).
   * @returns the terminal trees per session with tasks reduced to status, note, and progress.
   */
  summary(): BriefTimelineTree[] {
    const result: BriefTimelineTree[] = []
    for (const [sessionId, trees] of this.bySession) {
      for (const tree of trees.values()) {
        const measures = measureTimelineTasks(tree.tasks)
        result.push({
          sessionId,
          id: tree.id,
          title: tree.title,
          tasks: tree.tasks.map((task) => {
            const measure = measures.get(task.id)
            return {
              id: task.id,
              parent: task.parent,
              title: task.title,
              status: measure?.status ?? task.status,
              note: task.note,
              progress: measure?.progress ?? (task.status === 'done' ? 1 : task.done[0] / task.done[1]),
            }
          }),
        })
      }
    }
    return result
  }
}

/** One Host schedule catalog entry as the brief export reads it; the schedule package owns the service. */
interface ScheduleCatalogEntryLike {
  readonly id: string
  readonly title: string
  readonly prompt: string
  readonly kind: string
  readonly status: string
  readonly scheduledAt: string
  readonly target: {
    readonly kind: string
    readonly sessionId?: string
    readonly create?: { readonly cwd?: string; readonly agentPreset?: string }
  }
  readonly involvedSessionIds: readonly string[]
  readonly rrule?: string
  readonly everySeconds?: number
  readonly afterSeconds?: number
  readonly time?: string
  readonly timeZone?: string
  readonly weekdays?: readonly number[]
  readonly expression?: string
}

/** The optional Host schedule surface the brief export reads: the task catalog only. */
interface ScheduleCatalogReader {
  catalog(): Promise<readonly ScheduleCatalogEntryLike[]>
}

/** One Host schedule task summarized for a brief export. */
export interface BriefScheduleTask {
  readonly id: string
  readonly title: string
  readonly active: boolean
  readonly status: string
  readonly kind: string
  readonly rrule: string | null
  readonly scheduledAt: string
  readonly target: ScheduleCatalogEntryLike['target']
  readonly prompt: string
  readonly everySeconds?: number
  readonly afterSeconds?: number
  readonly time?: string
  readonly timeZone?: string
  readonly weekdays?: readonly number[]
  readonly expression?: string
}

/**
 * Summarize the Host schedule tasks that involve one of the exported sessions.
 * The raw `schedule_create` tool payload never enters a brief log; this catalog
 * projection is the task summary that replaces it.
 * @param entries - the Host schedule catalog.
 * @param includedSessionIds - the root and included descendant session ids.
 * @returns the trimmed task summaries; tasks touching no exported session are omitted.
 */
function briefScheduleTasks(
  entries: readonly ScheduleCatalogEntryLike[],
  includedSessionIds: ReadonlySet<string>,
): BriefScheduleTask[] {
  const tasks: BriefScheduleTask[] = []
  for (const entry of entries) {
    if (!entry.involvedSessionIds.some(id => includedSessionIds.has(id))) continue
    tasks.push({
      id: entry.id,
      title: entry.title,
      active: entry.status === 'active',
      status: entry.status,
      kind: entry.kind,
      rrule: entry.kind === 'rrule' ? entry.rrule ?? null : null,
      scheduledAt: entry.scheduledAt,
      target: entry.target,
      prompt: entry.prompt,
      ...entry.everySeconds === undefined ? {} : { everySeconds: entry.everySeconds },
      ...entry.afterSeconds === undefined ? {} : { afterSeconds: entry.afterSeconds },
      ...entry.time === undefined ? {} : { time: entry.time },
      ...entry.timeZone === undefined ? {} : { timeZone: entry.timeZone },
      ...entry.weekdays === undefined ? {} : { weekdays: entry.weekdays },
      ...entry.expression === undefined ? {} : { expression: entry.expression },
    })
  }
  return tasks
}

/**
 * One safe zip path segment from an untrusted session id. Session ids are
 * host-controlled, but the brand allows any non-empty string, so `../`, dot
 * segments, and separator characters are neutralized before they can shape
 * archive entries. Distinct ids may collapse onto one segment (id collision
 * is impossible for the host-minted UUIDs, so no uniqueness suffix is kept).
 * @param id - the raw session id.
 * @returns a filesystem-safe single path segment.
 */
function safeSessionIdSegment(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, '_')
}

/**
 * The export archive filename for one root session.
 * @param sessionId - the root session id (sanitized to one safe path segment).
 * @returns the attachment filename for the session's export archive.
 */
export function sessionLogZipFilename(sessionId: string): string {
  return `dsh-session-${safeSessionIdSegment(sessionId)}.zip`
}

/**
 * Yield the export entries in zip order: the preloaded root log first, then
 * every subagent descendant in lineage order (each flushed when live, read
 * through a persistence read handle right before it is yielded, and dropped
 * after the consumer moves on), then every distinct attachment referenced by
 * the included logs. Brief mode also yields `timeline-summary.json` and
 * `schedule-tasks.json` reading summaries when they have content. Images are read and verified as bounded stored objects;
 * generic files remain streamed through the ZIP writer. The host holds at most
 * one descendant log, one image, and one file chunk beyond the root.
 * @param deps - the mounted export services (the caller answered 500 before this runs).
 * @param rootContent - the already-serialized root log (read by the caller so
 * the missing-session path can answer cleanly before streaming starts).
 * @param sessionId - the root session id.
 * @param includeDescendants - whether to include every subagent descendant.
 * @param signal - optional cancellation forwarded to lineage, persistence, and attachment reads.
 * @param mode - export mode applied to each descendant log; the caller already
 * serialized the root log with the same mode.
 * @returns the export entries in zip order.
 */
export async function* sessionLogZipEntries(
  deps: SessionLogExportReady,
  rootContent: string,
  sessionId: SessionId,
  includeDescendants: boolean,
  signal?: AbortSignal,
  mode: SessionLogExportMode = DEFAULT_SESSION_LOG_EXPORT_MODE,
): AsyncGenerator<SessionLogZipEntry> {
  const media = new Map<string, ImageAttachmentRef>()
  const files = new Map<string, FileAttachmentRef>()
  const rememberAttachments = (content: string): void => {
    const refs = attachmentRefsInArtifact(content)
    for (const [id, ref] of refs.images) media.set(id, ref)
    for (const [id, ref] of refs.files) files.set(id, ref)
  }
  rememberAttachments(rootContent)
  const brief = mode === 'brief'
  const includedSessionIds = new Set<string>([String(sessionId)])
  const timelineFold = brief ? new TimelineTerminalFold() : undefined
  timelineFold?.absorb(rootContent)
  yield { path: SESSION_LOG_FILENAME, content: rootContent }
  if (includeDescendants) {
    const seen = new Set<SessionId>([sessionId])
    const collect = async function* (
      nodes: readonly SessionLineageNode[],
    ): AsyncGenerator<SessionLogZipEntry> {
      for (const node of nodes) {
        signal?.throwIfAborted()
        const id = node.session.header.id
        // Only delegated subagents are descendant logs; a side conversation or an ordinary fork that retained
        // its source id is a separate conversation.
        if (node.session.header.origin !== 'subagent' || seen.has(id)) continue
        seen.add(id)
        await flushLiveSessionLog(deps, id, signal)
        const content = await readSessionLogText(deps.sessionPersistence, id, signal, mode)
        signal?.throwIfAborted()
        if (content === undefined) {
          throw new Error(`subagent "${id}" has no stored log`)
        }
        rememberAttachments(content)
        includedSessionIds.add(String(id))
        timelineFold?.absorb(content)
        yield {
          path: `subagents/${safeSessionIdSegment(id)}/${SESSION_LOG_FILENAME}`,
          content,
        }
        yield* collect(node.descendants)
      }
    }
    const lineage = await deps.sessionQuery.traceSession(sessionId, signal)
    signal?.throwIfAborted()
    yield* collect(lineage.descendants)
  }
  if (brief) {
    const trees = timelineFold?.summary() ?? []
    if (trees.length > 0) {
      yield { path: TIMELINE_SUMMARY_FILENAME, content: `${JSON.stringify(trees, null, 2)}\n` }
    }
    if (deps.schedule !== undefined) {
      signal?.throwIfAborted()
      const entries = await deps.schedule.catalog()
      signal?.throwIfAborted()
      const tasks = briefScheduleTasks(entries, includedSessionIds)
      if (tasks.length > 0) {
        yield { path: SCHEDULE_TASKS_FILENAME, content: `${JSON.stringify(tasks, null, 2)}\n` }
      }
    }
  }
  const missing: string[] = []
  const openStreams = new Set<() => Promise<void>>()
  try {
    for (const ref of media.values()) {
      signal?.throwIfAborted()
      try {
        const stored = await deps.attachments.readImage(ref, signal)
        signal?.throwIfAborted()
        yield { path: mediaEntryPath(ref), data: stored.data }
      } catch (error) {
        if (!isUnreadableReference(error)) throw error
        missing.push(`${mediaEntryPath(ref)}\t${error.message}`)
      }
    }
    for (const ref of files.values()) {
      signal?.throwIfAborted()
      let chunks: AsyncIterable<Uint8Array>
      try {
        chunks = await headOf(deps.attachments.readFileStream(ref, signal), openStreams)
      } catch (error) {
        if (!isUnreadableReference(error)) throw error
        missing.push(`${fileEntryPath(ref)}\t${error.message}`)
        continue
      }
      yield { path: fileEntryPath(ref), chunks }
    }
  } finally {
    // A consumer that stops early leaves its entry's stream open. One close
    // failing must not keep the others open or replace the failure in flight.
    await Promise.allSettled([...openStreams].map(close => close()))
  }
  if (missing.length > 0) {
    yield { path: MISSING_ATTACHMENTS_FILENAME, content: `${missing.join('\n')}\n` }
  }
}

/** Zip entry naming the attachment objects this export could not include. */
const MISSING_ATTACHMENTS_FILENAME = 'attachments-missing.txt'

/** Zip entry naming the brief export's terminal Timeline task-tree summary. */
const TIMELINE_SUMMARY_FILENAME = 'timeline-summary.json'

/** Zip entry naming the brief export's Host schedule task summary. */
const SCHEDULE_TASKS_FILENAME = 'schedule-tasks.json'

/**
 * Attachment codes that leave the reference nothing to read: the object was
 * deleted or never stored, or the backend rejects the reference outright. Such
 * a reference leaves the rest of the export intact; every other failure still
 * fails it. The stable machine-routing codes identify them without importing
 * the attachment package's class, which stays its owner's peer.
 */
const UNREADABLE_ATTACHMENT_CODES: ReadonlySet<string> = new Set([
  'ATTACHMENT_NOT_FOUND',
  'INVALID_ATTACHMENT_REF',
])

/**
 * Whether an attachment read failed because the reference names nothing this
 * backend can read.
 * @param error - the thrown value.
 * @returns whether it reports an unreadable reference.
 */
function isUnreadableReference(error: unknown): error is Error & { readonly code: string } {
  if (!(error instanceof Error) || !('code' in error)) return false
  const code: unknown = error.code
  return typeof code === 'string' && UNREADABLE_ATTACHMENT_CODES.has(code)
}

/**
 * Pull one chunk of a file stream before its ZIP entry is yielded, so an
 * unreadable reference surfaces here instead of after part of the archive is
 * written, and hand back the rest of the same iteration. The returned stream
 * closes its iterator when drained or abandoned; `open` receives the same
 * close so the entry's owner can release a stream no consumer started.
 * @param stream - the stored file's chunks.
 * @param open - close callbacks of the streams currently open.
 * @returns the chunks, with the first one already read.
 */
async function headOf(
  stream: AsyncIterable<Uint8Array>,
  open: Set<() => Promise<void>>,
): Promise<AsyncIterable<Uint8Array>> {
  const iterator = stream[Symbol.asyncIterator]()
  // Cancelling a stream twice is harmless: the second return reports it done.
  const close = async (): Promise<void> => {
    open.delete(close)
    await iterator.return?.()
  }
  open.add(close)
  let head: IteratorResult<Uint8Array>
  try {
    head = await iterator.next()
  } catch (error) {
    await close()
    throw error
  }
  return (async function* (): AsyncGenerator<Uint8Array> {
    try {
      if (head.done !== true) yield head.value
      for (;;) {
        const next = await iterator.next()
        if (next.done === true) return
        yield next.value
      }
    } finally {
      await close()
    }
  })()
}

/** How many code units of Session-log text one zip push carries (bounded encode memory). */
const PUSH_CHUNK_CODE_UNITS = 1 << 16

/** How many bytes of media one zip push carries (bounded memory; images are already size-capped). */
const PUSH_CHUNK_BYTES = 1 << 16

/** Byte capacity retained by the response stream before ZIP production waits for pull. */
const RESPONSE_HIGH_WATER_MARK_BYTES = 1 << 16

/** One producer waiter released only when ReadableStream pull restores capacity. */
class ResponseCapacityGate {
  private releasePending: (() => void) | undefined

  /**
   * Wait until the response queue has positive byte capacity or cancellation wins.
   * @param controller - response controller whose desired size owns capacity.
   * @param signal - combined request/consumer cancellation.
   */
  async wait(
    controller: ReadableStreamDefaultController<Uint8Array>,
    signal: AbortSignal,
  ): Promise<void> {
    signal.throwIfAborted()
    if (controller.desiredSize === null || controller.desiredSize > 0) return
    await new Promise<void>((resolve) => {
      const release = (): void => {
        this.releasePending = undefined
        signal.removeEventListener('abort', release)
        resolve()
      }
      this.releasePending = release
      signal.addEventListener('abort', release, { once: true })
    })
    signal.throwIfAborted()
  }

  /** Release the current producer waiter after a consumer pull. */
  pulled(): void {
    this.releasePending?.()
  }
}

/**
 * Push one media object's bytes into a deflate stream in bounded chunks,
 * waiting for consumer capacity between chunks like the artifact path does.
 * @param deflate - the zip entry's deflate stream.
 * @param data - the stored image bytes.
 * @param controller - response queue controller.
 * @param capacity - pull-driven response-capacity gate.
 * @param signal - cancellation; throws when aborted.
 */
async function pushBinaryChunks(
  deflate: ZipDeflate,
  data: Uint8Array,
  controller: ReadableStreamDefaultController<Uint8Array>,
  capacity: ResponseCapacityGate,
  signal: AbortSignal,
): Promise<void> {
  let offset = 0
  do {
    signal.throwIfAborted()
    const end = Math.min(offset + PUSH_CHUNK_BYTES, data.byteLength)
    const finalChunk = end >= data.byteLength
    deflate.push(data.subarray(offset, end), finalChunk)
    offset = end
    await capacity.wait(controller, signal)
  } while (offset < data.byteLength)
}

/** Push one streamed file entry without retaining its complete byte sequence. */
async function pushStreamChunks(
  deflate: ZipDeflate,
  chunks: AsyncIterable<Uint8Array>,
  controller: ReadableStreamDefaultController<Uint8Array>,
  capacity: ResponseCapacityGate,
  signal: AbortSignal,
): Promise<void> {
  for await (const chunk of chunks) {
    signal.throwIfAborted()
    if (chunk.byteLength === 0) continue
    deflate.push(chunk, false)
    await capacity.wait(controller, signal)
  }
  signal.throwIfAborted()
  deflate.push(new Uint8Array(), true)
  await capacity.wait(controller, signal)
}

/**
 * Push one artifact's text into a deflate stream in bounded chunks, never
 * splitting a surrogate pair across a chunk boundary (a lone high surrogate
 * re-encodes as U+FFFD and would silently corrupt the exported artifact).
 * @param deflate - the zip entry's deflate stream.
 * @param content - the canonical Session-log text.
 * @param controller - response queue controller.
 * @param capacity - pull-driven response-capacity gate.
 * @param signal - cancellation; throws when aborted.
 */
async function pushArtifactChunks(
  deflate: ZipDeflate,
  content: string,
  controller: ReadableStreamDefaultController<Uint8Array>,
  capacity: ResponseCapacityGate,
  signal: AbortSignal,
): Promise<void> {
  const encoder = new TextEncoder()
  let offset = 0
  let finalChunk: boolean
  do {
    signal.throwIfAborted()
    let end = Math.min(offset + PUSH_CHUNK_CODE_UNITS, content.length)
    if (end < content.length && end - offset > 1) {
      // Back off one code unit when the boundary lands inside a surrogate
      // pair: the pair then starts the next chunk whole.
      const last = content.charCodeAt(end - 1)
      if (last >= 0xd800 && last <= 0xdbff) end -= 1
    }
    finalChunk = end >= content.length
    deflate.push(encoder.encode(content.slice(offset, end)), finalChunk)
    offset = end
    await capacity.wait(controller, signal)
  } while (!finalChunk)
}

/**
 * Stream one session-log ZIP as a WHATWG ReadableStream. The root log is read
 * and serialized by the caller before this is called (a missing root or
 * missing services answer cleanly before any byte is produced); each entry is
 * then encoded and deflated in bounded chunks as it is produced, so the
 * archive bytes arrive incrementally. A descendant that fails to read errors
 * the stream (fail-loud, never silent under-export).
 * @param deps - the mounted export services (the caller answered 500 before this runs).
 * @param rootContent - the already-serialized root log (first zip entry).
 * @param sessionId - the root session id.
 * @param includeDescendants - whether to include every subagent descendant.
 * @param compressionLevel - validated fflate DEFLATE level for every ZIP entry.
 * @param signal - request cancellation combined with response-consumer cancellation.
 * @param mode - export mode applied to each descendant log; the caller already
 * serialized the root log with the same mode.
 * @returns the zip byte stream.
 */
export function streamSessionLogZip(
  deps: SessionLogExportReady,
  rootContent: string,
  sessionId: SessionId,
  includeDescendants: boolean,
  compressionLevel: SessionLogCompressionLevel,
  signal: AbortSignal,
  mode: SessionLogExportMode = DEFAULT_SESSION_LOG_EXPORT_MODE,
): ReadableStream<Uint8Array> {
  const consumerAbort = new AbortController()
  const producerSignal = AbortSignal.any([signal, consumerAbort.signal])
  let zip: Zip | undefined
  let zipTerminated = false
  const capacity = new ResponseCapacityGate()
  const terminateZip = (): void => {
    if (zip === undefined || zipTerminated) return
    zipTerminated = true
    zip.terminate()
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      // fflate invokes the callback synchronously per compressed chunk, so a
      // single push can enqueue ahead of a slow consumer; the capacity gate
      // waits for pull between pushes once the byte queue is full, bounding
      // accumulation to the queue high-water mark plus one synchronous push.
      const archive = new Zip((error, data, final) => {
        /* v8 ignore next 3 -- fflate reports only internal zip failures, unreachable for valid inputs */
        if (error) {
          controller.error(error)
          return
        }
        /* v8 ignore next -- fflate may emit empty chunks; not controllable from tests */
        if (data.byteLength > 0) controller.enqueue(data)
        if (final) controller.close()
      })
      zip = archive
      void (async () => {
        try {
          for await (const entry of sessionLogZipEntries(deps, rootContent, sessionId, includeDescendants, producerSignal, mode)) {
            const deflate = new ZipDeflate(entry.path, { level: compressionLevel })
            archive.add(deflate)
            if ('content' in entry) {
              await pushArtifactChunks(deflate, entry.content, controller, capacity, producerSignal)
            } else if ('data' in entry) {
              await pushBinaryChunks(deflate, entry.data, controller, capacity, producerSignal)
            } else {
              await pushStreamChunks(deflate, entry.chunks, controller, capacity, producerSignal)
            }
          }
          archive.end()
        } catch (error) {
          // A mid-stream failure (missing descendant, cancellation, read
          // error) must fail the download rather than ship a truncated archive.
          /* v8 ignore next -- typed backends reject with Error, and DOMException is one in Node */
          terminateZip()
          controller.error(error instanceof Error ? error : new Error(String(error)))
        }
      })()
    },
    pull() {
      capacity.pulled()
    },
    cancel(reason) {
      consumerAbort.abort(
        reason instanceof Error ? reason : new Error('session log export stream cancelled'),
      )
      terminateZip()
    },
  }, {
    highWaterMark: RESPONSE_HIGH_WATER_MARK_BYTES,
    size: chunk => chunk.byteLength,
  })
}
