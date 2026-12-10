/** A real Loader composition: an external MCP client over Streamable HTTP drives one connection Agent. */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Include from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import AgentPreset from '@deepseek-ai/dsh-agent-preset'
import AgentPresets from '@deepseek-ai/dsh-agent-preset-registry'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import FileSystem from '@deepseek-ai/dsh-fs-local'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import * as SkillFilesystem from '@deepseek-ai/dsh-skill-filesystem'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import * as ToolSkill from '@deepseek-ai/dsh-tool-skill'
import ToolRuntime, { defineTool } from '@deepseek-ai/dsh-tools'
import UserQuestions from '@deepseek-ai/dsh-user-questions'
import WorkingDirectory from '@deepseek-ai/dsh-working-directory'
import type { PeerScope } from '@deepseek-ai/dsh-typert-protocol'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { ElicitRequestSchema, ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import * as McpServerPlugin from '../src/index.ts'
import { createConnection } from '../src/connection.ts'

interface SetupOptions {
  idleTimeoutMs?: number
  maxConnections?: number
  allowlist?: string[]
  connect?: boolean
  omitCwd?: boolean
  cwd?: string
  elicit?: (message: string) => Promise<{ action: 'accept' | 'decline' | 'cancel'; content?: Record<string, string> }>
}

/** The fixture tools the composition registers globally; disclosure declarations drive the projection. */
const fixtureTools = {
  name: 'fixture-tools',
  inject: ['tools', 'userQuestions'],
  apply(ctx: Context) {
    ctx.tools.register(defineTool({
      name: 'fixture_entry',
      description: 'Fixture entry tool, always disclosed.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: () => Promise.resolve('entry-ran'),
    }))
    ctx.tools.register(defineTool({
      name: 'fixture_hidden',
      description: 'Fixture skill-gated tool.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      group: 'fixture',
      disclosure: { default: 'hidden', unlockBy: ['skill:fixture-skill'] },
      execute: () => Promise.resolve('hidden-ran'),
    }))
    ctx.tools.register(defineTool({
      name: 'fixture_ref',
      description: 'Fixture reference-gated tool.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      group: 'fixture-ref-group',
      disclosure: { default: 'hidden', unlockBy: ['skill:fixture-skill'] },
      execute: () => Promise.resolve('ref-ran'),
    }))
    ctx.tools.register(defineTool({
      name: 'fixture_slow',
      description: 'Fixture tool that sleeps until cancelled.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: async (_args, exec) => {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 30_000)
          exec.signal.addEventListener('abort', () => {
            clearTimeout(timer)
            reject(new Error('fixture slow call aborted'))
          }, { once: true })
        })
        return 'slow-ran'
      },
    }))
    ctx.tools.register(defineTool({
      name: 'fixture_image',
      description: 'Fixture tool whose result carries an image block.',
      parameters: {},
      output: {
        schema: { type: 'string' },
        render: () => [{ type: 'image', attachment: { attachmentId: ('sha256:' + 'b'.repeat(64)) as ImageAttachmentRef['attachmentId'], mediaType: 'image/png', bytes: 1, width: 1, height: 1 } }],
      },
      execute: () => Promise.resolve('image-ran'),
    }))
    ctx.tools.register(defineTool({
      name: 'fixture_approval',
      description: 'Fixture tool whose call asks the owner for approval.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: async (_args, exec) => {
        const answer = await ctx.userQuestions.ask({
          ...exec.agent === undefined ? {} : { agent: exec.agent },
          questions: [{
            id: 'fixture-approval',
            question: 'Allow the fixture action?',
            detail: 'The fixture tool asks for a one-time scope before it runs.',
            options: [{ label: 'Allow' }, { label: 'Deny' }],
            intent: { kind: 'approval', approve: 'Allow', reject: 'Deny' },
          }],
          signal: exec.signal,
        })
        const selected = answer.answers[0]?.selected[0]
        if (selected !== 'Allow') throw new Error('fixture action denied')
        return 'approved-ran'
      },
    }))
  },
}

async function setup(options: SetupOptions = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-mcp-server-'))
  const skillsRoot = join(directory, 'skills')
  const skillDir = join(skillsRoot, 'fixture-skill')
  await mkdir(join(skillDir, 'references'), { recursive: true })
  await writeFile(join(skillDir, 'SKILL.md'), [
    '---',
    'name: fixture-skill',
    'description: Fixture skill for disclosure composition tests.',
    'sections:',
    '  - ref: references/extra.md',
    '    tools: [fixture-ref-group]',
    '---',
    '',
    'Fixture skill body.',
    '',
  ].join('\n'))
  await writeFile(join(skillDir, 'references', 'extra.md'), 'Fixture reference body.\n')

  const ctx = new Context()
  onTestFinished(async () => {
    try { await ctx.fiber.dispose() } finally { await rm(directory, { recursive: true, force: true }) }
  })
  const modules = {
    llm: LlmRuntime, sessions: SessionStore, sessionData: PersistedSessionDataService, projections: SessionProjectionRegistry,
    systemPrompt: SystemPrompt,
    tools: ToolRuntime, agents: AgentRegistry, agentLoop: AgentLoop, agentPresets: AgentPresets, preset: AgentPreset,
    fs: FileSystem, workingDirectory: WorkingDirectory, userQuestions: UserQuestions,
    attachments: LocalAttachmentStore, native: NativeToolRegistry,
    skills: SkillRegistry, skillFilesystem: SkillFilesystem, toolSkill: ToolSkill,
    webServer: WebServer, fixtureTools, mcpServer: McpServerPlugin,
  }
  const entries = Object.keys(modules).map(name => ({
    id: name, name: `cordis:${name}`,
    ...name === 'agentPresets' ? { config: { default: 'mcp-test' } } : {},
    ...name === 'preset' ? { config: { id: 'mcp-test', plugins: [] } } : {},
    ...name === 'attachments' ? { config: { dshHome: directory } } : {},
    ...name === 'skillFilesystem' ? {
      config: { includeDefaultRoots: false, customSkillDirs: [skillsRoot], watch: false, dshHome: directory, agentsHome: directory },
    } : {},
    ...name === 'webServer' ? { config: { host: '127.0.0.1', port: 0 } } : {},
    ...name === 'mcpServer' ? {
      config: {
        ...options.omitCwd === true ? {} : { cwd: options.cwd ?? directory },
        idleTimeoutMs: options.idleTimeoutMs ?? 1_800_000,
        listChangedDebounceMs: 20,
        maxConnections: options.maxConnections ?? 8,
        ...options.allowlist === undefined ? {} : { allowlist: options.allowlist },
      },
    } : {},
  }))
  const configPath = join(directory, 'cordis.yml')
  await writeFile(configPath, JSON.stringify(entries, null, 2) + '\n')
  ctx.baseUrl = pathToFileURL(directory).href + '/'
  await ctx.plugin(Loader)
  Object.assign(ctx.loader.builtins, modules, { include: Include })
  await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await ctx.loader.await()
  for (const entry of ctx.loader.entries()) await entry.fiber?.await()

  // The test admits the relayed caller the way the managed chain admits the workspace owner:
  // a bearer marker stands in for the platform credential at the web admission boundary.
  const peerAbort = new AbortController()
  const peer: PeerScope = {
    id: 'mcp-test-peer' as PeerScope['id'], ctx, principal: { kind: 'owner' }, signal: peerAbort.signal,
    interactions: 'none', dispose: async () => undefined,
  }
  ctx.on('webserver/authorize', (request, policy) => {
    if (policy !== 'required') return undefined
    const headers = request.headers instanceof Headers ? request.headers : new Headers(request.headers as Record<string, string>)
    if (headers.get('authorization') !== 'Bearer test-peer') return { kind: 'deny', status: 401 }
    return { kind: 'allow', peer }
  })
  onTestFinished(() => { peerAbort.abort() })

  const port = ctx.webServer.port
  const url = new URL(`http://127.0.0.1:${String(port)}/agent-tools-mcp`)
  const connectClient = async (withElicitation: boolean) => {
    const client = new Client(
      { name: 'composition', version: '1' },
      withElicitation ? { capabilities: { elicitation: {} } } : {},
    )
    const notifications: string[] = []
    client.setNotificationHandler(ToolListChangedNotificationSchema, () => { notifications.push('tools/list_changed') })
    if (withElicitation && options.elicit !== undefined) {
      const answer = options.elicit
      client.setRequestHandler(ElicitRequestSchema, async (request) => {
        return answer(request.params.message)
      })
    }
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: 'Bearer test-peer' } },
    })
    await client.connect(transport as Transport)
    return { client, transport, notifications }
  }
  const connected = options.connect === false ? undefined : await connectClient(options.elicit !== undefined)
  const client = connected?.client as Client
  const transport = connected?.transport as StreamableHTTPClientTransport
  const notifications = connected?.notifications ?? []
  onTestFinished(async () => {
    await connected?.client.close().catch(() => undefined)
  })
  const listedNames = async (): Promise<string[]> => {
    const listed = await client.listTools()
    return listed.tools.map(tool => tool.name)
  }
  return { ctx, directory, client, transport, notifications, listedNames, connectClient, port, url }
}

describe('agent-scoped MCP server composition', () => {
  it('lists the disclosure projection, refuses masked tools, and unlocks through the real skill chain with list_changed', async () => {
    const { ctx, client, notifications, listedNames } = await setup()
    const initial = await listedNames()
    expect(initial).toContain('fixture_entry')
    expect(initial).toContain('skill')
    expect(initial).not.toContain('fixture_hidden')
    expect(initial).not.toContain('fixture_ref')

    // A masked tool called directly is refused before execution (fail-closed).
    const masked = await client.callTool({ name: 'fixture_hidden', arguments: {} })
    expect(masked.isError).toBe(true)
    expect(JSON.stringify(masked.content)).toContain('unknown tool')

    // The visible entry tool runs through the execute path and logs one full turn.
    const ran = await client.callTool({ name: 'fixture_entry', arguments: {} })
    expect(ran.isError).not.toBe(true)
    expect(JSON.stringify(ran.content)).toContain('entry-ran')
    const agents = ctx.agents.list()
    expect(agents).toHaveLength(1)
    const events = agents[0]!.session.snapshotEvents()
    expect(events.filter(event => event.type === 'turn/start')).toHaveLength(1)
    expect(events.filter(event => event.type === 'tool/call')).toHaveLength(1)
    expect(events.filter(event => event.type === 'tool/result')).toHaveLength(1)
    expect(events.filter(event => event.type === 'turn/end')).toHaveLength(1)

    // Loading the skill unlocks the whole-skill tool and notifies the client.
    const loaded = await client.callTool({ name: 'skill', arguments: { name: 'fixture-skill' } })
    expect(loaded.isError).not.toBe(true)
    await expect.poll(() => notifications.length).toBeGreaterThan(0)
    const afterSkill = await listedNames()
    expect(afterSkill).toContain('fixture_hidden')
    // The sections declaration binds fixture-ref-group to the reference: skill load alone keeps it masked.
    expect(afterSkill).not.toContain('fixture_ref')

    // Reading the reference unlocks the bound group through the same event chain.
    const refRead = await client.callTool({ name: 'skill', arguments: { name: 'fixture-skill', ref: 'references/extra.md' } })
    expect(refRead.isError).not.toBe(true)
    await expect.poll(() => notifications.length).toBeGreaterThan(1)
    const afterRef = await listedNames()
    expect(afterRef).toContain('fixture_ref')
    const refRan = await client.callTool({ name: 'fixture_ref', arguments: {} })
    expect(JSON.stringify(refRan.content)).toContain('ref-ran')
  })

  it('forwards approval to an elicitation-capable client and records the decision', async () => {
    const messages: string[] = []
    const { client } = await setup({
      elicit: async (message) => {
        messages.push(message)
        return { action: 'accept', content: { decision: 'Allow' } }
      },
    })
    const approved = await client.callTool({ name: 'fixture_approval', arguments: {} })
    expect(approved.isError).not.toBe(true)
    expect(JSON.stringify(approved.content)).toContain('approved-ran')
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('Allow the fixture action?')

    const denied = await setup({
      elicit: async () => ({ action: 'accept', content: { decision: 'Deny' } }),
    })
    const refused = await denied.client.callTool({ name: 'fixture_approval', arguments: {} })
    expect(refused.isError).toBe(true)
    expect(JSON.stringify(refused.content)).toContain('fixture action denied')
  })

  it('terminates the session on DELETE and disposes the connection Agent', async () => {
    const { ctx, client, transport } = await setup()
    await client.listTools()
    expect(ctx.agents.list()).toHaveLength(1)
    await transport.terminateSession()
    await expect.poll(() => ctx.agents.list().length).toBe(0)
    // A new initialize composes a fresh Agent; the terminated session id is gone.
    await client.listTools().catch(() => undefined)
  })

  it('disposes the connection Agent after the idle deadline', async () => {
    const { ctx } = await setup({ idleTimeoutMs: 1000 })
    expect(ctx.agents.list()).toHaveLength(1)
    await expect.poll(() => ctx.agents.list().length, { timeout: 5000 }).toBe(0)
  })

  it('refuses initialize beyond the connection ceiling', async () => {
    const { connectClient } = await setup({ maxConnections: 1 })
    await expect(connectClient(false)).rejects.toThrow()
  })

  it('narrows the projection with the configured allowlist', async () => {
    const { listedNames } = await setup({ allowlist: ['fixture_entry'] })
    const names = await listedNames()
    expect(names).toContain('fixture_entry')
    expect(names).not.toContain('skill')
    expect(names).not.toContain('fixture_hidden')
  })

  it('releases every connection Agent when the plugin unloads', async () => {
    const { ctx } = await setup()
    expect(ctx.agents.list()).toHaveLength(1)
    const entry = [...ctx.loader.entries()].find(candidate => candidate.id.endsWith(':mcpServer'))
    expect(entry?.fiber).toBeDefined()
    await entry!.fiber!.dispose()
    await expect.poll(() => ctx.agents.list().length).toBe(0)
  })

  it('refuses unsupported methods, malformed bodies, and session-less protocol requests', async () => {
    const { port } = await setup()
    const base = `http://127.0.0.1:${String(port)}/agent-tools-mcp`
    const auth = { authorization: 'Bearer test-peer' }
    const put = await fetch(base, { method: 'PUT', headers: auth })
    expect(put.status).toBe(405)
    const badJson = await fetch(base, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{not json' })
    expect(badJson.status).toBe(400)
    const nonInit = await fetch(base, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
    expect(nonInit.status).toBe(400)
    const sessionlessGet = await fetch(base, { method: 'GET', headers: auth })
    expect(sessionlessGet.status).toBe(400)
    const sessionlessDelete = await fetch(base, { method: 'DELETE', headers: auth })
    expect(sessionlessDelete.status).toBe(400)
    const oversized = await fetch(base, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: 'x'.repeat(4 * 1024 * 1024 + 1) })
    expect(oversized.status).toBe(400)
  })

  it('answers a protocol error for an initialize the SDK cannot validate', async () => {
    const { port } = await setup({ connect: false })
    const base = `http://127.0.0.1:${String(port)}/agent-tools-mcp`
    const rejected = await fetch(base, {
      method: 'POST',
      headers: { authorization: 'Bearer test-peer', 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    })
    const text = await rejected.text()
    expect(text).toContain('error')
  })

  it('answers 500 when the configured allowlist names no inherited tool', async () => {
    const { port } = await setup({ allowlist: ['no_such_inherited_tool'], connect: false })
    const response = await fetch(`http://127.0.0.1:${String(port)}/agent-tools-mcp`, {
      method: 'POST',
      headers: { authorization: 'Bearer test-peer', 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } }),
    })
    expect(response.status).toBe(500)
  })

  it('logs an aborted turn when the client cancels an in-flight call', async () => {
    const { ctx, client } = await setup()
    const controller = new AbortController()
    const running = client.callTool({ name: 'fixture_slow', arguments: {} }, undefined, { signal: controller.signal })
    await new Promise(resolve => { setTimeout(resolve, 300) })
    controller.abort()
    await expect(running).rejects.toThrow()
    // The client-side abort rejects before the server handler's catch settles; poll the log.
    await expect.poll(() => {
      const events = ctx.agents.list()[0]!.session.snapshotEvents()
      const ends = events.filter(event => event.type === 'turn/end')
      return ends.at(-1)?.data
    }).toMatchObject({ reason: { kind: 'aborted' } })
  })

  it('logs an error turn when result projection fails', async () => {
    const { ctx, client } = await setup()
    const spy = vi.spyOn(ctx.attachments, 'readImage').mockRejectedValueOnce(new Error('image store down'))
    onTestFinished(() => { spy.mockRestore() })
    await expect(client.callTool({ name: 'fixture_image', arguments: {} })).rejects.toThrow()
    const events = ctx.agents.list()[0]!.session.snapshotEvents()
    const ends = events.filter(event => event.type === 'turn/end')
    expect(ends.at(-1)?.data).toMatchObject({ reason: { kind: 'error', error: { code: 'UNKNOWN' } } })
  })

  it('survives tools/change without a standalone notification stream', async () => {
    const { ctx, listedNames } = await setup()
    ctx.tools.register(defineTool({
      name: 'fixture_late',
      description: 'Registered after connect.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: () => Promise.resolve('late-ran'),
    }))
    await new Promise(resolve => { setTimeout(resolve, 150) })
    expect(await listedNames()).toContain('fixture_late')
  })

  it('serves the SSE stream and DELETE on a live session and refuses duplicate session headers', async () => {
    const { client, transport, port } = await setup()
    await client.listTools()
    const session = transport.sessionId!
    const base = `http://127.0.0.1:${String(port)}/agent-tools-mcp`
    // The connected SDK client already holds the standalone SSE stream; a second GET conflicts.
    const sse = await fetch(base, { method: 'GET', headers: { authorization: 'Bearer test-peer', accept: 'text/event-stream', 'mcp-session-id': session } })
    expect(sse.status).toBe(409)
    // node:http joins duplicate protocol headers into one comma-joined string; the joined
    // value addresses no session.
    const duplicated = await new Promise<number>(resolvePromise => {
      const req = httpRequest({ host: '127.0.0.1', port, path: '/agent-tools-mcp', method: 'POST', headers: { authorization: 'Bearer test-peer', 'content-type': 'application/json', 'mcp-session-id': [session, session] } }, res => {
        res.resume()
        res.on('end', () => { resolvePromise(res.statusCode ?? 0) })
      })
      req.end(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }))
    })
    expect(duplicated).toBe(404)
    const deleted = await fetch(base, { method: 'DELETE', headers: { authorization: 'Bearer test-peer', 'mcp-session-id': session } })
    expect(deleted.status).toBe(200)
  })

  it('refuses an oversized request body at the wire boundary', async () => {
    const { port } = await setup({ connect: false })
    const status = await new Promise<number>(resolvePromise => {
      const req = httpRequest({ host: '127.0.0.1', port, path: '/agent-tools-mcp', method: 'POST', headers: { authorization: 'Bearer test-peer', 'content-type': 'application/json' } }, res => {
        res.resume()
        res.on('end', () => { resolvePromise(res.statusCode ?? 0) })
      })
      req.write('x'.repeat(4 * 1024 * 1024))
      req.end('x'.repeat(1024))
    })
    expect(status).toBe(400)
  })

  it('does not schedule notifications while a connection is closing', async () => {
    const { ctx, directory } = await setup({ connect: false })
    const connection = await createConnection(ctx, { cwd: directory, idleTimeoutMs: 60_000, listChangedDebounceMs: 20 }, {
      onInitialized: () => undefined,
      onClosed: () => undefined,
    })
    const closing = connection.dispose()
    connection.scheduleListChanged()
    connection.touch()
    await closing
    await expect.poll(() => ctx.agents.list().length).toBe(0)
  })

  it('defaults the connection cwd to the process working directory', async () => {
    const { port } = await setup({ connect: false, omitCwd: true })
    const response = await fetch(`http://127.0.0.1:${String(port)}/agent-tools-mcp`, {
      method: 'POST',
      headers: { authorization: 'Bearer test-peer', 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } }),
    })
    expect(response.status).toBe(200)
  })

  it('fails at load when the configured cwd is relative', async () => {
    await expect(setup({ connect: false, cwd: 'relative/dir' })).rejects.toThrow(/absolute/)
  })

  it('refuses requests without the admission credential', async () => {
    const { url } = await setup()
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } }),
    })
    expect(response.status).toBe(401)
  })
})