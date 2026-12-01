/** Shared event metadata and semantic-document projection. */

import { foldSurface } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionId, SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEventRecord, SessionEventSearchDocument, SessionEventSurface } from './types.ts'
import { SessionQueryError } from './config.ts'
import { extractSessionEventText } from './extraction.ts'

/**
 * Project a raw log into lightweight surface-aware event records.
 * @param sessionId - session that owns the log.
 * @param events - complete contiguous raw event log.
 * @returns one record per event in ascending seq order.
 */
export function buildSessionEventRecords(
  sessionId: SessionId,
  events: readonly SessionEvent[],
): SessionEventRecord[] {
  const surfaceBySeq = classifySurface(events)
  return events.map(event => ({
    sessionId,
    seq: event.seq,
    type: event.type,
    time: event.time,
    surface: surfaceBySeq.get(event.seq) ?? 'log-only',
  }))
}

/**
 * Build first-party semantic documents for one complete raw event log.
 * @param sessionId - session that owns the log.
 * @param events - complete contiguous raw event log.
 * @returns searchable documents in ascending seq order; structural events are omitted.
 */
export function buildSessionEventSearchDocuments(
  sessionId: SessionId,
  events: readonly SessionEvent[],
): SessionEventSearchDocument[] {
  const surfaceBySeq = classifySurface(events)
  const documents: SessionEventSearchDocument[] = []
  for (const event of events) {
    const text = extractSessionEventText(event)
    if (text.length === 0) continue
    documents.push({
      sessionId,
      seq: event.seq,
      type: event.type,
      time: event.time,
      surface: surfaceBySeq.get(event.seq) ?? 'log-only',
      text,
    })
  }
  return documents
}

/** Default event batch between event-loop yields during async document extraction. */
export const SESSION_DOCUMENT_EXTRACT_BATCH = 512

/**
 * Async variant of {@link buildSessionEventSearchDocuments} that yields to the event
 * loop every `batchSize` events, so extracting a multi-hundred-MB log does not block
 * the host thread. Surface classification still folds the whole log once up front.
 * @param sessionId - session that owns the log.
 * @param events - complete contiguous raw event log.
 * @param options - batch size between yields and optional cancellation.
 * @returns searchable documents in ascending seq order; structural events are omitted.
 */
export async function buildSessionEventSearchDocumentsAsync(
  sessionId: SessionId,
  events: readonly SessionEvent[],
  options: { batchSize?: number; signal?: AbortSignal | undefined } = {},
): Promise<SessionEventSearchDocument[]> {
  const surfaceBySeq = classifySurface(events)
  const batchSize = options.batchSize ?? SESSION_DOCUMENT_EXTRACT_BATCH
  const documents: SessionEventSearchDocument[] = []
  for (let index = 0; index < events.length; index++) {
    const event = events[index]
    if (event === undefined) continue
    const text = extractSessionEventText(event)
    if (text.length !== 0) {
      documents.push({
        sessionId,
        seq: event.seq,
        type: event.type,
        time: event.time,
        surface: surfaceBySeq.get(event.seq) ?? 'log-only',
        text,
      })
    }
    if ((index + 1) % batchSize === 0 && index + 1 < events.length) {
      options.signal?.throwIfAborted()
      await new Promise<void>(resolve => setImmediate(resolve))
    }
  }
  return documents
}

function classifySurface(events: readonly SessionEvent[]): Map<SessionSeq, SessionEventSurface> {
  let folded: ReturnType<typeof foldSurface>
  try {
    folded = foldSurface(events)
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
