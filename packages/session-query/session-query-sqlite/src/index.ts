/**
 * Concrete session-query service with SQLite FTS5 over the live-preferred corpus.
 *
 * @module @deepseek-ai/dsh-session-query-sqlite
 */

import { createHash, randomUUID } from 'node:crypto'
import { SESSION_FORMAT_VERSION, SessionSeq } from '@deepseek-ai/dsh-session'
import type { DatabaseSync } from 'node:sqlite'
import { Context, Service, type Fiber } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import z from '@deepseek-ai/schemastery'
import type { Session, SessionHeader, SessionId, SessionLogOffset, SessionMessageProjection } from '@deepseek-ai/dsh-session'
import type SessionPersistence from '@deepseek-ai/dsh-session-persistence'
import type {
  SessionPersistenceRevision,
  SessionPersistenceSnapshot,
} from '@deepseek-ai/dsh-session-persistence'
import SessionQueryEngine, {
  SESSION_QUERY_DEFAULT_PERSISTED_INSPECT_CONCURRENCY,
  SESSION_QUERY_DEFAULT_PREPARED_SESSION_CACHE_SIZE,
  SESSION_QUERY_READ_WINDOW_MAX,
  SessionQueryError,
  assertSessionHeadersCompatible,
  buildSessionEventSearchDocumentsAsync,
  foldSessionTitle,
  readColdSessionLog,
  type ColdSessionLog,
} from '@deepseek-ai/dsh-session-query'
import type {
  Config as SessionQueryConfig,
  SessionEventSearchDocument,
  SessionEventSearchHit,
  SessionEventSearchPage,
  SessionEventSearchRequest,
  SessionSearchExecContext,
  SessionSearchHit,
  SessionSearchCursor as SessionSearchCursorValue,
  SessionSearchPage,
  SessionSearchRequest,
  SessionTitleObservationResult,
  SessionTitleSnapshot,
} from '@deepseek-ai/dsh-session-query'
import {
  type JournalMode,
  openSearchDatabase,
} from './schema.ts'
import {
  type NormalizedEventRequest,
  type NormalizedSessionRequest,
  FTS_HIGHLIGHT_END,
  FTS_HIGHLIGHT_START,
  assertFts5OuterPredicateCount,
  assertPortableBindingCount,
  buildEventWhere,
  buildFtsQuery,
  buildSessionWhere,
  codepointLength,
  makeSnippet,
  normalizeEventRequest,
  normalizeSessionRequest,
  requestFingerprint,
  sanitizeFtsText,
  SQLITE_MAX_PAGE_LIMIT,
  tokenizeSearchText,
} from './query.ts'

export {
  SESSION_QUERY_SQLITE_APPLICATION_ID,
  SESSION_QUERY_SQLITE_SCHEMA_VERSION,
  type JournalMode,
} from './schema.ts'

/** Boot-context slot for a launcher-owned absolute path to this process's derived query index. */
export const SESSION_QUERY_SQLITE_PATH_KEY = 'launcherSessionQueryPath'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Launcher-owned absolute path to this process's disposable derived query index. */
    launcherSessionQueryPath?: string
  }
}

/** Default result page size. */
export const SESSION_QUERY_SQLITE_DEFAULT_LIMIT = 20
/** Maximum accepted result page size. */
export const SESSION_QUERY_SQLITE_MAX_LIMIT = 100
/** Default maximum snippet length in Unicode code points. */
export const SESSION_QUERY_SQLITE_SNIPPET_CHARS = 240

/** Documents inserted per batch before yielding to the event loop during indexing. */
const SESSION_INDEX_BATCH = 256

/**
 * Default compressed-log ceiling above which a session is left out of the FTS index.
 * Disabled (0) by default: chunked yielding indexing keeps oversized sessions searchable
 * without blocking the host thread, so no session is skipped unless an operator opts in.
 */
export const SESSION_QUERY_SQLITE_MAX_INDEX_SESSION_BYTES = 0

/** Largest `setTimeout` delay (2^31-1 ms); a larger budget would fire immediately. */
const MAX_RECONCILE_BUDGET_MS = 2_147_483_647

/**
 * Projected ranking-row columns. Ranking reads only FTS statistics and metadata
 * columns; `highlight()` and snippet extraction run after paging, for the
 * selected page rows only.
 */
const RANKED_ROW_COLUMNS = 'doc_rowid, session_id, version, created_at, cwd, parent_session, seed_length, delegation_depth, agent_preset, agent_id, live, persisted, seq, type, time, surface, document_length'

// One transient source change gets a retry; repeated churn fails rather than monopolizing the queue.
// A configured reconcile budget instead accepts the last observation after the retry (see Config.reconcileBudgetMs).
const STABLE_OBSERVATION_ATTEMPTS = 2

/** SQLite module/handle opening phase; `never` disables full-text search entirely. */
export type OpenAt = 'startup' | 'first-search' | 'never'

/** Combined session-query configuration backed by SQLite full-text search. */
export interface Config extends SessionQueryConfig {
  /**
   * Dedicated derived-index path; `:memory:` is supported for ephemeral
   * indexes. Missing directories and database files are created owner-only on
   * POSIX filesystems; existing modes are preserved.
   */
  path: string
  /**
   * Open the SQLite module and handle at service activation or the first
   * search, or `never` to disable full-text search: the inherited exact
   * reads, filters, and traces stay available, while `searchSessions` and
   * `searchEvents` fail with `SESSION_QUERY_SEARCH_DISABLED` and SQLite is
   * never imported or opened. Defaults to `startup`.
   */
  openAt?: OpenAt
  /** SQLite journal mode. Defaults to `wal`. */
  journalMode?: JournalMode
  /** Page size when a request omits `limit`. At most `Number.MAX_SAFE_INTEGER - 1`; defaults to 20. */
  defaultLimit?: number
  /** Largest accepted page size. At most `Number.MAX_SAFE_INTEGER - 1`; defaults to 100. */
  maxLimit?: number
  /** Maximum snippet length in Unicode code points. Defaults to 240. */
  snippetChars?: number
  /** Maximum concurrent persisted-log reads in one inherited batch read. Defaults to 4. */
  persistedReadConcurrency?: number
  /** Maximum cold prepared-Session observations the inherited reader retains for reuse. Defaults to 5. */
  preparedSessionCacheSize?: number
  /**
   * Compressed-log size ceiling for FTS indexing. A persisted session whose stored
   * log exceeds this is skipped with a warning instead of cold-read and indexed, so
   * one pathological multi-hundred-MB log cannot block reconciliation for the whole
   * corpus. `0` disables the guard (the default); chunked indexing handles large logs.
   */
  maxIndexSessionBytes?: number
  /**
   * Wall-clock budget for one reconciliation observation, in milliseconds.
   * When set, search degrades gracefully instead of failing under a corpus
   * that never stops changing: cold reads stop starting once the budget is
   * spent, an in-flight read or batch insert exceeding the budget interrupts
   * safely and answers from the already-indexed corpus with `warning`, and an
   * observation that never stabilizes is accepted after its retry rather than
   * refused. The revision check re-indexes whatever changed on the next search,
   * so accepted results may lag one revision but never block. A continuation
   * cursor whose corpus generation moved is likewise served from its offset
   * against the freshly reconciled index instead of refused, so paging survives
   * the caller's own live appends. Unset keeps the strict two-attempt
   * stability contract and the stale-cursor refusal.
   */
  reconcileBudgetMs?: number
}

interface ResolvedConfig {
  path: string
  openAt: OpenAt
  journalMode: JournalMode
  defaultLimit: number
  maxLimit: number
  snippetChars: number
  readWindowMax: number
  persistedReadConcurrency: number
  preparedSessionCacheSize: number
  maxIndexSessionBytes: number
  reconcileBudgetMs?: number
}

interface ObservedSession {
  header: SessionHeader
  inheritedEventCount: SessionLogOffset
  documents: SessionEventSearchDocument[]
  fingerprint: string
  title: SessionTitleSnapshot | undefined
}

/** Persisted observation: documents to publish; the durable revision already detects change. */
interface PersistedObservation {
  header: SessionHeader
  inheritedEventCount: SessionLogOffset
  documents: SessionEventSearchDocument[]
  title: SessionTitleSnapshot | undefined
}

interface ObservedPersistedSession {
  header: SessionHeader
  revision: SessionPersistenceRevision
  sizeBytes?: number | undefined
  loaded?: PersistedObservation | undefined
}

interface PersistenceBinding {
  readonly identity: symbol
  readonly service?: SessionPersistence
}

interface Observation {
  persistenceBinding: PersistenceBinding
  persisted: Map<SessionId, ObservedPersistedSession>
  live: Map<SessionId, ObservedSession>
  degraded?: boolean
}

interface IndexedPersistedRow {
  id: string
  revision: string
  generation: number
}

interface IndexedLiveRow {
  id: string
  fingerprint: string
  persisted: number
  generation: number
}

interface SessionHeaderRow {
  session_id: string
  version: number
  created_at: number
  cwd: string | null
  parent_session: string | null
  seed_length: number | null
  delegation_depth: number | null
  agent_preset: string | null
  agent_id: string | null
}

interface RankedSearchRow extends SessionHeaderRow {
  doc_rowid: number
  live: number
  persisted: number
  seq: number
  type: string
  time: number
  surface: string
  document_length: number
}

interface SearchRow extends RankedSearchRow {
  snippet_text: string
  match_count: number
}

interface CursorPayload {
  version: 1
  instance: string
  scope: 'sessions' | 'events'
  fingerprint: string
  generation: string
  offset: number
}

/** Concrete SQLite owner of the combined `ctx.sessionQuery` service. */
export class SqliteSessionQueryEngine extends SessionQueryEngine {
  static override inject = ['sessions', 'sessionProjections']

  static Config: z<Config> = z.object({
    path: z.string().required(),
    openAt: z.union(['startup', 'first-search', 'never'] as const).default('startup'),
    journalMode: z.union(['wal', 'delete', 'truncate', 'persist'] as const).default('wal'),
    defaultLimit: z.number().step(1).min(1).max(SQLITE_MAX_PAGE_LIMIT).default(SESSION_QUERY_SQLITE_DEFAULT_LIMIT),
    maxLimit: z.number().step(1).min(1).max(SQLITE_MAX_PAGE_LIMIT).default(SESSION_QUERY_SQLITE_MAX_LIMIT),
    snippetChars: z.number().step(1).min(1).default(SESSION_QUERY_SQLITE_SNIPPET_CHARS),
    readWindowMax: z.number().step(1).min(0).default(SESSION_QUERY_READ_WINDOW_MAX),
    persistedReadConcurrency: z.number()
      .step(1)
      .min(1)
      .max(Number.MAX_SAFE_INTEGER)
      .default(SESSION_QUERY_DEFAULT_PERSISTED_INSPECT_CONCURRENCY),
    preparedSessionCacheSize: z.number()
      .step(1)
      .min(1)
      .max(Number.MAX_SAFE_INTEGER)
      .default(SESSION_QUERY_DEFAULT_PREPARED_SESSION_CACHE_SIZE),
    maxIndexSessionBytes: z.number()
      .step(1)
      .min(0)
      .max(Number.MAX_SAFE_INTEGER)
      .default(SESSION_QUERY_SQLITE_MAX_INDEX_SESSION_BYTES),
    reconcileBudgetMs: z.number().step(1).min(1).max(MAX_RECONCILE_BUDGET_MS),
  })

  /** Validated and defaulted backend configuration. */
  readonly config: ResolvedConfig

  private readonly _instance = randomUUID()
  private _ready: Promise<void> | undefined
  private _db: DatabaseSync | undefined
  private _persistenceBinding: PersistenceBinding = { identity: Symbol() }
  private _lastPersistenceIdentity: symbol | undefined
  private _persistenceEpoch = 0
  private _globalGeneration = 0
  private _localGeneration = 0
  private _tail: Promise<void> = Promise.resolve()
  private _closed = false
  private _closePromise: Promise<void> | undefined
  private readonly _optionalPersistenceFiber: Fiber

  constructor(ctx: Context, config: Config) {
    // The assignment expression resolves before the base constructor can
    // register `ctx.sessionQuery`; keep that same validated value afterward.
    super(ctx, config = resolveConfig(config))
    this.config = config as ResolvedConfig
    this._optionalPersistenceFiber = ctx.inject(['sessionPersistence'], (childCtx: Context) => {
      const service = childCtx.sessionPersistence
      const binding = { identity: Symbol(), service }
      this._persistenceBinding = binding
      childCtx.effect(() => () => {
        /* v8 ignore next -- a stale optional-service disposer cannot clear a replacement */
        if (this._persistenceBinding !== binding) return
        this._persistenceBinding = { identity: Symbol() }
      }, 'sessionQuerySqlite.persistenceBinding')
    })
    ctx.effect(() => {
      return () => this._optionalPersistenceFiber.dispose()
    }, 'sessionQuerySqlite.optionalPersistence')
    ctx.effect(() => async () => this.close(), 'sessionQuerySqlite.close')
  }

  /** Open eagerly only when activation owns the configured readiness boundary. */
  protected override async [Service.init](): Promise<void> {
    await super[Service.init]()
    if (this.config.openAt === 'startup') await this._ensureReady(undefined)
  }

  override async searchSessions(
    request: SessionSearchRequest,
    exec?: SessionSearchExecContext,
  ): Promise<SessionSearchPage<SessionSearchHit>> {
    this._assertSearchEnabled()
    const normalized = normalizeSessionRequest(request, this.config)
    const signal = exec?.signal
    return this._serialized(signal, async () => {
      await this._ensureReady(signal)
      const { binding: persistenceBinding, warning } = await this._reconcileBestEffort(signal)
      assertNotAborted(signal)
      const generation = String(this._globalGeneration)
      const fingerprint = requestFingerprint(normalized)
      const offset = normalized.cursor === undefined
        ? 0
        : this._decodeCursorOffset(normalized.cursor, 'sessions', fingerprint, generation)
      const rows = this._querySessions(normalized, offset, persistenceBinding)
      const result = page(rows, normalized.limit, row => this._sessionHit(row), cursorOffset => encodeCursor({
        version: 1,
        instance: this._instance,
        scope: 'sessions',
        fingerprint,
        generation,
        offset: cursorOffset,
      }), offset)
      return warning === undefined ? result : { ...result, warning }
    })
  }

  override async searchEvents(
    request: SessionEventSearchRequest,
    exec?: SessionSearchExecContext,
  ): Promise<SessionEventSearchPage> {
    this._assertSearchEnabled()
    const normalized = normalizeEventRequest(request, this.config)
    const signal = exec?.signal
    return this._serialized(signal, async () => {
      await this._ensureReady(signal)
      const { binding: persistenceBinding, warning } = await this._reconcileBestEffort(signal)
      assertNotAborted(signal)
      const target = this._targetObservation(normalized.sessionId, persistenceBinding)
      const fingerprint = requestFingerprint(normalized)
      const offset = normalized.cursor === undefined
        ? 0
        : this._decodeCursorOffset(normalized.cursor, 'events', fingerprint, target.generation)
      const rows = this._queryEvents(normalized, offset, persistenceBinding)
      const result = {
        session: target.header,
        ...page(rows, normalized.limit, row => this._eventHit(row), cursorOffset => encodeCursor({
          version: 1,
          instance: this._instance,
          scope: 'events',
          fingerprint,
          generation: target.generation,
          offset: cursorOffset,
        }), offset),
      }
      return warning === undefined ? result : { ...result, warning }
    })
  }

  /**
   * Reconcile within `reconcileBudgetMs` when configured. If the budget expires,
   * answer from the already-indexed corpus with a `warning` instead of failing
   * the search. Genuine persistence failures and caller aborts keep their
   * fail-loud propagation.
   */
  private async _reconcileBestEffort(
    signal: AbortSignal | undefined,
  ): Promise<{ binding: PersistenceBinding; warning?: string }> {
    const budgetMs = this.config.reconcileBudgetMs
    if (budgetMs === undefined) {
      return { binding: await this._reconcile(signal) }
    }
    const deadline = Date.now() + budgetMs
    const budget = new AbortController()
    const timer = setTimeout(() => { budget.abort() }, budgetMs)
    const combined = signal === undefined ? budget.signal : AbortSignal.any([signal, budget.signal])
    try {
      const { binding, degraded } = await this._reconcileWithDeadline(combined, deadline)
      return degraded
        ? {
          binding,
          warning: 'Search indexing did not finish in time; these results come from the already-indexed corpus and may omit recently changed sessions.',
        }
        : { binding }
    } catch (error: unknown) {
      // Degrade gracefully only when our own budget expired and the caller did not abort.
      if (budget.signal.aborted && !signal?.aborted) {
        this.ctx.logger.warn(
          `session-search: answering from the indexed corpus after reconciliation could not finish: ${errorMessage(error)}`,
        )
        return {
          binding: this._persistenceBinding,
          warning: 'Search indexing did not finish in time; these results come from the already-indexed corpus and may omit recently changed sessions.',
        }
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  /** Close the database after every accepted operation reaches quiescence. */
  close(): Promise<void> {
    this._closePromise ??= this._close()
    return this._closePromise
  }

  /**
   * Refuse full-text calls under `openAt: 'never'` before any request
   * normalization or SQLite work, so a disabled deployment never imports
   * node:sqlite, opens the index, or observes sources.
   */
  private _assertSearchEnabled(): void {
    if (this.config.openAt !== 'never') return
    throw new SessionQueryError(
      'session search is disabled: this deployment configures the session-query index with openAt "never"',
      'SESSION_QUERY_SEARCH_DISABLED',
    )
  }

  private async _close(): Promise<void> {
    this._closed = true
    await this._tail
    if (this._ready !== undefined) {
      try {
        await this._ready
      } catch (_openFailed) {
        // Opening already closed a partially-created handle; disposal only waits.
      }
    }
    this._db?.close()
    this._db = undefined
  }

  private async _open(): Promise<void> {
    this._db = await openSearchDatabase(this.config.path, this.config.journalMode)
    const state = this._db.prepare(
      'SELECT global_generation FROM search_state WHERE singleton = 1',
    ).get() as { global_generation: number }
    this._globalGeneration = state.global_generation
    this._localGeneration = state.global_generation
  }

  private async _ensureReady(signal: AbortSignal | undefined): Promise<void> {
    this._ready ??= this._open()
    try {
      await waitWithAbort(this._ready, signal)
    } catch (error: unknown) {
      if (isAbort(error)) throw error
      throw new SessionQueryError(
        `session-search SQLite index failed to open: ${errorMessage(error)}`,
        'SESSION_QUERY_INDEX_FAILED',
        { cause: error },
      )
    }
  }

  private async _serialized<T>(signal: AbortSignal | undefined, operation: () => Promise<T>): Promise<T> {
    if (this._isClosed()) throw indexClosed()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const prior = this._tail
    this._tail = prior.then(() => gate)
    try {
      await waitWithAbort(prior, signal)
    } catch (error: unknown) {
      release()
      throw error
    }
    if (this._isClosed()) {
      release()
      throw indexClosed()
    }
    try {
      assertNotAborted(signal)
      return await operation()
    } finally {
      release()
    }
  }

  private async _reconcile(signal: AbortSignal | undefined): Promise<PersistenceBinding> {
    return (await this._reconcileWithDeadline(signal, undefined)).binding
  }

  private async _reconcileWithDeadline(
    signal: AbortSignal | undefined,
    deadline: number | undefined,
  ): Promise<{ binding: PersistenceBinding; degraded: boolean }> {
    assertNotAborted(signal)
    const db = this._requireDb()
    const persistedRows = db.prepare(
      'SELECT id, revision, generation FROM persisted_sessions',
    ).all() as unknown as IndexedPersistedRow[]
    const liveRows = db.prepare(
      'SELECT id, fingerprint, persisted, generation FROM temp.live_sessions',
    ).all() as unknown as IndexedLiveRow[]
    const persistedById = new Map(persistedRows.map(row => [row.id as SessionId, row]))
    const liveById = new Map(liveRows.map(row => [row.id as SessionId, row]))
    const generationBefore = this._mainGeneration()
    const observation = await this._observeStable(persistedById, signal, deadline)
    assertNotAborted(signal)
    const persistentDeletes = observation.persistenceBinding.service === undefined
      ? []
      : persistedRows.filter(row => !observation.persisted.has(row.id as SessionId))
    const liveChanges = [...observation.live.values()].filter((entry) => {
      const indexed = liveById.get(entry.header.id)
      const persisted = observation.persisted.has(entry.header.id) ? 1 : 0
      return indexed?.fingerprint !== entry.fingerprint || indexed.persisted !== persisted
    })
    const liveDeletes = liveRows.filter(row => !observation.live.has(row.id as SessionId))
    const pointerChanged = this._lastPersistenceIdentity !== undefined
      && this._lastPersistenceIdentity !== observation.persistenceBinding.identity
    const hasWrites = persistentDeletes.length > 0
      || liveChanges.length > 0
      || liveDeletes.length > 0

    let nextMainGeneration = this._mainGeneration()
    let nextLocalGeneration = this._localGeneration
    if (persistentDeletes.length > 0) nextMainGeneration += 1
    const liveReplacements = liveChanges.map((entry) => {
      nextLocalGeneration = Math.max(nextLocalGeneration, nextMainGeneration) + 1
      return {
        entry,
        generation: nextLocalGeneration,
        persisted: observation.persisted.has(entry.header.id),
      }
    })

    if (hasWrites) {
      let began = false
      try {
        db.exec('BEGIN IMMEDIATE')
        began = true
        for (const row of persistentDeletes) this._deleteSession('persisted', row.id as SessionId)
        if (persistentDeletes.length > 0) {
          db.prepare('UPDATE search_state SET global_generation = ? WHERE singleton = 1').run(nextMainGeneration)
        }
        for (const row of liveDeletes) this._deleteSession('live', row.id as SessionId)
        for (const { entry, generation, persisted } of liveReplacements) {
          this._replaceLiveSession(entry, generation, persisted)
        }
        db.exec('COMMIT')
      } catch (error: unknown) {
        /* v8 ignore next -- a BEGIN failure has no transaction to roll back; the common wrapper still reports it. */
        if (began) {
          /* v8 ignore next 5 -- ROLLBACK failure requires a SQLite double fault; the original failure remains actionable. */
          try {
            db.exec('ROLLBACK')
          } catch (_rollbackFailed) {
            // The original SQLite failure remains the actionable cause.
          }
        }
        throw new SessionQueryError(
          `session-search reconciliation failed: ${errorMessage(error)}`,
          'SESSION_QUERY_INDEX_FAILED',
          { cause: error },
        )
      }
    }

    // Per-session persisted commits advanced the durable generation during observation;
    // sync the in-memory cursor generation strictly forward without moving backward.
    const mainAfter = this._mainGeneration()
    if (mainAfter > generationBefore) {
      this._globalGeneration = Math.max(this._globalGeneration + 1, mainAfter)
    }
    if (hasWrites || pointerChanged) this._globalGeneration += 1
    if (pointerChanged) this._persistenceEpoch += 1
    this._localGeneration = nextLocalGeneration
    this._lastPersistenceIdentity = observation.persistenceBinding.identity
    return {
      binding: observation.persistenceBinding,
      degraded: observation.degraded === true,
    }
  }

  private async _observeStable(
    indexed: Map<SessionId, IndexedPersistedRow>,
    signal: AbortSignal | undefined,
    deadline: number | undefined,
  ): Promise<Observation> {
    const budgetMs = this.config.reconcileBudgetMs
    let last: Observation | undefined
    let bindingChanged = false
    for (let attempt = 0; attempt < STABLE_OBSERVATION_ATTEMPTS; attempt += 1) {
      assertNotAborted(signal)
      const persistenceBinding = this._persistenceBinding
      const persistence = persistenceBinding.service
      const initiallyLive = new Set(this.ctx.sessions.list().map(session => session.id))
      let persisted = new Map<SessionId, ObservedPersistedSession>()
      let corpusStable = true
      let budgetExhausted = false
      if (persistence !== undefined) {
        try {
          const canReuseIndexed = this._lastPersistenceIdentity === undefined
            || this._lastPersistenceIdentity === persistenceBinding.identity
          const listOptions = signal === undefined ? undefined : { signal }
          const before = await persistence.list(listOptions)
          assertNotAborted(signal)
          persisted = materializePersistenceSnapshots(before)
          for (const entry of persisted.values()) {
            if (canReuseIndexed && indexed.get(entry.header.id)?.revision === entry.revision) continue
            // Skip work already shadowed by a live owner. The cold read is
            // non-mutating (interrupted turns are balanced in memory only), so
            // an owner attaching after this check cannot cause side effects;
            // the live-membership retry below makes the returned observation
            // live-preferred.
            if (initiallyLive.has(entry.header.id) || this.ctx.sessions.get(entry.header.id) !== undefined) continue
            if (deadline !== undefined && Date.now() >= deadline) { budgetExhausted = true; break }
            // A pathological oversized log would block reconciliation for every other
            // session; leave it out of the index (named in a warning) rather than cold-read it.
            if (
              this.config.maxIndexSessionBytes > 0
              && entry.sizeBytes !== undefined
              && entry.sizeBytes > this.config.maxIndexSessionBytes
            ) {
              this.ctx.logger.warn(
                `session-search: skipping oversized session "${entry.header.id}" (${entry.sizeBytes} bytes > ${this.config.maxIndexSessionBytes} ceiling)`,
              )
              continue
            }
            assertNotAborted(signal)
            let loaded: ColdSessionLog
            try {
              loaded = await readColdSessionLog(persistence, entry.header.id, signal)
            } catch (readError: unknown) {
              if (isAbort(readError) || signal?.aborted) throw readError
              if (isUnreadableSessionLog(readError)) {
                // One stored log the format layer refuses must not end the pass for
                // every other session; it stays unindexed and is named in the diagnostic.
                this.ctx.logger.warn(
                  `session-search: skipping unreadable session "${entry.header.id}": ${errorMessage(readError)}`,
                )
                continue
              }
              throw readError
            }
            assertNotAborted(signal)
            assertSessionHeadersCompatible(entry.header, loaded.header)
            try {
              const documents = await buildSessionEventSearchDocumentsAsync(
                loaded.header.id,
                loaded.events,
                this.replayMessageProjections,
                { signal },
              )
              entry.loaded = {
                header: structuredClone(loaded.header),
                inheritedEventCount: loaded.inheritedEventCount,
                documents,
                title: foldSessionTitle(loaded.events),
              }
              await this._commitPersistedSession(entry, indexed, signal)
            } catch (observeError: unknown) {
              if (isAbort(observeError) || signal?.aborted) throw observeError
              // Keep systemic SQLite/index failures distinct, or let callers skip
              // single-session extraction/observation faults without losing earlier commits.
              if (isUnreadableSessionLog(observeError) || !(observeError instanceof SessionQueryError)) {
                this.ctx.logger.warn(
                  `session-search: skipping unindexable session "${entry.header.id}": ${errorMessage(observeError)}`,
                )
                continue
              }
              throw observeError
            }
          }
          assertNotAborted(signal)
          if (!budgetExhausted && deadline !== undefined && Date.now() >= deadline) budgetExhausted = true
          if (!budgetExhausted) {
            const afterSnapshots = await persistence.list(listOptions)
            assertNotAborted(signal)
            const after = materializePersistenceSnapshots(afterSnapshots)
            const liveNow = new Set(this.ctx.sessions.list().map(session => session.id))
            corpusStable = samePersistenceSnapshots(persisted, after, liveNow)
          }
          if (this._persistenceBinding !== persistenceBinding) { bindingChanged = true; continue }
        } catch (error: unknown) {
          if (isAbort(error) || signal?.aborted) {
            throw new SessionQueryError('session-search aborted', 'SESSION_QUERY_ABORTED', {
              cause: error,
            })
          }
          if (this._persistenceBinding !== persistenceBinding) { bindingChanged = true; continue }
          if (error instanceof SessionQueryError) throw error
          throw new SessionQueryError(
            `session-search persistence observation failed: ${errorMessage(error)}`,
            'SESSION_QUERY_PERSISTENCE_FAILED',
            { cause: error },
          )
        }
      }
      const live = new Map<SessionId, ObservedSession>()
      for (const session of this.ctx.sessions.list()) {
        assertNotAborted(signal)
        const observed = await observeLive(session, signal, this.replayMessageProjections)
        const durable = persisted.get(session.id)
        if (durable !== undefined) assertSessionHeadersCompatible(observed.header, durable.header)
        live.set(session.id, observed)
      }
      const observation: Observation = {
        persistenceBinding,
        persisted,
        live,
        ...(budgetExhausted ? { degraded: true } : {}),
      }
      if (corpusStable && !budgetExhausted && sameSessionIds(initiallyLive, live)) return observation
      last = observation
      if (budgetExhausted) break
      if (deadline !== undefined && Date.now() >= deadline) break
    }
    // Graceful mode: a corpus under continuous write never produces two identical
    // snapshots. Accept the last per-session-consistent observation instead of
    // failing the search; the revision check re-indexes whatever changed next time.
    // A flapping persistence binding is a real fault and still refuses.
    if (budgetMs !== undefined && last !== undefined && !bindingChanged) {
      this.ctx.logger.warn(
        `session-query: accepted an unstable persistence observation within the ${String(budgetMs)} ms reconcile budget; results may lag one revision`,
      )
      return last
    }
    throw new SessionQueryError(
      'session-search persistence observation did not stabilize after one retry',
      'SESSION_QUERY_PERSISTENCE_FAILED',
    )
  }

  /**
   * Publish one observed persisted session in its own transaction, then release its
   * log. Each committed session survives an interrupted or failed pass, and the
   * revision check skips it on the next attempt; peak memory stays at one log.
   */
  private async _commitPersistedSession(
    entry: ObservedPersistedSession,
    indexed: Map<SessionId, IndexedPersistedRow>,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    const loaded = entry.loaded
    /* v8 ignore next -- callers commit immediately after a successful observation */
    if (loaded === undefined) return
    const db = this._requireDb()
    const generation = this._mainGeneration() + 1
    let began = false
    try {
      db.exec('BEGIN IMMEDIATE')
      began = true
      this._deleteSession('persisted', entry.header.id)
      db.prepare(`
        INSERT INTO persisted_sessions
          (id, version, created_at, cwd, parent_session, seed_length, delegation_depth, agent_preset, agent_id, title, revision, generation)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        ...headerBindings(loaded.header, loaded.inheritedEventCount, loaded.title),
        entry.revision,
        generation,
      )
      const insert = db.prepare(`
        INSERT INTO persisted_docs (text, session_id, seq, type, time, surface, codepoint_length)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      const documents = loaded.documents
      // Insert in batches and yield between them so a multi-hundred-MB session indexes
      // without blocking the host thread. The transaction stays open across yields and
      // commits atomically; an abort rolls the whole session back.
      for (let start = 0; start < documents.length; start += SESSION_INDEX_BATCH) {
        const batch = documents.slice(start, start + SESSION_INDEX_BATCH)
        for (const document of batch) {
          insertDocumentRow(insert, document)
        }
        if (start + SESSION_INDEX_BATCH < documents.length) {
          await new Promise<void>(resolve => setImmediate(resolve))
          assertNotAborted(signal)
        }
      }
      db.prepare('UPDATE search_state SET global_generation = ? WHERE singleton = 1').run(generation)
      db.exec('COMMIT')
    } catch (error: unknown) {
      /* v8 ignore next -- a BEGIN failure has no transaction to roll back; the wrapper still reports it. */
      if (began) {
        /* v8 ignore next 5 -- ROLLBACK failure requires a SQLite double fault; the original failure remains actionable. */
        try {
          db.exec('ROLLBACK')
        } catch (_rollbackFailed) {
          // The original SQLite failure remains the actionable cause.
        }
      }
      if (isAbort(error) || signal?.aborted) {
        throw new SessionQueryError('session-search aborted', 'SESSION_QUERY_ABORTED', { cause: error })
      }
      throw new SessionQueryError(
        `session-search reconciliation failed: ${errorMessage(error)}`,
        'SESSION_QUERY_INDEX_FAILED',
        { cause: error },
      )
    }
    indexed.set(entry.header.id, { id: entry.header.id, revision: entry.revision, generation })
    entry.loaded = undefined
  }

  private _mainGeneration(): number {
    const row = this._requireDb().prepare(
      'SELECT global_generation FROM search_state WHERE singleton = 1',
    ).get() as { global_generation: number }
    return row.global_generation
  }

  /**
   * Resolve a continuation cursor to its offset. Under a configured reconcile
   * budget a corpus generation that moved since the cursor was issued is
   * tolerated: `_reconcile` already re-indexed the change incrementally, so the
   * page is served from the same offset against the current index rather than
   * refused. Without the budget the strict stale-cursor refusal stands.
   */
  private _decodeCursorOffset(
    cursor: SessionSearchCursorValue,
    scope: CursorPayload['scope'],
    fingerprint: string,
    generation: string,
  ): number {
    const decoded = decodeCursor(
      cursor,
      this._instance,
      scope,
      fingerprint,
      generation,
      this.config.reconcileBudgetMs !== undefined,
    )
    if (decoded.staleGeneration) {
      this.ctx.logger.warn(
        'session-query: continuing a stale search cursor after incremental reconcile; results may shift by one revision',
      )
    }
    return decoded.offset
  }

  private _deleteSession(source: 'persisted' | 'live', id: SessionId): void {
    const db = this._requireDb()
    if (source === 'persisted') {
      db.prepare('DELETE FROM persisted_docs WHERE session_id = ?').run(id)
      db.prepare('DELETE FROM persisted_sessions WHERE id = ?').run(id)
    } else {
      db.prepare('DELETE FROM temp.live_docs WHERE session_id = ?').run(id)
      db.prepare('DELETE FROM temp.live_sessions WHERE id = ?').run(id)
    }
  }

  private _replaceLiveSession(entry: ObservedSession, generation: number, persisted: boolean): void {
    this._deleteSession('live', entry.header.id)
    const db = this._requireDb()
    db.prepare(`
      INSERT INTO temp.live_sessions
        (id, version, created_at, cwd, parent_session, seed_length, delegation_depth, agent_preset, agent_id, title, fingerprint, persisted, generation)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ...headerBindings(entry.header, entry.inheritedEventCount, entry.title),
      entry.fingerprint,
      persisted ? 1 : 0,
      generation,
    )
    const insert = db.prepare(`
      INSERT INTO temp.live_docs (text, session_id, seq, type, time, surface, codepoint_length)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    for (const document of entry.documents) {
      insertDocumentRow(insert, document)
    }
  }

  private _querySessions(
    request: NormalizedSessionRequest,
    offset: number,
    persistenceBinding: PersistenceBinding,
  ): SearchRow[] {
    const candidates = candidateDocumentsSql()
    const expression = buildFtsQuery(request.query)
    const sessionWhere = buildSessionWhere(request.sessionFilters)
    const eventWhere = buildEventWhere(request.eventFilters)
    assertFts5OuterPredicateCount(sessionWhere.predicateCount + eventWhere.predicateCount)
    const where = [sessionWhere.sql, eventWhere.sql].filter(Boolean).join(' AND ')
    const bindings = [
      ...candidateDocumentsParams(expression, persistenceBinding.service !== undefined),
      ...sessionWhere.params,
      ...eventWhere.params,
      request.limit + 1,
      offset,
    ]
    assertPortableBindingCount(bindings.length)
    const ranked = this._requireDb().prepare(`
      ${candidates.sql},
      filtered AS (
        SELECT * FROM candidates ${where.length === 0 ? '' : `WHERE ${where}`}
      ),
      ranked AS (
        SELECT *, ROW_NUMBER() OVER (
          PARTITION BY session_id
          ORDER BY rank_score ASC, time DESC, document_length ASC, seq DESC
        ) AS event_rank
        FROM filtered
      )
      SELECT ${RANKED_ROW_COLUMNS} FROM ranked
      WHERE event_rank = 1
      ORDER BY rank_score ASC, time DESC, document_length ASC, session_id ASC, seq DESC
      LIMIT ? OFFSET ?
    `).all(...bindings) as unknown as RankedSearchRow[]
    return this._highlightRankedRows(ranked, expression)
  }

  private _queryEvents(
    request: NormalizedEventRequest,
    offset: number,
    persistenceBinding: PersistenceBinding,
  ): SearchRow[] {
    const candidates = candidateDocumentsSql()
    const expression = buildFtsQuery(request.query)
    const eventWhere = buildEventWhere(request.filters)
    assertFts5OuterPredicateCount(1 + eventWhere.predicateCount)
    const where = ['session_id = ?', eventWhere.sql].filter(Boolean).join(' AND ')
    const bindings = [
      ...candidateDocumentsParams(expression, persistenceBinding.service !== undefined),
      request.sessionId,
      ...eventWhere.params,
      request.limit + 1,
      offset,
    ]
    assertPortableBindingCount(bindings.length)
    const ranked = this._requireDb().prepare(`
      ${candidates.sql}
      SELECT ${RANKED_ROW_COLUMNS} FROM candidates
      WHERE ${where}
      ORDER BY rank_score ASC, time DESC, document_length ASC, seq DESC
      LIMIT ? OFFSET ?
    `).all(...bindings) as unknown as RankedSearchRow[]
    return this._highlightRankedRows(ranked, expression)
  }

  private _highlightRankedRows(
    rows: readonly RankedSearchRow[],
    expression: string,
  ): SearchRow[] {
    if (rows.length === 0) return []
    const byteLength = Buffer.byteLength(FTS_HIGHLIGHT_START, 'utf8')
    const snippetChars = this.config.snippetChars
    const db = this._requireDb()
    const marked = new Map<string, Pick<SearchRow, 'match_count' | 'snippet_text'>>()
    for (const [table, live] of [['persisted_docs', 0], ['live_docs', 1]] as const) {
      const rowids = rows.filter(row => row.live === live).map(row => row.doc_rowid)
      if (rowids.length === 0) continue
      const highlighted = db.prepare(`
        WITH marked AS (
          SELECT rowid AS doc_rowid, highlight(${table}, 0, ?, ?) AS marked_text
          FROM ${table}
          WHERE ${table} MATCH ? AND rowid IN (SELECT value FROM json_each(?))
        )
        SELECT doc_rowid,
          (
            length(CAST(marked_text AS BLOB))
            - length(CAST(replace(marked_text, ?, '') AS BLOB))
          ) / ? AS match_count,
          substr(marked_text, max(1, instr(marked_text, ?) - ?), ?) AS snippet_text
        FROM marked
      `).all(
        FTS_HIGHLIGHT_START,
        FTS_HIGHLIGHT_END,
        expression,
        `[${rowids.join(',')}]`,
        FTS_HIGHLIGHT_START,
        byteLength,
        FTS_HIGHLIGHT_START,
        snippetChars,
        snippetChars * 4,
      ) as unknown as Array<Pick<RankedSearchRow, 'doc_rowid'> & Pick<SearchRow, 'match_count' | 'snippet_text'>>
      for (const row of highlighted) {
        marked.set(`${live}:${row.doc_rowid}`, row)
      }
    }
    return rows.map((row) => {
      const key = `${row.live}:${row.doc_rowid}`
      const highlighted = marked.get(key)
      if (highlighted === undefined) {
        throw new SessionQueryError(
          `highlight row ${key} missing from the selected page`,
          'SESSION_QUERY_INDEX_FAILED',
        )
      }
      return { ...row, snippet_text: highlighted.snippet_text, match_count: highlighted.match_count }
    })
  }

  /**
   * Serve titles from the indexed session rows (folded at observation time) instead of
   * cold-reading each session, so a search's title step does not re-decode large logs.
   * Sessions absent from the index fall back to the corpus observation.
   */
  override async readTitleSnapshots(
    sessionIds: readonly SessionId[],
    signal?: AbortSignal,
  ): Promise<SessionTitleObservationResult[]> {
    signal?.throwIfAborted()
    if (this._db === undefined) return super.readTitleSnapshots(sessionIds, signal)
    const db = this._db
    const columns = 'id AS session_id, version, created_at, cwd, parent_session, seed_length, delegation_depth, agent_preset, agent_id, title'
    const liveStmt = db.prepare(`SELECT ${columns} FROM temp.live_sessions WHERE id = ?`)
    const persistedStmt = db.prepare(`SELECT ${columns} FROM persisted_sessions WHERE id = ?`)
    const byId = new Map<SessionId, SessionTitleObservationResult>()
    const missing: SessionId[] = []
    for (const id of sessionIds) {
      if (byId.has(id)) continue
      const row = (liveStmt.get(id) ?? persistedStmt.get(id)) as (SessionHeaderRow & { title: string | null }) | undefined
      // A SQL NULL means the row predates the title column (additive migration);
      // `'null'` means observed with no title event.
      if (row === undefined || row.title === null) { missing.push(id); continue }
      const title = JSON.parse(row.title) as SessionTitleSnapshot | null
      byId.set(id, {
        sessionId: id,
        status: 'fulfilled',
        value: {
          session: rowHeader(row),
          ...title === null ? {} : { title },
        },
      })
    }
    if (missing.length > 0) {
      const backfill = db.prepare('UPDATE persisted_sessions SET title = ? WHERE id = ?')
      for (const result of await super.readTitleSnapshots(missing, signal)) {
        byId.set(result.sessionId, result)
        if (result.status === 'fulfilled') {
          backfill.run(result.value.title === undefined ? 'null' : JSON.stringify(result.value.title), result.sessionId)
        }
      }
    }
    return sessionIds.map((id) => {
      const result = byId.get(id)
      /* v8 ignore next -- `sessionIds` entries were all inserted via `byId` or `missing` above */
      if (result === undefined) {
        throw new SessionQueryError(`title observation missing for session "${id}"`, 'SESSION_QUERY_INDEX_FAILED')
      }
      return result
    })
  }

  private _targetObservation(
    sessionId: SessionId,
    persistenceBinding: PersistenceBinding,
  ): { header: SessionHeader; generation: string } {
    const db = this._requireDb()
    const live = db.prepare(
      `SELECT
        id AS session_id, version, created_at, cwd, parent_session, seed_length, delegation_depth, agent_preset, agent_id, generation
      FROM temp.live_sessions
      WHERE id = ?`,
    ).get(sessionId) as (SessionHeaderRow & { generation: number }) | undefined
    if (live !== undefined) {
      return { header: rowHeader(live), generation: `live:${live.generation}` }
    }
    if (persistenceBinding.service !== undefined) {
      const persisted = db.prepare(
        `SELECT
          id AS session_id, version, created_at, cwd, parent_session, seed_length, delegation_depth, agent_preset, agent_id, generation
        FROM persisted_sessions
        WHERE id = ?`,
      ).get(sessionId) as (SessionHeaderRow & { generation: number }) | undefined
      if (persisted !== undefined) {
        return {
          header: rowHeader(persisted),
          generation: `persisted:${this._persistenceEpoch}:${persisted.generation}`,
        }
      }
    }
    throw new SessionQueryError(
      `session "${sessionId}" not found`,
      'SESSION_QUERY_SESSION_NOT_FOUND',
    )
  }

  private _sessionHit(row: SearchRow): SessionSearchHit {
    return {
      header: rowHeader(row),
      live: row.live === 1,
      persisted: row.persisted === 1,
      bestMatch: this._eventHit(row),
    }
  }

  private _eventHit(row: SearchRow): SessionEventSearchHit {
    return {
      sessionId: row.session_id as SessionId,
      seq: SessionSeq(row.seq),
      type: row.type as SessionEventSearchHit['type'],
      time: row.time,
      surface: row.surface as SessionEventSearchHit['surface'],
      snippet: makeSnippet(row.snippet_text, this.config.snippetChars),
    }
  }

  private _requireDb(): DatabaseSync {
    /* v8 ignore next -- callers await `_ready`; this guards lifecycle misuse */
    if (this._db === undefined) throw indexClosed()
    return this._db
  }

  private _isClosed(): boolean {
    return this._closed
  }
}

/**
 * The header columns both session upserts bind, in the order their INSERT
 * lists them. The two statements differ only in what they append after these.
 * @param header - the session header being written.
 * @returns one bound value per header column.
 */
function insertDocumentRow(
  insert: ReturnType<DatabaseSync['prepare']>,
  document: SessionEventSearchDocument,
): void {
  const text = tokenizeSearchText(sanitizeFtsText(document.text))
  insert.run(
    text,
    document.sessionId,
    document.seq,
    document.type,
    document.time,
    document.surface,
    codepointLength(document.text),
  )
}

function headerBindings(
  header: SessionHeader,
  inheritedEventCount: SessionLogOffset,
  title: SessionTitleSnapshot | undefined,
): (string | number | null)[] {
  return [
    header.id,
    header.version,
    header.createdAt,
    header.cwd ?? null,
    header.parentSession ?? null,
    header.isSeeded ? inheritedEventCount : null,
    header.delegationDepth ?? null,
    header.agentPreset ?? null,
    header.agentId ?? null,
    title === undefined ? 'null' : JSON.stringify(title),
  ]
}

function candidateDocumentsSql(): { sql: string } {
  return {
    sql: `WITH candidates AS (
      SELECT
        pd.rowid AS doc_rowid,
        pd.session_id AS session_id,
        ps.version AS version,
        ps.created_at AS created_at,
        ps.cwd AS cwd,
        ps.parent_session AS parent_session,
        ps.seed_length AS seed_length,
        ps.delegation_depth AS delegation_depth,
        ps.agent_preset AS agent_preset,
        ps.agent_id AS agent_id,
        0 AS live,
        1 AS persisted,
        CAST(pd.seq AS INTEGER) AS seq,
        pd.type AS type,
        CAST(pd.time AS INTEGER) AS time,
        pd.surface AS surface,
        CAST(pd.codepoint_length AS INTEGER) AS document_length,
        bm25(persisted_docs) AS rank_score
      FROM persisted_docs AS pd
      JOIN persisted_sessions AS ps ON ps.id = pd.session_id
      WHERE persisted_docs MATCH ?
        AND ? = 1
        AND NOT EXISTS (SELECT 1 FROM temp.live_sessions AS ls WHERE ls.id = pd.session_id)
      UNION ALL
      SELECT
        ld.rowid AS doc_rowid,
        ld.session_id AS session_id,
        ls.version AS version,
        ls.created_at AS created_at,
        ls.cwd AS cwd,
        ls.parent_session AS parent_session,
        ls.seed_length AS seed_length,
        ls.delegation_depth AS delegation_depth,
        ls.agent_preset AS agent_preset,
        ls.agent_id AS agent_id,
        1 AS live,
        CASE WHEN ? = 1 THEN ls.persisted ELSE 0 END AS persisted,
        CAST(ld.seq AS INTEGER) AS seq,
        ld.type AS type,
        CAST(ld.time AS INTEGER) AS time,
        ld.surface AS surface,
        CAST(ld.codepoint_length AS INTEGER) AS document_length,
        bm25(live_docs) AS rank_score
      FROM temp.live_docs AS ld
      JOIN temp.live_sessions AS ls ON ls.id = ld.session_id
      WHERE live_docs MATCH ?
    )`,
  }
}

function candidateDocumentsParams(
  expression: string,
  persistenceVisible: boolean,
): Array<string | number> {
  const visible = persistenceVisible ? 1 : 0
  return [
    expression,
    visible,
    visible,
    expression,
  ]
}

async function observeLive(
  session: Session,
  signal: AbortSignal | undefined,
  projections: readonly SessionMessageProjection[],
): Promise<ObservedSession> {
  // The store deep-freezes every event and replaces the snapshot array on append,
  // so the observation borrows the immutable cut instead of cloning the whole log.
  // oxlint-disable-next-line typescript/no-deprecated -- Existing Session history read; migration deferred.
  const events = session.snapshotEvents()
  // Yield periodically so a reconciliation budget can interrupt a large live session
  // and the event loop stays responsive while it is observed.
  const hash = createHash('sha256').update(JSON.stringify({ header: session.header, inheritedEventCount: session.inheritedEventCount }))
  for (const [index, event] of events.entries()) {
    hash.update('\n')
    hash.update(JSON.stringify(event))
    if ((index + 1) % 512 === 0 && index + 1 < events.length) {
      assertNotAborted(signal)
      await new Promise<void>(resolve => setImmediate(resolve))
    }
  }
  assertNotAborted(signal)
  return {
    header: session.header,
    inheritedEventCount: session.inheritedEventCount,
    documents: await buildSessionEventSearchDocumentsAsync(session.header.id, events, projections, { signal }),
    fingerprint: hash.digest('base64url'),
    title: foldSessionTitle(events),
  }
}

function materializePersistenceSnapshots(
  snapshots: readonly SessionPersistenceSnapshot[],
): Map<SessionId, ObservedPersistedSession> {
  if (!isRuntimeArray(snapshots)) throw new Error('persistence snapshots must be an array')
  const result = new Map<SessionId, ObservedPersistedSession>()
  for (const snapshot of snapshots) {
    if (typeof snapshot.revision !== 'string') {
      throw new Error('persistence snapshot revision must be a string')
    }
    const header = structuredClone(snapshot.header)
    if (result.has(header.id)) {
      throw new Error(`persistence listed duplicate session "${header.id}"`)
    }
    result.set(header.id, { header, revision: snapshot.revision, sizeBytes: snapshot.sizeBytes })
  }
  return result
}

function samePersistenceSnapshots(
  before: ReadonlyMap<SessionId, ObservedPersistedSession>,
  after: ReadonlyMap<SessionId, ObservedPersistedSession>,
  liveIds: ReadonlySet<SessionId>,
): boolean {
  // Live owners shadow their persisted rows, and their write-behind flushes change
  // the durable revision continuously; that churn must not starve the stability gate.
  let beforeCount = 0
  for (const id of before.keys()) if (!liveIds.has(id)) beforeCount += 1
  let afterCount = 0
  for (const id of after.keys()) if (!liveIds.has(id)) afterCount += 1
  if (beforeCount !== afterCount) return false
  for (const [id, first] of before) {
    if (liveIds.has(id)) continue
    const second = after.get(id)
    if (
      second === undefined
      || first.revision !== second.revision
      || !sameHeader(first.header, second.header)
    ) return false
  }
  return true
}

function sameSessionIds(
  before: ReadonlySet<SessionId>,
  after: ReadonlyMap<SessionId, ObservedSession>,
): boolean {
  if (before.size !== after.size) return false
  for (const id of before) {
    if (!after.has(id)) return false
  }
  return true
}

function sameHeader(a: SessionHeader, b: SessionHeader): boolean {
  return a.id === b.id
    && a.createdAt === b.createdAt
    && a.cwd === b.cwd
    && a.parentSession === b.parentSession
    && a.isSeeded === b.isSeeded
    && (a.delegationDepth ?? 0) === (b.delegationDepth ?? 0)
    && a.agentPreset === b.agentPreset
    && a.agentId === b.agentId
}

function rowHeader(row: SessionHeaderRow): SessionHeader {
  return {
    version: SESSION_FORMAT_VERSION,
    id: row.session_id as SessionId,
    createdAt: row.created_at,
    ...row.cwd === null ? {} : { cwd: row.cwd },
    ...row.parent_session === null ? {} : { parentSession: row.parent_session as SessionId },
    isSeeded: row.seed_length !== null,
    ...row.delegation_depth === null ? {} : { delegationDepth: row.delegation_depth },
    ...row.agent_preset === null ? {} : { agentPreset: row.agent_preset },
    ...row.agent_id === null ? {} : { agentId: row.agent_id },
  }
}

function page<Row, Item>(
  rows: readonly Row[],
  limit: number,
  convert: (row: Row) => Item,
  nextCursor: (offset: number) => SessionSearchCursorValue,
  offset: number,
): SessionSearchPage<Item> {
  const hasMore = rows.length > limit
  return {
    items: rows.slice(0, limit).map(convert),
    ...hasMore ? { nextCursor: nextCursor(offset + limit) } : {},
  }
}

function encodeCursor(payload: CursorPayload): SessionSearchCursorValue {
  return brandString<SessionSearchCursorValue>(Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url'))
}

function decodeCursor(
  cursor: SessionSearchCursorValue,
  instance: string,
  scope: CursorPayload['scope'],
  fingerprint: string,
  generation: string,
  continueOnStaleGeneration: boolean,
): { offset: number; staleGeneration: boolean } {
  let decoded: Partial<CursorPayload>
  try {
    decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Partial<CursorPayload>
  } catch (error: unknown) {
    throw invalidCursor(error)
  }
  if (
    decoded.version !== 1
    || decoded.instance !== instance
    || decoded.scope !== scope
    || decoded.fingerprint !== fingerprint
    || !Number.isSafeInteger(decoded.offset)
    || decoded.offset === undefined
    || decoded.offset < 0
  ) {
    throw invalidCursor(new Error('cursor does not belong to this normalized request'))
  }
  const staleGeneration = decoded.generation !== generation
  if (staleGeneration && !continueOnStaleGeneration) {
    throw new SessionQueryError(
      'session-search cursor is stale because its relevant corpus changed',
      'SESSION_QUERY_STALE_CURSOR',
    )
  }
  return { offset: decoded.offset, staleGeneration }
}

function invalidCursor(cause: unknown): SessionQueryError {
  return new SessionQueryError(
    'session-search cursor is invalid',
    'SESSION_QUERY_INVALID_CURSOR',
    { cause },
  )
}

function resolveConfig(config: Config): ResolvedConfig {
  const resolved: ResolvedConfig = {
    path: config.path,
    openAt: config.openAt ?? 'startup',
    journalMode: config.journalMode ?? 'wal',
    defaultLimit: config.defaultLimit ?? SESSION_QUERY_SQLITE_DEFAULT_LIMIT,
    maxLimit: config.maxLimit ?? SESSION_QUERY_SQLITE_MAX_LIMIT,
    snippetChars: config.snippetChars ?? SESSION_QUERY_SQLITE_SNIPPET_CHARS,
    readWindowMax: config.readWindowMax ?? SESSION_QUERY_READ_WINDOW_MAX,
    persistedReadConcurrency: config.persistedReadConcurrency
      ?? SESSION_QUERY_DEFAULT_PERSISTED_INSPECT_CONCURRENCY,
    preparedSessionCacheSize: config.preparedSessionCacheSize
      ?? SESSION_QUERY_DEFAULT_PREPARED_SESSION_CACHE_SIZE,
    maxIndexSessionBytes: config.maxIndexSessionBytes
      ?? SESSION_QUERY_SQLITE_MAX_INDEX_SESSION_BYTES,
    ...config.reconcileBudgetMs === undefined ? {} : { reconcileBudgetMs: config.reconcileBudgetMs },
  }
  if (typeof resolved.path !== 'string' || resolved.path.trim().length === 0) {
    throw invalidConfig('path must not be blank')
  }
  const openPhases: readonly string[] = ['startup', 'first-search', 'never']
  if (!openPhases.includes(resolved.openAt)) throw invalidConfig('openAt is not supported')
  assertPageLimit('defaultLimit', resolved.defaultLimit)
  assertPageLimit('maxLimit', resolved.maxLimit)
  assertPositiveInteger('snippetChars', resolved.snippetChars)
  if (!Number.isInteger(resolved.readWindowMax) || resolved.readWindowMax < 0) {
    throw invalidConfig('readWindowMax must be a non-negative integer')
  }
  if (
    !Number.isSafeInteger(resolved.persistedReadConcurrency)
    || resolved.persistedReadConcurrency < 1
  ) {
    throw invalidConfig('persistedReadConcurrency must be a positive safe integer')
  }
  if (
    !Number.isSafeInteger(resolved.preparedSessionCacheSize)
    || resolved.preparedSessionCacheSize < 1
  ) {
    throw invalidConfig('preparedSessionCacheSize must be a positive safe integer')
  }
  if (
    !Number.isSafeInteger(resolved.maxIndexSessionBytes)
    || resolved.maxIndexSessionBytes < 0
  ) {
    throw invalidConfig('maxIndexSessionBytes must be a non-negative safe integer')
  }
  if (
    resolved.reconcileBudgetMs !== undefined
    && (
      !Number.isSafeInteger(resolved.reconcileBudgetMs)
      || resolved.reconcileBudgetMs < 1
      || resolved.reconcileBudgetMs > MAX_RECONCILE_BUDGET_MS
    )
  ) {
    throw invalidConfig('reconcileBudgetMs must be a positive safe integer within the timer delay limit')
  }
  if (resolved.defaultLimit > resolved.maxLimit) {
    throw invalidConfig('defaultLimit must be less than or equal to maxLimit')
  }
  const journalModes: readonly string[] = ['wal', 'delete', 'truncate', 'persist']
  if (!journalModes.includes(resolved.journalMode)) throw invalidConfig('journalMode is not supported')
  return resolved
}

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) throw invalidConfig(`${name} must be a positive integer`)
}

function assertPageLimit(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value > SQLITE_MAX_PAGE_LIMIT) {
    throw invalidConfig(`${name} must be an integer between 1 and ${SQLITE_MAX_PAGE_LIMIT}`)
  }
}

function invalidConfig(detail: string): SessionQueryError {
  return new SessionQueryError(
    `session-search SQLite config: ${detail}`,
    'SESSION_QUERY_INVALID_CONFIG',
  )
}

function indexClosed(): SessionQueryError {
  return new SessionQueryError('session-search SQLite index is closed', 'SESSION_QUERY_INDEX_FAILED')
}

function assertNotAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new SessionQueryError('session-search aborted', 'SESSION_QUERY_ABORTED')
  }
}

function waitWithAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return promise
  if (signal.aborted) return Promise.reject(new SessionQueryError('session-search aborted', 'SESSION_QUERY_ABORTED'))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new SessionQueryError('session-search aborted', 'SESSION_QUERY_ABORTED'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(asError(error))
      },
    )
  })
}

function isAbort(error: unknown): boolean {
  return error instanceof SessionQueryError && error.code === 'SESSION_QUERY_ABORTED'
}

function asError(error: unknown): Error {
  return error instanceof Error
    ? error
    : new Error('session-search dependency rejected with a non-Error value', { cause: error })
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error'
}

function isRuntimeArray(value: unknown): boolean {
  return Array.isArray(value)
}

/**
 * Whether a cold-read failure belongs to one stored log rather than the source.
 * Name-based like the observation reader's mapping: the format and persistence
 * packages own these error classes across package boundaries.
 */
function isUnreadableSessionLog(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'SessionFormatUnsupportedError'
    || error.name === 'SessionPersistenceCorruptionError'
}

export default SqliteSessionQueryEngine
