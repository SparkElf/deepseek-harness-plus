/** Serialized Team transactions over the exact live Lead Session log. */

import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionEventMap, SessionId } from '@deepseek-ai/dsh-session'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import { TeamError } from './error.ts'
import type { TeamProjectionState, TeamState } from './projection.ts'

type MutableTeamEventType = 'team/member' | 'team/task' | 'team/message/queued' | 'team/message/delivered'
type AppendTeamEvent = <T extends MutableTeamEventType>(type: T, data: SessionEventMap[T]) => void

/** Owns per-Lead transaction order and committed Team event publication. */
export class TeamJournal {
  private readonly tails = new Map<SessionId, Promise<void>>()

  /**
   * @param ctx - Team service context with the injected Session service.
   * @param projection - Team state registration owned by the Team service.
   * @param onCommit - synchronous notification after the Team event flush succeeds.
   */
  constructor(
    private readonly ctx: Context,
    private readonly projection: ProjectionHandle<TeamProjectionState>,
    private readonly onCommit: (root: Agent) => void,
  ) {}

  /**
   * Read authoritative Team state for one exact live Lead.
   * @param root - exact live Team Lead.
   * @returns current projected state selected by the Lead Team id.
   * @throws {TeamError} `TEAM_STATE_CORRUPT` when the durable Team projection has failed.
   */
  state(root: Agent): TeamState {
    const projection = this.projection.stateOf(root.session)
    if (projection.failure !== undefined) throw new TeamError(projection.failure, 'TEAM_STATE_CORRUPT')
    return projection
  }

  /**
   * Serialize one Lead's asynchronous mutation operation.
   * @param rootId - Lead Session identity selecting the transaction queue.
   * @param operation - complete read-check-append operation.
   * @returns the operation result.
   */
  async transact<T>(rootId: SessionId, operation: () => Promise<T>): Promise<T> {
    const prior = this.tails.get(rootId) ?? Promise.resolve()
    const run = prior.then(operation, operation)
    const tail = run.then(() => undefined, () => undefined)
    this.tails.set(rootId, tail)
    try {
      return await run
    } finally {
      if (this.tails.get(rootId) === tail) this.tails.delete(rootId)
    }
  }

  /**
   * Append and checkpoint one root-owned Team event before publication.
   * @param root - exact live Lead whose Session owns the event.
   * @param type - Team event discriminant.
   * @param data - payload correlated with the event type.
   * @throws {TeamError} `TEAM_PERSISTENCE_UNCONFIRMED` when the event is visible but durability is unknown.
   */
  async appendAndFlush<T extends MutableTeamEventType>(
    root: Agent,
    type: T,
    data: SessionEventMap[T],
  ): Promise<void> {
    // Team events never enter the conversation surface, so the generic
    // conditional surface argument resolves to none for every Team type.
    const append = root.session.append.bind(root.session) as unknown as AppendTeamEvent
    append(type, data)
    try {
      const participated = await this.ctx.sessions.flush(root.session)
      if (!participated) throw new Error('No session durability listener participated')
    } catch (error: unknown) {
      throw new TeamError(
        `Agent Teams ${type} event is visible, but persistence was not confirmed; read the Team state before retrying`,
        'TEAM_PERSISTENCE_UNCONFIRMED',
        { cause: error },
      )
    }
    this.onCommit(root)
  }
}
