/**
 * The owner-side `session/forkSeed` Remote: the completed-prefix seed a shared source Session answers
 * a fork read with.
 *
 * This is the read half of the fork seam. `session/fork` creates a child on the owner's own machine;
 * `session/forkSeed` only returns the inherited prefix so a member host can import it into its own
 * workspace. The share-viewer policy decides the call under the same fork admission as `session/fork`
 * (the owner's `allowsFork` switch on the shared source), and the viewer reader re-reads that decision
 * through `decideFork` before dispatch. The seed is a snapshot copy, never a live sync.
 * @module @deepseek-ai/dsh-experimental-liveshare/src/host/fork-seed
 */

import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { buildForkSeed } from '@deepseek-ai/dsh-session/fork'
import { SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionId, SessionSeq as SessionSeqType } from '@deepseek-ai/dsh-session/types'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { ForkSeedRequest, ForkSeedValue } from '../share-api-types.ts'

/**
 * The latest completed-turn prefix boundary, including standalone events before the next turn begins.
 *
 * This is the same cut the owner's own `session/fork` selects when `atSeq` is omitted; the seed read
 * states it here so the share bundle carries the whole fork-seed read without reaching into the Session
 * Controller's private command fold.
 * @param events - source log with contiguous seqs from zero.
 * @returns the inclusive boundary of the latest completed prefix, or undefined when no turn has ended.
 */
function completedPrefixBoundary(events: readonly SessionEvent[]): SessionSeqType | undefined {
  const lastTurnEnd = events.findLast(event => event.type === 'turn/end')
  if (lastTurnEnd === undefined) return undefined
  let boundary = lastTurnEnd.seq
  for (const next of events.slice(boundary + 1)) {
    // `agent/inbox/spliced` is a merge-extensible event this face may not name; reading the type as a
    // string compares it without requiring the union to overlap it.
    const type: string = next.type
    if (type === 'turn/start' || type === 'agent/inbox/spliced'
      || (next.type === 'user/message' && next.surfaceOp === 'append')) break
    boundary = next.seq
  }
  return boundary
}

/**
 * The exact Session cut this read needs, structurally typed so the bundle keeps no hard dependency on
 * the session-query package: a deployment that mounts no query service refuses the read loudly.
 */
interface ForkSeedObservation {
  readonly header: { readonly cwd?: string }
  readonly events: readonly SessionEvent[]
  readonly projections?: { readonly values: { readonly title?: string | null } }
  [Symbol.dispose](): void
}

/** The optional session-query lookup this read resolves a source Session through. */
interface ForkSeedQueryLookup {
  readonly observeSession?: (sessionId: SessionId) => Promise<ForkSeedObservation>
}

/**
 * Owner Remote service answering the completed-prefix fork seed under the `session` wire namespace.
 *
 * Registered beside the Session Controller's own `session` methods; the gateway resolves the named
 * Session resource from the request exactly as it does for `session/fork`, so the share-viewer policy's
 * fork binding decides this call on the shared source.
 */
export class LiveshareForkSeed extends TypertRemoteService {
  /**
   * @param ctx - Host context carrying the session-query service and the source Session's title fold.
   */
  constructor(ctx: Context) {
    super(ctx, 'liveshareForkSeed', { namespace: 'session' })
  }

  /**
   * Read the completed-prefix seed of one source Session.
   * @param request - source Session and an optional exact inclusive cut; absent selects the latest
   *   completed-turn prefix.
   * @returns the inherited prefix events, the boundary they were cut at, the source title, and its cwd.
   */
  @Remote('forkSeed')
  async forkSeed(request: ForkSeedRequest): Promise<ForkSeedValue> {
    // The Remote request is untrusted wire input, so a value outside the declared type is rejected here.
    if (typeof request.sessionId !== 'string' || request.sessionId === '') {
      throw new RemoteError('gateway/bad-request', 'forkSeed requires a source sessionId', {})
    }
    let atSeq: SessionSeqType | undefined
    try {
      atSeq = request.atSeq === undefined ? undefined : SessionSeq(request.atSeq)
    } catch {
      throw new RemoteError('gateway/bad-request', 'atSeq must be a non-negative safe integer', {})
    }
    const query = this.ctx.get('sessionQuery') as ForkSeedQueryLookup | undefined
    if (query?.observeSession === undefined) {
      throw new RemoteError('gateway/internal', 'forkSeed is unavailable: this deployment mounts no session query', {})
    }
    const sessionId = brandString<SessionId>(request.sessionId)
    let observed: ForkSeedObservation
    try {
      observed = await query.observeSession(sessionId)
    } catch (error: unknown) {
      if ((error as { readonly code?: unknown } | null)?.code === 'SESSION_QUERY_SESSION_NOT_FOUND') {
        throw new RemoteError('session/not-found', `session "${request.sessionId}" not found`, { sessionId })
      }
      throw new RemoteError(
        'gateway/internal',
        `fork seed source unavailable for session "${request.sessionId}": ${error instanceof Error ? error.message : String(error)}`,
        {},
      )
    }
    using source = observed
    const boundary = atSeq ?? completedPrefixBoundary(source.events)
    if (boundary === undefined || source.events[boundary]?.seq !== boundary) {
      throw new RemoteError(
        'session/fork-unavailable',
        request.atSeq === undefined
          ? `session "${request.sessionId}" has no completed turn to fork from`
          : `event ${String(request.atSeq)} does not exist in session "${request.sessionId}"`,
        { sessionId },
      )
    }
    const seed = buildForkSeed(source.events, boundary)
    const title = source.projections?.values.title
    return {
      // The log guarantees JSON-serializable event data; the core envelope types `data` as unknown, so
      // the wire projection narrows it here at the Remote boundary.
      events: seed as readonly JsonValue[],
      boundary,
      sessionTitle: typeof title === 'string' ? title : '',
      ...(source.header.cwd === undefined ? {} : { cwd: source.header.cwd }),
    }
  }
}
