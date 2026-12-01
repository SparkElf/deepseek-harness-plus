/** Team membership, teammate provisioning over managed activations, and roster-owned teardown. */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent, ModelSelection } from '@deepseek-ai/dsh-agent'
import { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { MessageId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { foldSubagentDescriptor, SubagentError } from '@deepseek-ai/dsh-subagent'
import type { SubagentActivation } from '@deepseek-ai/dsh-subagent'
import { errorMessage, TeamError } from './error.ts'
import type { TeamJournal } from './journal.ts'
import type { TeamRuntimeLifecycle } from './lifecycle.ts'
import { readPersistedSession } from './persisted.ts'
import type { TeamState } from './projection.ts'
import { messageAccepted } from './session-message.ts'
import { TeamId } from './types.ts'
import type {
  SpawnTeammateRequest,
  SpawnTeammateResult,
  TeamMemberSnapshot,
  TeamMemberView,
  UpdateTeammateRequest,
} from './types.ts'
import { requiredText } from './validation.ts'

const MEMBER_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u

/** Resolve the Lead's current durable LLM route. */
function leadSelection(root: Agent): ModelSelection | undefined {
  const current = root.model.current()
  return current === undefined ? undefined : { ...current }
}

/** Convert one durable member route into a live model selection. */
function memberSelection(member: TeamMemberSnapshot): ModelSelection | undefined {
  if (member.modelProvider === undefined || member.model === undefined) return undefined
  return {
    provider: member.modelProvider,
    model: member.model,
    ...member.reasoningEffort === undefined
      ? {}
      : { reasoningEffort: ReasoningEffortId(member.reasoningEffort) },
  }
}

/** Normalize one optional model-facing route value. */
function selectionText(value: string | undefined, field: string): string | undefined {
  if (value === undefined) return undefined
  const text = value.trim()
  if (text.length === 0) {
    throw new TeamError(`teammate LLM ${field} must be non-empty`, 'TEAM_INVALID_MODEL_SELECTION')
  }
  return text
}

/**
 * Resolve the teammate route at spawn. An explicit value wins; a missing
 * provider or model inherits the Lead's current route, and a route change
 * without an explicit effort restores the selected model's default.
 */
function spawnSelection(
  lead: ModelSelection | undefined,
  request: SpawnTeammateRequest,
): ModelSelection {
  const requestedProvider = selectionText(request.modelProvider, 'provider')
  const requestedModel = selectionText(request.model, 'model')
  const requestedEffort = selectionText(request.reasoningEffort, 'reasoning effort')
  if (requestedProvider === undefined && requestedModel === undefined && requestedEffort === undefined) {
    if (lead === undefined) {
      throw new TeamError(
        'teammate LLM selection requires a Lead provider and model to inherit',
        'TEAM_INVALID_MODEL_SELECTION',
      )
    }
    return lead
  }
  const provider = requestedProvider ?? lead?.provider
  const model = requestedModel ?? lead?.model
  if (provider === undefined || model === undefined) {
    throw new TeamError(
      'teammate LLM selection requires an effective provider and model, and the Lead has none to inherit',
      'TEAM_INVALID_MODEL_SELECTION',
    )
  }
  const routeChanged = (requestedProvider !== undefined && requestedProvider !== lead?.provider)
    || (requestedModel !== undefined && requestedModel !== lead?.model)
  const reasoningEffort = requestedEffort !== undefined
    ? requestedEffort
    : routeChanged ? undefined : lead?.reasoningEffort
  return {
    provider,
    model,
    ...reasoningEffort === undefined ? {} : { reasoningEffort: ReasoningEffortId(reasoningEffort) },
  }
}

/**
 * Resolve one teammate update over its durable route, falling back to the
 * Lead's current route for a member created before member model selection.
 */
function updatedSelection(
  current: ModelSelection | undefined,
  lead: ModelSelection | undefined,
  request: UpdateTeammateRequest,
): ModelSelection {
  const requestedProvider = selectionText(request.modelProvider, 'provider')
  const requestedModel = selectionText(request.model, 'model')
  const requestedEffort = selectionText(request.reasoningEffort, 'reasoning effort')
  if (requestedProvider === undefined && requestedModel === undefined && requestedEffort === undefined) {
    throw new TeamError(
      'update requires a provider, a model, or a reasoning effort',
      'TEAM_INVALID_MODEL_SELECTION',
    )
  }
  const baseline = current ?? lead
  const provider = requestedProvider ?? baseline?.provider
  const model = requestedModel ?? baseline?.model
  if (provider === undefined || model === undefined) {
    throw new TeamError(
      'teammate LLM selection requires an effective provider and model',
      'TEAM_INVALID_MODEL_SELECTION',
    )
  }
  const routeChanged = (requestedProvider !== undefined && requestedProvider !== baseline?.provider)
    || (requestedModel !== undefined && requestedModel !== baseline?.model)
  const reasoningEffort = requestedEffort !== undefined
    ? requestedEffort
    : routeChanged ? undefined : baseline?.reasoningEffort
  return {
    provider,
    model,
    ...reasoningEffort === undefined ? {} : { reasoningEffort: ReasoningEffortId(reasoningEffort) },
  }
}

/** Caller identity inside one implicit Team. */
export interface TeamMembership {
  readonly root: Agent
  readonly id: TeamId
  readonly role: 'lead' | 'teammate'
  readonly name: string
}

/**
 * Resolve one active Team member by model-facing name, including the Lead pseudo-row.
 * @param root - exact live Team Lead.
 * @param state - current Team state.
 * @param rawName - candidate member name.
 * @returns resolved durable id and normalized name.
 */
export function resolveActiveMember(
  root: Agent,
  state: TeamState,
  rawName: string,
): { id: SessionId; name: string } {
  const name = rawName.trim()
  if (name === 'lead') return { id: root.id, name }
  const member = state.members.find(candidate => candidate.name === name)
  if (member === undefined) {
    throw new TeamError(`active teammate "${name}" not found`, 'TEAM_MEMBER_NOT_FOUND')
  }
  if (member.archived === true) {
    throw new TeamError(`teammate "${name}" is archived`, 'TEAM_MEMBER_ARCHIVED')
  }
  if (member.phase !== 'active') {
    throw new TeamError(`active teammate "${name}" not found`, 'TEAM_MEMBER_NOT_FOUND')
  }
  return { id: member.id, name }
}

/** Owns Team identities and the lifecycle of rostered teammate activations. */
export class TeamRoster {
  private readonly inFlightCreations = new Set<Promise<unknown>>()
  /** Spawn-owned activation handles, retained until their residency settles. */
  private readonly activations = new Map<SessionId, SubagentActivation>()

  /**
   * @param ctx - Team service context with Agent, Session, persistence, and subagent services.
   * @param journal - authoritative Lead-log transaction owner.
   * @param lifecycle - shared Team runtime admission cutoff.
   * @param maxMembers - maximum immutable roster entries per Team.
   */
  constructor(
    private readonly ctx: Context,
    private readonly journal: TeamJournal,
    private readonly lifecycle: TeamRuntimeLifecycle,
    private readonly maxMembers: number,
  ) {}

  /**
   * Resolve one exact live Agent's Team role.
   * @param agent - exact live Agent used as the authority credential.
   * @returns its root, Team identity, role, and model-facing name.
   */
  membership(agent: Agent): TeamMembership {
    const membership = this.tryMembership(agent)
    if (membership === undefined) {
      throw new TeamError(`agent "${agent.id}" is not a member of an active Agent Team`, 'TEAM_NOT_MEMBER')
    }
    return membership
  }

  /**
   * Resolve a caller without throwing for scoped installation and lifecycle observers.
   * @param agent - candidate exact live Agent.
   * @returns Team membership, or undefined for non-Team subagents and stale identities.
   */
  tryMembership(agent: Agent): TeamMembership | undefined {
    if (this.ctx.agents.get(agent.id) !== agent) return undefined
    try {
      const parentId = agent.session.header.parentSession
      if (parentId !== undefined) {
        const root = this.ctx.agents.get(parentId)
        if (root !== undefined) {
          const member = this.journal.state(root).members.find(candidate => candidate.id === agent.id)
          if (member?.phase === 'active' || member?.phase === 'provisioning') {
            return { root, id: TeamId(root.id), role: 'teammate', name: member.name }
          }
          // A direct child outside the durable roster is not a teammate. Ordinary
          // host forks are independent roots; subagent descriptors distinguish
          // provider-owned workers that must not receive a nested Team identity.
          if (this.subagentDescriptor(agent)) return undefined
          return { root: agent, id: TeamId(agent.id), role: 'lead', name: 'lead' }
        }
      }
      // A continuation can briefly outlive its parent during child-first teardown.
      // Do not reinterpret that durable child as a new implicit root Team. A host-
      // resumed ordinary fork has no descriptor in its own suffix and remains a
      // valid new root whose inherited Team records stay outside its projected Team state.
      if (this.subagentDescriptor(agent)) return undefined
      return { root: agent, id: TeamId(agent.id), role: 'lead', name: 'lead' }
    } catch {
      // This method is used by lifecycle observers and teardown discovery. A
      // malformed durable stream is surfaced by authoritative Team operations;
      // the non-throwing probe must not veto unrelated Agent lifecycle edges.
      return undefined
    }
  }

  /**
   * List the runtime-enriched roster visible to one Team member.
   * @param membership - exact caller membership resolved by this roster.
   * @param includeArchived - whether archived members are retained in the result.
   * @returns Lead and teammate rows in creation order.
   */
  list(membership: TeamMembership, includeArchived = false): TeamMemberView[] {
    const { root } = membership
    const state = this.journal.state(root)
    const route = leadSelection(root)
    const result: TeamMemberView[] = [{
      id: root.id,
      name: 'lead',
      role: 'lead',
      status: root.status,
      ...route === undefined ? {} : {
        model: route.model,
        modelProvider: route.provider,
        ...route.reasoningEffort === undefined ? {} : { reasoningEffort: String(route.reasoningEffort) },
      },
      diagnostics: [],
    }]
    for (const member of state.members) {
      if (member.archived === true && !includeArchived) continue
      result.push(this.memberView(member))
    }
    return result
  }

  /**
   * Create one named, continuable direct child of the Team Lead.
   * @param caller - exact live Lead Agent.
   * @param request - immutable name, description, prompt, context mode, provider, and cancellation.
   * @returns the active roster row.
   */
  async spawn(caller: Agent, request: SpawnTeammateRequest): Promise<SpawnTeammateResult> {
    if (this.lifecycle.disposed) throw new TeamError('Agent Teams service is disposing', 'TEAM_DISPOSED')
    const operation = this.spawnAdmitted(caller, request)
    this.inFlightCreations.add(operation)
    try {
      return await operation
    } finally {
      this.inFlightCreations.delete(operation)
    }
  }

  /**
   * Return admitted creation operations captured for ordered disposal.
   * @returns detached snapshot ordered only by Set insertion.
   */
  pendingCreations(): readonly Promise<unknown>[] {
    return [...this.inFlightCreations]
  }

  /**
   * Reconcile provisioning state when one Team member Session starts.
   * @param agent - newly started exact live Agent.
   * @param signal - shared runtime cancellation.
   */
  async recoverFor(agent: Agent, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted()
    const membership = this.tryMembership(agent)
    if (membership?.role === 'lead') await this.reconcileProvisioning(membership.root, signal)
  }

  /**
   * Interrupt one live teammate turn without clearing its pending inbox.
   * @param caller - exact live Lead Agent.
   * @param targetName - durable teammate name.
   * @returns the target status sampled before cancellation.
   */
  interrupt(caller: Agent, targetName: string): { previousStatus: 'running' | 'idle' | 'inactive' } {
    const membership = this.membership(caller)
    if (membership.role !== 'lead') throw new TeamError('only the Team Lead can interrupt teammates', 'TEAM_LEAD_REQUIRED')
    const state = this.journal.state(membership.root)
    const target = resolveActiveMember(membership.root, state, targetName)
    if (target.id === membership.root.id) throw new TeamError('the Team Lead cannot interrupt itself', 'TEAM_INVALID_TARGET')
    const live = this.ctx.agents.get(target.id)
    if (live === undefined) return { previousStatus: 'inactive' }
    const previousStatus = live.status
    this.ctx.subagents.interrupt(target.id, { kind: 'ancestor', agent: caller })
    return { previousStatus }
  }

  /**
   * Change one teammate's durable LLM route. The member's own Session records
   * the choice, so a live Agent applies it to its next prompt assembly and a
   * cold member restores it on resume.
   * @param caller - exact live Lead Agent.
   * @param request - target name and replacement provider, model, or effort.
   * @returns the committed member row.
   */
  async update(caller: Agent, request: UpdateTeammateRequest): Promise<TeamMemberView> {
    if (this.lifecycle.disposed) throw new TeamError('Agent Teams service is disposing', 'TEAM_DISPOSED')
    const membership = this.membership(caller)
    if (membership.role !== 'lead') {
      throw new TeamError('only the Team Lead can update teammates', 'TEAM_LEAD_REQUIRED')
    }
    const root = membership.root
    const member = await this.journal.transact(root.id, async () => {
      const state = this.journal.state(root)
      const current = this.requireTeammate(state, request.target, 'updated')
      if (current.phase !== 'active') {
        throw new TeamError(`teammate "${current.name}" has no active Session to update`, 'TEAM_MEMBER_NOT_ACTIVE')
      }
      const route = updatedSelection(memberSelection(current), leadSelection(root), request)
      const { reasoningEffort: _previousEffort, ...rest } = current
      const next: TeamMemberSnapshot = {
        ...rest,
        modelProvider: route.provider,
        model: route.model,
        ...route.reasoningEffort === undefined ? {} : { reasoningEffort: String(route.reasoningEffort) },
      }
      await this.journal.appendAndFlush(root, 'team/member', {
        version: 2,
        teamId: TeamId(root.id),
        member: next,
      })
      return next
    })
    const route = memberSelection(member)
    /* v8 ignore next -- updatedSelection always commits a complete provider and model. */
    if (route !== undefined) {
      try {
        await this.ctx.subagents.selectModel(member.id, route, { kind: 'ancestor', agent: root }, this.lifecycle.signal)
      } catch (error: unknown) {
        // A legacy roster row may name a member whose child Session was never
        // created; its durable roster route stands alone until a Session exists.
        if (!(error instanceof SubagentError) || error.code !== 'NOT_RESUMABLE') throw error
      }
    }
    return this.memberView(member)
  }

  /**
   * Archive one teammate. The durable row keeps its Session, name, and member
   * slot while leaving active roster reads; a live activation is released
   * after the archive commits.
   * @param caller - exact live Lead Agent.
   * @param targetName - durable teammate name.
   * @returns the archived member row.
   */
  async archive(caller: Agent, targetName: string): Promise<TeamMemberView> {
    if (this.lifecycle.disposed) throw new TeamError('Agent Teams service is disposing', 'TEAM_DISPOSED')
    const membership = this.membership(caller)
    if (membership.role !== 'lead') {
      throw new TeamError('only the Team Lead can archive teammates', 'TEAM_LEAD_REQUIRED')
    }
    const root = membership.root
    const member = await this.journal.transact(root.id, async () => {
      const state = this.journal.state(root)
      const current = this.requireTeammate(state, targetName, 'archived')
      if (current.phase === 'provisioning') {
        throw new TeamError(`teammate "${current.name}" is still provisioning`, 'TEAM_MEMBER_PROVISIONING')
      }
      const next: TeamMemberSnapshot = { ...current, archived: true }
      await this.journal.appendAndFlush(root, 'team/member', {
        version: 2,
        teamId: TeamId(root.id),
        member: next,
      })
      return next
    })
    await this.stopTeammates(root, [member.id])
    return this.memberView(member)
  }

  /**
   * Group exact live roster children by their current Lead for runtime teardown.
   * @returns each live Lead and the roster child ids currently in the Agent registry.
   */
  liveChildrenByRoot(): Map<Agent, SessionId[]> {
    const teams = new Map<Agent, SessionId[]>()
    for (const agent of this.ctx.agents.list()) {
      const rootId = agent.session.header.parentSession
      if (rootId === undefined) continue
      const root = this.ctx.agents.get(rootId)
      if (root === undefined
        || !this.journal.state(root).members.some(member => member.id === agent.id)) continue
      const children = teams.get(root) ?? []
      children.push(agent.id)
      teams.set(root, children)
    }
    return teams
  }

  /**
   * Release exact teammate activations. A spawn-owned handle is disposed
   * directly; a manager-owned resume is interrupted and its idle settlement
   * releases it, because the continuation runtime exposes no per-child
   * disposal for activations it restored itself.
   * @param root - exact live Team Lead authorizing release.
   * @param childIds - selected roster child ids.
   */
  async stopTeammates(root: Agent, childIds: readonly SessionId[]): Promise<void> {
    await this.lifecycle.withTimeout(this.releaseTeammates(root, childIds))
  }

  /** Perform one creation admitted before the Team runtime disposal cutoff. */
  private async spawnAdmitted(
    caller: Agent,
    request: SpawnTeammateRequest,
  ): Promise<SpawnTeammateResult> {
    const membership = this.membership(caller)
    if (membership.role !== 'lead') {
      throw new TeamError('only the Team Lead can create teammates', 'TEAM_LEAD_REQUIRED')
    }
    const signal = AbortSignal.any([request.signal, this.lifecycle.signal])
    signal.throwIfAborted()
    const root = membership.root
    const name = this.memberName(request.name)
    const description = requiredText(request.description, 'description', 200)
    const route = spawnSelection(leadSelection(root), request)
    const childId = brandString<SessionId>(randomUUID())
    const member: TeamMemberSnapshot = {
      id: childId,
      name,
      description,
      provider: requiredText(request.provider, 'provider', 200),
      context: request.context,
      phase: 'provisioning',
      modelProvider: route.provider,
      model: route.model,
      ...route.reasoningEffort === undefined ? {} : { reasoningEffort: String(route.reasoningEffort) },
    }

    await this.journal.transact(root.id, async () => {
      const state = this.journal.state(root)
      if (state.members.some(member => member.name === name)) {
        throw new TeamError(`teammate name "${name}" was already used in this Team`, 'TEAM_MEMBER_NAME_TAKEN')
      }
      if (state.members.length >= this.maxMembers) {
        throw new TeamError(`Team member limit ${this.maxMembers} reached`, 'TEAM_MEMBER_LIMIT')
      }
      await this.journal.appendAndFlush(root, 'team/member', { version: 2, teamId: TeamId(root.id), member })
    })

    try {
      const started = await this.ctx.subagents.startActivation({
        childId,
        provider: request.provider,
        label: description,
        name,
        prompt: request.prompt,
        parent: root,
        agentOptions: {
          provider: route.provider,
          model: route.model,
          ...route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort },
        },
        // Teammates report through the durable mailbox; the Lead receives no
        // automatic settlement notice and the task carries no result guidance.
        delivery: 'caller',
        signal,
      })
      this.activations.set(childId, started)
      void started.result.then(() => {
        this.activations.delete(childId)
      }, (error: unknown) => {
        this.activations.delete(childId)
        this.ctx.logger.warn(`teammate "${name}" activation failed: ${errorMessage(error)}`)
      })
      await this.checkpointInitialPrompt(childId, started.messageId, signal)
    } catch (error: unknown) {
      const failed: TeamMemberSnapshot = {
        ...member,
        phase: 'failed',
        error: errorMessage(error),
      }
      try {
        const phase = await this.settleProvisioning(root, failed)
        await this.stopTeammates(root, [childId])
        if (phase === 'active') {
          throw new TeamError(
            `teammate "${name}" became active while its creator reported failure`,
            'TEAM_PROVISIONING_CONFLICT',
            { cause: error },
          )
        }
      } catch (recordError: unknown) {
        throw new AggregateError([error, recordError], 'teammate creation and durable failure recording both failed')
      }
      throw error
    }
    const active = {
      ...member,
      phase: 'active' as const,
    } satisfies TeamMemberSnapshot
    // Once the continuation accepted its first prompt, it is a real child. If
    // this checkpoint fails, keep the in-memory active edge instead of inventing
    // an impossible active -> failed transition; restart reconciliation covers
    // the provisioning-only durable prefix.
    const settledPhase = await this.settleProvisioning(root, active)
    if (settledPhase === 'failed') {
      const conflict = new TeamError(
        `teammate "${name}" was reconciled as failed while creation was in progress`,
        'TEAM_PROVISIONING_CONFLICT',
      )
      try {
        await this.stopTeammates(root, [childId])
      } catch (cleanupError: unknown) {
        /* v8 ignore next -- requires the independently tested HMR settlement conflict and cleanup failure together. */
        throw new AggregateError([conflict, cleanupError], 'provisioning conflict cleanup failed')
      }
      throw conflict
    }
    return { member: this.memberView(active) }
  }

  /** Flush the accepted initial inbox item before the Lead can commit `active`. */
  private async checkpointInitialPrompt(
    childId: SessionId,
    messageId: MessageId,
    signal: AbortSignal,
  ): Promise<void> {
    while (true) {
      signal.throwIfAborted()
      const session = this.ctx.sessions.get(childId)
      if (session === undefined) {
        const stored = await readPersistedSession(this.ctx.sessionPersistence, childId, signal)
        const suffix = stored.events.slice(stored.inheritedEventCount)
        if (messageAccepted(suffix, message => message.id === messageId)) return
        throw new TeamError(
          `teammate "${childId}" initial prompt was not durably accepted`,
          'TEAM_PROVISIONING_CONFLICT',
        )
      }

      const progress = Promise.withResolvers<void>()
      // Abort can win while the durability flush is still pending; mark the
      // later-awaited rejection handled without changing its eventual result.
      void progress.promise.catch(() => undefined)
      const stopEvent = this.ctx.on('session/event', (candidate) => {
        if (candidate === session) progress.resolve()
      })
      const stopDisposed = this.ctx.on('session/disposed', (candidate) => {
        if (candidate === session) progress.resolve()
      })
      const onAbort = (): void => {
        const reason: unknown = signal.reason
        progress.reject(reason instanceof Error
          ? reason
          : new TeamError(`teammate creation aborted: ${errorMessage(reason)}`, 'TEAM_DISPOSED'))
      }
      signal.addEventListener('abort', onAbort, { once: true })
      try {
        signal.throwIfAborted()
        await this.ctx.sessions.flush(session)
        const suffix = session.snapshotEvents(session.inheritedEventCount)
        if (messageAccepted(suffix, message => message.id === messageId)) return
        if (this.ctx.sessions.get(childId) !== session) continue
        await progress.promise
      } finally {
        signal.removeEventListener('abort', onAbort)
        stopDisposed()
        stopEvent()
      }
    }
  }

  /** Settle provisioning-only members from their independently durable child Sessions. */
  private async reconcileProvisioning(root: Agent, signal: AbortSignal): Promise<void> {
    const provisioning = this.journal.state(root).members.filter(member => member.phase === 'provisioning')
    for (const member of provisioning) {
      signal.throwIfAborted()
      // A live child means creation is still completing in this process. Its
      // creator owns the terminal member edge.
      if (this.ctx.agents.get(member.id) !== undefined) continue
      let phase: 'active' | 'failed' = 'failed'
      let failure = 'provisioning did not leave a resumable child Session'
      try {
        const loaded = await readPersistedSession(this.ctx.sessionPersistence, member.id, signal)
        const suffix = loaded.events.slice(loaded.inheritedEventCount)
        const descriptor = foldSubagentDescriptor(suffix)
        const acceptedInitialPrompt = messageAccepted(suffix, message => message.source.kind === 'agent-message')
        if (loaded.header.parentSession === root.id
          && descriptor?.mode === 'continuable'
          && descriptor.provider === member.provider
          && acceptedInitialPrompt) {
          phase = 'active'
        } else {
          failure = 'persisted child Session does not match the provisioned continuation'
        }
      } catch (error: unknown) {
        failure = `child Session recovery failed: ${errorMessage(error)}`
      }
      signal.throwIfAborted()
      await this.journal.transact(root.id, async () => {
        signal.throwIfAborted()
        const current = this.journal.state(root).members.find(candidate => candidate.id === member.id)
        if (current?.phase !== 'provisioning') return
        const settled: TeamMemberSnapshot = {
          ...current,
          phase,
          ...phase === 'failed' ? { error: failure } : {},
        }
        await this.journal.appendAndFlush(root, 'team/member', {
          version: 2,
          teamId: TeamId(root.id),
          member: settled,
        })
      })
    }
  }

  /** Dispose spawn-owned handles and interrupt manager-owned resumes for the selected ids. */
  private async releaseTeammates(root: Agent, childIds: readonly SessionId[]): Promise<void> {
    const failures: unknown[] = []
    for (const id of childIds) {
      const activation = this.activations.get(id)
      if (activation !== undefined) {
        this.activations.delete(id)
        try {
          await activation.dispose()
        } catch (error: unknown) {
          failures.push(error)
        }
        continue
      }
      if (this.ctx.agents.get(id) !== undefined) {
        this.ctx.subagents.interrupt(id, { kind: 'ancestor', agent: root })
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, 'teammate activation release failed')
  }

  /** Build one runtime member row from its durable snapshot. */
  private memberView(member: TeamMemberSnapshot): TeamMemberView {
    const live = this.ctx.agents.get(member.id)
    const model = member.model ?? live?.options.model
    return {
      id: member.id,
      name: member.name,
      role: 'teammate',
      status: member.phase === 'failed'
        ? 'failed'
        : member.phase === 'provisioning'
          ? 'provisioning'
          : live?.status ?? 'inactive',
      description: member.description,
      provider: member.provider,
      context: member.context,
      ...model === undefined ? {} : { model },
      ...member.modelProvider === undefined ? {} : { modelProvider: member.modelProvider },
      ...member.reasoningEffort === undefined ? {} : { reasoningEffort: member.reasoningEffort },
      ...member.archived === true ? { archived: true } : {},
      diagnostics: member.error === undefined ? [] : [member.error],
    }
  }

  /** Resolve one non-archived teammate snapshot for a Lead-only mutation. */
  private requireTeammate(state: TeamState, rawName: string, operation: string): TeamMemberSnapshot {
    const name = rawName.trim()
    if (name === 'lead') {
      throw new TeamError('the Team Lead cannot be changed as a teammate', 'TEAM_INVALID_TARGET')
    }
    const member = state.members.find(candidate => candidate.name === name)
    if (member === undefined) {
      throw new TeamError(`teammate "${name}" not found`, 'TEAM_MEMBER_NOT_FOUND')
    }
    if (member.archived === true) {
      throw new TeamError(`teammate "${name}" is archived and cannot be ${operation}`, 'TEAM_MEMBER_ARCHIVED')
    }
    return member
  }

  /** Validate a never-reused model-facing teammate name against the subagent name rules. */
  private memberName(value: string): string {
    if (!MEMBER_NAME.test(value) || value.length > 32 || value === 'lead') {
      throw new TeamError(
        'teammate name must be 1-32 lower-case letters, digits, or hyphens starting with a letter, and not "lead"',
        'TEAM_INVALID_MEMBER_NAME',
      )
    }
    return value
  }

  /** Append one terminal provisioning edge unless recovery already settled it. */
  private async settleProvisioning(
    root: Agent,
    terminal: TeamMemberSnapshot,
  ): Promise<'active' | 'failed'> {
    return this.journal.transact(root.id, async () => {
      const current = this.journal.state(root).members.find(member => member.id === terminal.id)
      /* v8 ignore next 3 -- the append-only provisioning event is committed by this operation before settlement. */
      if (current === undefined) {
        throw new TeamError(`provisioned teammate "${terminal.id}" disappeared`, 'TEAM_PROVISIONING_CONFLICT')
      }
      if (current.phase !== 'provisioning') return current.phase
      await this.journal.appendAndFlush(root, 'team/member', {
        version: 2,
        teamId: TeamId(root.id),
        member: terminal,
      })
      return terminal.phase === 'active' ? 'active' : 'failed'
    })
  }

  /** Whether a Session's own suffix identifies a provider-owned subagent child. */
  private subagentDescriptor(agent: Agent): boolean {
    return foldSubagentDescriptor(agent.session.snapshotEvents(agent.session.inheritedEventCount)) !== undefined
  }
}
