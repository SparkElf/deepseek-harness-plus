/** One MCP connection: one fresh Agent, one protocol server, one stateful transport. @module */
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { createApprovalAnswerer } from './approval.ts'
import { projectResult, projectTool } from './projection.ts'

/** Connection policy resolved from the plugin Config. */
export interface ConnectionPolicy {
  /** Absolute working directory recorded on the connection's Session. */
  readonly cwd: string
  /** Agent (bot) id the connection's Session binds in its header; omitted leaves it unbound. */
  readonly agentId?: string
  /** Idle deadline after the last request; disposal cancels in-flight calls and waits for them to settle. */
  readonly idleTimeoutMs: number
  /** Debounce merging skill-unlock bursts into one list_changed notification. */
  readonly listChangedDebounceMs: number
  /** Optional inherited-tool allow mask intersected with the B' disclosure projection. */
  readonly allowlist?: readonly string[]
}

/** Lifecycle hooks the route owner uses to register and release the connection. */
export interface ConnectionHooks {
  /** The transport completed initialize; the session id is now addressable. */
  onInitialized(sessionId: string): void
  /** The connection disposed itself (DELETE, idle, or shutdown); release its registry seat. */
  onClosed(): void
}

/** The protocol server, its transport, and the disposer that releases the connection's Agent. */
export interface McpConnection {
  readonly transport: StreamableHTTPServerTransport
  readonly server: Server
  /** Restart the idle deadline; every relayed request of this session calls it. */
  touch(): void
  /** Schedule one debounced `notifications/tools/list_changed` to the connected client. */
  scheduleListChanged(): void
  /**
   * Close the protocol connection, cancel and settle in-flight calls, and dispose the
   * connection's Agent. Agent disposal releases the disclosure restrict mask through its
   * scope effect and closes the Session; idempotent.
   */
  dispose(): Promise<void>
}

/** MCP server name clients address; external tool names become `mcp__dsh_agent_tools__<name>`. */
const MCP_SERVER_NAME = 'dsh_agent_tools'

const INSTRUCTIONS = 'DeepSeek Harness workspace tools. tools/list shows the tools currently disclosed to this '
  + 'connection; loading a skill with the skill tool unlocks more tools and the server then sends '
  + 'notifications/tools/list_changed — list again when you receive it. Calls run with the workspace owner\'s '
  + 'permissions and may wait for the owner\'s approval before they proceed.'

function failure(value: string): CallToolResult {
  return { content: [{ type: 'text', text: value }], isError: true }
}

/**
 * Create one connection's Agent and protocol server. The Agent is created first and mounts the
 * profile's default preset, so `agent/created` installs the B' disclosure mask before the first
 * listing; each `tools/list` re-reads `ctx.tools.getAll(agent)` — the same projection the
 * internal model face uses. A call names a tool the scope resolves or fails as an unknown tool
 * before execution; a visible call runs through `ctx.tools.execute` as the Agent's maintenance
 * activity, so execute-layer gating, approval, and session logging stay the single enforcement
 * path. Each call is logged as one turn (turn/start → tool/call → tool/result → turn/end).
 * @param ctx - plugin context with Agents, presets, tools, and the optional attachment store.
 * @param policy - resolved connection policy.
 * @param hooks - registry lifecycle hooks of the route owner.
 * @returns the connection, not yet serving a request.
 * @throws Error when the Agent cannot be created; nothing is served then.
 */
export async function createConnection(ctx: Context, policy: ConnectionPolicy, hooks: ConnectionHooks): Promise<McpConnection> {
  const manifest = createRequire(import.meta.url)('../package.json') as { version: string }
  const lifetime = new AbortController()
  const { id: agentPreset } = await ctx.agentPresets.resolve()
  const handle = await ctx.agents.create({
    sessionId: brandString<SessionId>(`mcp-${randomUUID()}`),
    meta: {
      cwd: policy.cwd,
      agentPreset,
      ...(policy.agentId === undefined ? {} : { agentId: policy.agentId }),
    },
    setup: async (agentCtx) => {
      await ctx.agentPresets.mount(agentCtx, agentPreset)
      if (policy.allowlist !== undefined) agentCtx.tools.restrict({ allow: [...policy.allowlist] })
    },
  })
  const { agent } = handle
  // oxlint-disable-next-line typescript/no-deprecated -- the SDK keeps the low-level Server for dynamic tool lists.
  const server = new Server({ name: MCP_SERVER_NAME, version: manifest.version }, {
    capabilities: { tools: { listChanged: true } },
    instructions: INSTRUCTIONS,
  })
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: sessionId => { hooks.onInitialized(sessionId) },
    onsessionclosed: () => { void dispose() },
  })
  const unregisterAnswerer = ctx.on('user-questions/request', createApprovalAnswerer(candidate => candidate === agent, server))
  const attachments = ctx.get('attachments')

  let turns = 0
  let idleTimer: NodeJS.Timeout | undefined
  let listChangedTimer: NodeJS.Timeout | undefined
  let closing: Promise<void> | undefined
  const dispose = (): Promise<void> => closing ??= (async () => {
    clearTimeout(idleTimer)
    clearTimeout(listChangedTimer)
    unregisterAnswerer()
    lifetime.abort()
    try {
      await server.close()
    } finally {
      // Agent disposal cancels the maintenance activity and waits for it, with its nested
      // calls, to settle before the Agent's scope and Session close.
      await handle.dispose()
    }
    hooks.onClosed()
  })()
  const touch = (): void => {
    if (idleTimer !== undefined) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => { void dispose() }, policy.idleTimeoutMs)
    idleTimer.unref()
  }
  touch()

  server.setRequestHandler(ListToolsRequestSchema, () => {
    touch()
    return { tools: ctx.tools.getAll(agent).map(projectTool) }
  })
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const { name, arguments: args = {} } = request.params
    // The same judgement as tools/list: a masked or absent registration is an unknown tool,
    // refused before execution (schema omission is not enforcement; this refusal is).
    if (ctx.tools.get(name, agent) === undefined) return failure(`unknown tool ${JSON.stringify(name)}`)
    touch()
    const turn = ++turns
    return agent.runMaintenance(async (maintenance) => {
      const signal = AbortSignal.any([lifetime.signal, maintenance, extra.signal])
      agent.session.append('turn/start', { turn })
      // The pipeline settles aborted calls as error results, so the turn reason is decided
      // once after settle/reject: aborted signal wins, then batch rejection, then completion.
      const settled = await (async () => {
        try {
          const batch = await ctx.agents.withInitiator(agent, () => ctx.tools.execute({
            calls: [{
              type: 'tool-call', id: brandString<ToolCallId>(`mcp-${randomUUID()}`), name, arguments: JSON.stringify(args),
            }],
            agent, signal, log: { turn, step: 1 },
          }))
          const outcome = batch.results[0]
          /* v8 ignore next -- the pipeline settles exactly one result per input call */
          if (outcome === undefined) throw new Error(`The root tool registry settled without a ${name} result`)
          return { result: await projectResult(outcome.result, batch.additionalContexts, attachments, signal) }
        } catch (error) {
          return { error }
        }
      })()
      agent.session.append('turn/end', {
        turn,
        reason: signal.aborted
          ? { kind: 'aborted', reason: { kind: 'user' } }
          : settled.error !== undefined
            // The pipeline and projection reject with Error; the cast records that contract.
            ? { kind: 'error', error: { message: (settled.error as Error).message, code: 'UNKNOWN' } }
            : { kind: 'completed' },
      })
      if (settled.error !== undefined) throw settled.error
      return settled.result!
    })
  })

  return {
    transport,
    server,
    touch,
    scheduleListChanged(): void {
      // Disposal releases the disclosure mask, which fires tools/change while this
      // connection is closing; a notification scheduled then would hit a closed server.
      if (closing !== undefined) return
      if (listChangedTimer !== undefined) clearTimeout(listChangedTimer)
        listChangedTimer = setTimeout(() => {
          // A client without a standalone GET stream cannot receive notifications; the SDK
          // send resolves without delivering (static-snapshot degradation, documented).
          void server.notification({ method: 'notifications/tools/list_changed' })
        }, policy.listChangedDebounceMs)
      listChangedTimer.unref()
    },
    dispose,
  }
}
