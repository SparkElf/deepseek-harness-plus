/**
 * Importing a fork seed into this host's own workspace as a seeded child Session.
 *
 * This is the member half of the local-fork flow: the owner's `session/forkSeed` produced a completed
 * prefix, the platform carried it here, and this host creates a local child the member owns and drives.
 * The child inherits the source share's tier ceiling, recorded on its fork record so the execution limit
 * survives a restart. The source Session is never modified and need not exist on this host; the seed is
 * stored by copy, not by reference to a parent this host does not hold.
 * @module @deepseek-ai/dsh-experimental-liveshare/src/host/fork-import
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { installModelSelection, type AgentOptions, type CreateAgentOptions } from '@deepseek-ai/dsh-agent'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { SessionLogOffset, buildSessionHeader } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionHeader, SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionData } from '@deepseek-ai/dsh-session-data'
import type { Workspace } from '@deepseek-ai/dsh-workspace/types'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type { ImportForkRequest, ImportForkValue } from '../share-api-types.ts'
import type { ForkCreator, ForkRegistry } from './fork-registry.ts'

/** Host services and records one import reads. */
export interface ForkImportDeps {
  /** Host context carrying the agent registry, preset registry, default model, and workspace registry. */
  readonly ctx: Context
  /** Children this host records; an imported child is recorded here so its ceiling survives a restart. */
  readonly forks: ForkRegistry
  /** This host's owner identity, recorded as the imported child's creator (the member owns the copy). */
  readonly creator: ForkCreator
}

/** The optional preset registry an import composes the child's agent world through. */
interface ImportPresetRegistry {
  resolve(id?: string): Promise<{ readonly id: string }>
  mount(ctx: Context, id: string): Promise<unknown>
}

/** The optional default-model fold an import reads the child's route from. */
interface ImportDefaultModel {
  currentSelection(): { readonly provider: string; readonly model: string; readonly reasoningEffort?: ReasoningEffortId }
}

/** The workspace registry an import places the child into. */
interface ImportWorkspaceRegistry {
  list(): readonly Workspace[]
  environments: {
    mainDirectory(environmentId: string): string
  }
}

/** The Session data service an imported seeded child is created through. */
interface ImportSessionDataService {
  create(header: SessionHeader, options?: {
    readonly seed?: readonly SessionEvent[]
    readonly inheritedEventCount?: SessionLogOffset
  }): Promise<SessionData>
}

/** The agent registry an import creates the child through. */
interface ImportAgentRegistry {
  createFromData(data: SessionData, options: {
    readonly agentOptions?: AgentOptions
    readonly setup?: CreateAgentOptions['setup']
  }): Promise<{ readonly agent: { readonly id: SessionId } }>
}

/**
 * Build the member-side fork import operation.
 * @param deps - Host context, fork registry, and the owner identity the child is recorded under.
 * @returns The import operation the `liveshareShares/importFork` Remote delegates to.
 */
export function createForkImport(deps: ForkImportDeps): {
  /**
   * Create one seeded child in this host's own workspace from an owner-produced fork seed.
   * @param request - The seed events, boundary, source/share identity, title, and inherited tier.
   * @returns The new child Session identity.
   */
  importFork(request: ImportForkRequest): Promise<ImportForkValue>
} {
  const { ctx, forks, creator } = deps

  const importFork = async (request: ImportForkRequest): Promise<ImportForkValue> => {
    // The seed arrives over the wire from another host, so its top-level fields are validated here;
    // the event prefix itself is re-validated by the Session boundary when the child is created.
    if (!Array.isArray(request.events)
      || typeof request.boundary !== 'number' || !Number.isSafeInteger(request.boundary) || request.boundary < 0
      || typeof request.sourceSessionId !== 'string' || request.sourceSessionId === ''
      || typeof request.shareId !== 'string' || request.shareId === ''
      || typeof request.sessionTitle !== 'string'
      || (request.sessionMode !== 'view' && request.sessionMode !== 'write')) {
      throw new RemoteError('liveshareShares/invalid-fork-seed', 'the imported fork seed is not a valid prefix', {})
    }
    const registry = ctx.get('workspaceRegistry') as ImportWorkspaceRegistry | undefined
    // The member's default workspace is the first the registry holds; a host with none cannot place a
    // child, so the import refuses rather than creating a Session the member's workspace never lists.
    if (registry === undefined) {
      throw new RemoteError('liveshareShares/fork-import-unavailable', 'this host has no workspace to import a fork into', {})
    }
    const workspace = registry.list()[0]
    if (workspace === undefined) {
      throw new RemoteError('liveshareShares/fork-import-unavailable', 'this host has no workspace to import a fork into', {})
    }
    const agents = ctx.get('agents') as ImportAgentRegistry | undefined
    if (agents === undefined) {
      throw new RemoteError('liveshareShares/fork-import-unavailable', 'this host mounts no agent registry', {})
    }
    const sessionData = ctx.get('sessionData') as ImportSessionDataService | undefined
    if (sessionData === undefined) {
      throw new RemoteError('liveshareShares/fork-import-unavailable', 'this host mounts no Session data service', {})
    }
    const childId = brandString<SessionId>(`session-${randomUUID()}`)
    const composition = await composeDefaultAgent(ctx)
    const defaults = ctx.get('agentDefaultModel') as ImportDefaultModel | undefined
    const selection = defaults?.currentSelection()
    const agentOptions: AgentOptions | undefined = selection === undefined ? undefined : {
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
    }
    // Record before creation so the `agent/created` announcement installs the inherited ceiling before
    // the child can be prompted. A creation that fails leaves an inert record under a unique id no
    // later Session reuses.
    await forks.record({
      childSessionId: childId,
      shareId: request.shareId,
      sourceSessionId: request.sourceSessionId,
      boundary: request.boundary,
      creator,
      createdAt: new Date().toISOString(),
      imported: { sessionMode: request.sessionMode },
    })
    try {
      const data = await sessionData.create(buildSessionHeader(childId, {
        cwd: registry.environments.mainDirectory(workspace.defaultEnvironmentId),
        isSeeded: true,
        // The source lives on another host; recording it as the parent keeps the branch lineage
        // durable without requiring a local parent log the seed is stored by copy instead.
        parentSession: brandString<SessionId>(request.sourceSessionId),
        ...(composition.agentPreset === undefined ? {} : { agentPreset: composition.agentPreset }),
      }), {
        seed: request.events as readonly SessionEvent[],
        inheritedEventCount: SessionLogOffset(request.boundary + 1),
      })
      await agents.createFromData(data, {
        ...(agentOptions === undefined ? {} : { agentOptions }),
        setup: composition.setup,
      })
    } catch (error: unknown) {
      throw new RemoteError(
        'liveshareShares/fork-import-unavailable',
        `failed to import fork into workspace "${workspace.id}": ${error instanceof Error ? error.message : String(error)}`,
        { reason: error instanceof Error ? error.message : String(error) },
      )
    }
    try {
      await workspace.attachSession(childId)
    } catch (error: unknown) {
      throw new RemoteError(
        'liveshareShares/fork-import-unavailable',
        `session "${childId}" was imported but could not attach to workspace "${workspace.id}": ${error instanceof Error ? error.message : String(error)}`,
        { reason: error instanceof Error ? error.message : String(error) },
      )
    }
    return { sessionId: childId }
  }

  return { importFork }
}

/**
 * Compose the child's agent world from this host's default preset, exactly as an ordinary new Session
 * is composed: model-selection installation plus the resolved default preset's mount.
 * @param ctx - Host context carrying the optional preset registry.
 * @returns The resolved preset identity and the creation-only setup callback.
 */
async function composeDefaultAgent(ctx: Context): Promise<{
  readonly agentPreset?: string
  readonly setup: NonNullable<CreateAgentOptions['setup']>
}> {
  const presets = ctx.get('agentPresets') as ImportPresetRegistry | undefined
  if (presets === undefined) {
    return { setup: (agentCtx) => { installModelSelection(agentCtx) } }
  }
  const resolved = await presets.resolve(undefined)
  return {
    agentPreset: resolved.id,
    setup: async (agentCtx) => {
      installModelSelection(agentCtx)
      await presets.mount(agentCtx, resolved.id)
    },
  }
}
