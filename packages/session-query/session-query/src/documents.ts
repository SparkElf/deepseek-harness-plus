/** Shared event metadata and semantic-document projection. */

import { currentSessionMessageProjections } from '@deepseek-ai/dsh-session-format-catalog/message-projections'
import { foldSurface } from '@deepseek-ai/dsh-session-store'
import type { SessionEvent, SessionId, SessionMessageProjection, SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEventRecord, SessionEventSearchDocument, SessionEventSurface } from './types.ts'
import { SessionQueryError } from './config.ts'
import { extractSessionEventText } from './extraction.ts'

/**
 * Project a raw log into lightweight surface-aware event records.
 * @param sessionId - session that owns the log.
 * @param events - complete contiguous raw event log.
 * @param projections - replay definitions this log was written under; catalog-only when omitted.
 * @returns one record per event in ascending seq order.
 */
export function buildSessionEventRecords(
  sessionId: SessionId,
  events: readonly SessionEvent[],
  projections: readonly SessionMessageProjection[] = currentSessionMessageProjections,
): SessionEventRecord[] {
  const surfaceBySeq = classifySurface(events, projections)
  return events.map(event => ({
    sessionId,
    seq: event.seq,
    type: event.type,
    time: event.time,
    surface: surfaceBySeq.get(event.seq) ?? 'log-only',
  }))
}

function extractEventDocument(
  sessionId: SessionId,
  event: SessionEvent,
  surfaceBySeq: ReadonlyMap<SessionSeq, SessionEventSurface>,
): SessionEventSearchDocument | undefined {
  const text = extractSessionEventText(event)
  if (text.length === 0) return undefined
  return {
    sessionId,
    seq: event.seq,
    type: event.type,
    time: event.time,
    surface: surfaceBySeq.get(event.seq) ?? 'log-only',
    text,
  }
}

/**
 * Build first-party semantic documents for one complete raw event log.
 * @param sessionId - session that owns the log.
 * @param events - complete contiguous raw event log.
 * @param projections - replay definitions this log was written under; catalog-only when omitted.
 * @returns searchable documents in ascending seq order; structural events are omitted.
 */
export function buildSessionEventSearchDocuments(
  sessionId: SessionId,
  events: readonly SessionEvent[],
  projections: readonly SessionMessageProjection[] = currentSessionMessageProjections,
): SessionEventSearchDocument[] {
  const surfaceBySeq = classifySurface(events, projections)
  const documents: SessionEventSearchDocument[] = []
  for (const event of events) {
    const document = extractEventDocument(sessionId, event, surfaceBySeq)
    if (document !== undefined) documents.push(document)
  }
  return documents
}

/** Default event batch between event-loop yields during async document extraction. */
export const SESSION_DOCUMENT_EXTRACT_BATCH = 512

/**
 * Async variant of {@link buildSessionEventSearchDocuments} that yields to the event
 * loop every `batchSize` events, so observing a large live session does not block the
 * host thread past a reconciliation budget. Surface classification folds the log once.
 * @param sessionId - session that owns the log.
 * @param events - complete contiguous raw event log.
 * @param projections - replay definitions this log was written under; catalog-only when omitted.
 * @param options - batch size between yields and optional cancellation.
 * @returns searchable documents in ascending seq order; structural events are omitted.
 */
export async function buildSessionEventSearchDocumentsAsync(
  sessionId: SessionId,
  events: readonly SessionEvent[],
  projections: readonly SessionMessageProjection[] = currentSessionMessageProjections,
  options: { batchSize?: number; signal?: AbortSignal | undefined } = {},
): Promise<SessionEventSearchDocument[]> {
  options.signal?.throwIfAborted()
  const surfaceBySeq = classifySurface(events, projections)
  const batchSize = options.batchSize ?? SESSION_DOCUMENT_EXTRACT_BATCH
  const documents: SessionEventSearchDocument[] = []
  for (const [index, event] of events.entries()) {
    const document = extractEventDocument(sessionId, event, surfaceBySeq)
    if (document !== undefined) documents.push(document)
    if ((index + 1) % batchSize === 0 && index + 1 < events.length) {
      options.signal?.throwIfAborted()
      await new Promise<void>(resolve => setImmediate(resolve))
    }
  }
  return documents
}

function classifySurface(
  events: readonly SessionEvent[],
  projections: readonly SessionMessageProjection[],
): Map<SessionSeq, SessionEventSurface> {
  let folded: ReturnType<typeof foldSurface>
  try {
    folded = foldSurface(events, projections)
  } catch (error: unknown) {
    throw new SessionQueryError(
      /* v8 ignore next -- foldSurface throws Error instances */
      `invalid session surface: ${error instanceof Error ? error.message : 'unknown error'}`,
      'SESSION_QUERY_INVALID_SURFACE',
      { cause: error },
    )
  }
  const result = new Map<SessionSeq, SessionEventSurface>()
  for (const seq of folded.nodes) result.set(seq, 'current')
  for (const replacement of folded.replacements) {
    for (const seq of replacement.shadowedSeqs) result.set(seq, 'shadowed')
  }
  return result
}
