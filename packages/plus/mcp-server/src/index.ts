/**
 * Agent-scoped MCP server over Streamable HTTP: one connection owns one fresh Agent whose B'
 * disclosure projection is the tool list. The route sits behind the platform's unified MCP
 * entry (the DataOps relay admits the caller and forwards frames here); this plugin never
 * publishes a per-workspace endpoint of its own.
 * @module @sparkelf/dsh-mcp-server
 */
import { isAbsolute } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-attachment'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-user-questions'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { createConnection, type ConnectionPolicy, type McpConnection } from './connection.ts'

/** Cordis plugin name. */
export const name = 'mcp-server'
/** Host services the route, connection Agent, and disclosure projection read. */
export const inject = ['webServer', 'agents', 'agentPresets', 'tools']

/** Connection policy configurable from the profile patch. */
export interface Config {
  /** Absolute working directory of each connection's Agent; defaults to the process working directory. */
  cwd?: string
  /** Agent (bot) id each connection's Session binds; omitted leaves it unbound. */
  agentId?: string
  /** Idle deadline after the last request of a session, in milliseconds. */
  idleTimeoutMs: number
  /** Debounce merging tools/change bursts into one list_changed notification, in milliseconds. */
  listChangedDebounceMs: number
  /** Concurrent connection ceiling; initialize beyond it is refused. */
  maxConnections: number
  /** Inherited-tool allow mask intersected with the disclosure projection (narrowing only); empty applies no mask. */
  allowlist: string[]
}

/** Validate the connection policy; a relative cwd fails at load. */
export const Config: z<Config> = z.object({
  cwd: z.string().description('Absolute working directory of each connection Agent; defaults to the process cwd.'),
  agentId: z.string().description('Agent (bot) id each connection Session binds; omitted leaves it unbound.'),
  idleTimeoutMs: z.number().step(1).min(1000).default(1_800_000),
  listChangedDebounceMs: z.number().step(1).min(0).default(100),
  maxConnections: z.number().step(1).min(1).default(8),
  allowlist: z.array(z.string()).default([]).description('Inherited-tool allow mask intersected with the disclosure projection; empty applies no mask.'),
})

/** The workspace route the DataOps agent-tools relay forwards to. */
export const AGENT_TOOLS_MCP_PATH = '/agent-tools-mcp'

/** Wire boundary: one request body ceiling; larger frames are refused before parsing. */
const MAX_REQUEST_BYTES = 4 * 1024 * 1024

/** Write one JSON-RPC error response for requests refused before the transport. */
function writeJsonRpcError(response: ServerResponse, status: number, code: number, message: string): void {
  const payload = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code, message } }), 'utf8')
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(payload.byteLength) })
  response.end(payload)
}

/** Read and parse one JSON request body at the wire boundary. */
async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    // node:http yields Buffers on an unencoded IncomingMessage.
    const buffer = chunk as Buffer
    size += buffer.byteLength
    if (size > MAX_REQUEST_BYTES) throw new Error('request body exceeds the 4 MiB ceiling')
    chunks.push(buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}

/** The single header value of a relayed MCP protocol header. */
function headerValue(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name]
  return typeof value === 'string' ? value : undefined
}

/**
 * Register the agent-scoped MCP route and own its connection registry. Each initialize creates
 * one fresh Agent (default preset, disclosure mask installed by `agent/created`); the session id
 * addresses that Agent until DELETE, the idle deadline, or plugin unload disposes it. Skill
 * unlocks reinstall the mask and fire `tools/change`, which this plugin forwards as a debounced
 * `notifications/tools/list_changed` — the same event chain the internal model face uses.
 * @param ctx - plugin context with the web server, Agents, presets, and tools.
 * @param config - validated connection policy.
 */
export function apply(ctx: Context, config: Config): void {
  const cwd = config.cwd ?? process.cwd()
  if (!isAbsolute(cwd)) throw new Error(`mcp-server: cwd ${JSON.stringify(cwd)} is not an absolute directory path`)
  const policy: ConnectionPolicy = {
    cwd,
    ...config.agentId === undefined ? {} : { agentId: config.agentId },
    idleTimeoutMs: config.idleTimeoutMs,
    listChangedDebounceMs: config.listChangedDebounceMs,
    ...config.allowlist.length === 0 ? {} : { allowlist: config.allowlist },
  }
  const connections = new Map<string, McpConnection>()
  let pending = 0

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    // node:http always sets method on a server request.
    const method = (request.method as string).toUpperCase()
    if (method !== 'POST' && method !== 'GET' && method !== 'DELETE') {
      writeJsonRpcError(response, 405, -32000, 'Method not allowed.')
      return
    }
    const sessionId = headerValue(request, 'mcp-session-id')
    if (sessionId !== undefined) {
      const connection = connections.get(sessionId)
      if (connection === undefined) {
        writeJsonRpcError(response, 404, -32000, 'Session not found.')
        return
      }
      connection.touch()
      const body = method === 'POST' ? await readJsonBody(request) : undefined
      await connection.transport.handleRequest(request, response, body)
      return
    }
    if (method !== 'POST') {
      writeJsonRpcError(response, 400, -32000, 'Missing session ID.')
      return
    }
    let body: unknown
    try {
      body = await readJsonBody(request)
    } catch (error) {
      ctx.logger.warn('mcp-server: request body rejected', error)
      writeJsonRpcError(response, 400, -32700, 'Parse error: invalid JSON body.')
      return
    }
    if (typeof body !== 'object' || body === null || (body as { method?: unknown }).method !== 'initialize') {
      writeJsonRpcError(response, 400, -32000, 'Missing session ID: only initialize may start a session.')
      return
    }
    if (connections.size + pending >= config.maxConnections) {
      writeJsonRpcError(response, 503, -32000, 'Too many MCP connections; retry after a session closes.')
      return
    }
    pending += 1
    let initializedSessionId: string | undefined
    let connection: McpConnection | undefined
    try {
      connection = await createConnection(ctx, policy, {
        onInitialized: id => {
          /* v8 ignore next -- initialize completes only after the connection is published */
          if (connection === undefined) throw new Error('mcp-server: initialize completed before the connection was published')
          initializedSessionId = id
          connections.set(id, connection)
        },
        // Deleting an absent key is a no-op; the cast records that undefined never matches.
        onClosed: () => { connections.delete(initializedSessionId as string) },
      })
      // The SDK's StreamableHTTPServerTransport types its optional callbacks without
      // `| undefined` (exactOptionalPropertyTypes mismatch with the Transport interface);
      // the SDK constructed the object, so the cast records only that widening.
      await connection.server.connect(connection.transport as Transport)
      await connection.transport.handleRequest(request, response, body)
    } catch (error) {
      // Setup failures roll back inside the Agent factory; handleRequest answers protocol
      // errors itself, so a throw here precedes any response headers. An Agent published
      // before a later transport failure is reclaimed by the idle deadline.
      ctx.logger.warn('mcp-server: initialize failed', error)
      writeJsonRpcError(response, 500, -32000, 'Connection setup failed.')
    } finally {
      pending -= 1
    }
  }

  ctx.effect(() => {
    const unregisterRoute = ctx.webServer.register({
      kind: 'exact',
      path: AGENT_TOOLS_MCP_PATH,
      handler: handle,
      auth: 'required',
    })
    const offChange = ctx.on('tools/change', () => {
      for (const connection of connections.values()) connection.scheduleListChanged()
    })
    return async () => {
      offChange()
      unregisterRoute()
      await Promise.all([...connections.values()].map(connection => connection.dispose()))
    }
  }, 'mcp-server: route and connection registry')
}
