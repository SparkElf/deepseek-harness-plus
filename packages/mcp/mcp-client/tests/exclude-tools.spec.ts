/**
 * Tool exclusion: configured glob patterns keep matching raw names out of every
 * generation — eager registration, the on-demand catalog and loader, and the
 * recovery send map — while the default empty list filters nothing.
 */
import { afterEach, expect, it, vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import picomatch from 'picomatch'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { createScope } from '@deepseek-ai/dsh-scope'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as McpClient from '../src/index.ts'
import { connectionStatusIn, McpStatusCell } from '../src/status.ts'
import { McpToolLoader } from '../src/tool-loading.ts'
import { publicToolName, syncTools, type ToolBridgeOptions, type ToolDisposers } from '../src/tools.ts'

const roots: Context[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(ctx => ctx.fiber.dispose())) })

async function host(): Promise<Context> {
  const ctx = new Context()
  roots.push(ctx)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  return ctx
}

async function createAgent(ctx: Context): Promise<Agent> {
  const agent = {} as Agent
  await ctx.plugin({ inject: ['tools'], apply(inner: Context) { createScope(inner, agent) } })
  return agent
}

interface MockTool {
  name: string
  description?: string
  inputSchema: Record<string, unknown>
}

function createMockClient(tools: MockTool[]) {
  return {
    listTools: vi.fn(async () => ({ tools, nextCursor: undefined })),
    callTool: vi.fn(async (params: { name: string }) => ({ content: [{ type: 'text', text: `called ${params.name}` }] })),
    getServerCapabilities: (): object => ({ tools: {} }),
  }
}

const object = { type: 'object' }
const signal = new AbortController().signal

/** One eager or on-demand server whose syncs judge raw names with the given patterns. */
async function server(ctx: Context, patterns?: string[], onDemand = false) {
  let owner!: Context
  await ctx.plugin({ inject: ['tools'], apply(inner: Context) { owner = inner } })
  const status = new McpStatusCell(() => {})
  const loader = onDemand ? new McpToolLoader(owner, 'srv', 160, status) : undefined
  const opts: ToolBridgeOptions = {
    signal, serverName: 'srv', toolCallTimeoutMs: 60_000, registrar: status,
    ...patterns === undefined ? {} : { isExcluded: picomatch(patterns) },
    ...loader === undefined ? {} : { loader },
  }
  let disposers: ToolDisposers = new Map()
  return {
    loader,
    async sync(tools: MockTool[]): Promise<ToolDisposers> {
      disposers = await syncTools(createMockClient(tools) as never, owner, opts, disposers)
      return disposers
    },
    clear(): void {
      for (const dispose of disposers.values()) dispose()
      disposers = new Map()
    },
  }
}

function load(ctx: Context, agent: Agent, tools: string[]) {
  return executeToolFixture(ctx, {
    name: 'mcp__srv__load_tools', arguments: { tools }, callId: ToolCallId('load'), signal, agent,
  })
}

it('resolves excludeTools to an empty list on both transports and keeps configured patterns', () => {
  expect(McpClient.Config({ transport: 'stdio', serverName: 'srv', command: 'driver' }).excludeTools).toEqual([])
  expect(McpClient.Config({ transport: 'streamable-http', serverName: 'srv', url: 'http://127.0.0.1/mcp' }).excludeTools).toEqual([])
  expect(McpClient.Config({ transport: 'stdio', serverName: 'srv', command: 'driver', excludeTools: ['browser_*'] }).excludeTools)
    .toEqual(['browser_*'])
})

it('keeps excluded raw names out of an eager generation', async () => {
  const ctx = await host()
  const srv = await server(ctx, ['browser_*'])
  const disposers = await srv.sync([
    { name: 'browser_click', inputSchema: object },
    { name: 'browser_state', inputSchema: object },
    { name: 'screenshot', inputSchema: object },
    // A near miss: the pattern requires the literal `browser_` prefix.
    { name: 'browserx', inputSchema: object },
  ])
  expect([...disposers.keys()].sort()).toEqual(['mcp__srv__browserx', 'mcp__srv__screenshot'])
  expect(ctx.tools.get('mcp__srv__browser_click')).toBeUndefined()
  expect(ctx.tools.get('mcp__srv__browser_state')).toBeUndefined()
  expect(ctx.tools.get('mcp__srv__screenshot')).toBeDefined()
})

it('matches exact names and several patterns in one list', async () => {
  const ctx = await host()
  const srv = await server(ctx, ['browser_*', 'get_*', 'screenshot'])
  const disposers = await srv.sync([
    { name: 'browser_click', inputSchema: object },
    { name: 'get_window_state', inputSchema: object },
    { name: 'screenshot', inputSchema: object },
    { name: 'run_code', inputSchema: object },
  ])
  expect([...disposers.keys()]).toEqual(['mcp__srv__run_code'])
})

it('filters nothing without exclusion patterns', async () => {
  const ctx = await host()
  const srv = await server(ctx)
  const disposers = await srv.sync([
    { name: 'browser_click', inputSchema: object },
    { name: 'screenshot', inputSchema: object },
  ])
  expect(disposers.size).toBe(2)
  expect(ctx.tools.get('mcp__srv__browser_click')).toBeDefined()
})

it('keeps excluded tools out of the on-demand catalog and rejects loading them', async () => {
  const ctx = await host()
  const srv = await server(ctx, ['browser_*'], true)
  await srv.sync([
    { name: 'browser_click', description: 'Click a page element.', inputSchema: object },
    { name: 'screenshot', description: 'Capture the display.', inputSchema: object },
  ])
  expect(srv.loader!.size).toBe(1)
  expect(srv.loader!.catalog()).toBe([
    '### On-demand tools from MCP server srv',
    'These tools are not in your tool list. Before calling one, load it with mcp__srv__load_tools.',
    '- screenshot: Capture the display.',
  ].join('\n\n'))
  const agent = await createAgent(ctx)
  expect(await load(ctx, agent, ['browser_click'])).toMatchObject({
    isError: true,
    error: { message: 'MCP server srv does not offer "browser_click"; use names from its on-demand tool list' },
  })
  expect(ctx.tools.get('mcp__srv__browser_click', agent)).toBeUndefined()
  expect(await load(ctx, agent, ['screenshot'])).toMatchObject({ isError: false, value: 'Loaded: mcp__srv__screenshot.' })
})

it('withdraws loaded tools with the generation and never offers an excluded replacement', async () => {
  const ctx = await host()
  const srv = await server(ctx, ['browser_*'], true)
  await srv.sync([{ name: 'search', inputSchema: object }, { name: 'fetch', inputSchema: object }])
  const agent = await createAgent(ctx)
  await load(ctx, agent, ['search', 'fetch'])

  // The next generation drops `fetch` and lists an excluded tool in its place.
  await srv.sync([{ name: 'search', inputSchema: object }, { name: 'browser_new', inputSchema: object }])
  expect(ctx.tools.get('mcp__srv__search', agent)).toBeDefined()
  expect(ctx.tools.get('mcp__srv__fetch', agent)).toBeUndefined()
  expect(ctx.tools.get('mcp__srv__browser_new', agent)).toBeUndefined()
  expect(srv.loader!.size).toBe(1)
  expect(await load(ctx, agent, ['browser_new'])).toMatchObject({ isError: true })

  srv.clear()
  expect(ctx.tools.get('mcp__srv__search', agent)).toBeUndefined()
  expect(ctx.tools.get('mcp__srv__load_tools')).toBeUndefined()
})

it('applies configured patterns through a live stdio connection and filters nothing by default', async () => {
  const ctx = await host()
  const fixture = fileURLToPath(new URL('./fixture-server.ts', import.meta.url))
  const filtered = await ctx.plugin(McpClient, McpClient.Config({
    transport: 'stdio', serverName: 'filtered', command: process.execPath, args: [fixture],
    excludeTools: ['greet', 'admin.*'], failOnStartupError: true, reconnect: { enabled: false },
  }))
  const plain = await ctx.plugin(McpClient, McpClient.Config({
    transport: 'stdio', serverName: 'plain', command: process.execPath, args: [fixture],
    failOnStartupError: true, reconnect: { enabled: false },
  }))

  expect(connectionStatusIn(filtered)!.current()).toMatchObject({ state: 'connected', toolCount: 4 })
  expect(ctx.tools.get('mcp__filtered__add')).toBeDefined()
  expect(ctx.tools.get('mcp__filtered__greet')).toBeUndefined()
  expect(ctx.tools.get(publicToolName('filtered', 'admin.reset'))).toBeUndefined()
  expect(ctx.tools.get('mcp__plain__greet')).toBeDefined()
  expect(ctx.tools.get(publicToolName('plain', 'admin.reset'))).toBeDefined()
  expect(await executeToolFixture(ctx, {
    name: 'mcp__filtered__add', arguments: { a: 1, b: 2 }, callId: ToolCallId('add'), signal,
  })).toMatchObject({ isError: false, value: { content: [{ type: 'text', text: '3' }] } })
  await Promise.all([filtered.dispose(), plain.dispose()])
})
