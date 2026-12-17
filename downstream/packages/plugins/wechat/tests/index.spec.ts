/**
 * T2/T3/T6/T8 plus the end-to-end inbound loop over a real cordis composition:
 * the plugin boots with stub host services and a mock WeChatFerry service at
 * the fetch boundary, exactly where a transient network failure would appear.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as Wechat from '../src/index.ts'
import type { GroupRecord, StoredMessage } from '../src/storage.ts'

/** WebServer stub: captures the plugin's route registration. */
class WebServerStub extends Service {
  routes: Array<{ path: string; handler: (req: unknown, res: unknown) => void }> = []
  constructor(ctx: Context) {
    super(ctx, 'webServer')
  }
  register(route: { path: string; handler: (req: unknown, res: unknown) => void }) {
    this.routes.push(route)
    return () => {}
  }
}

/** In-memory domain handle with the KvTable face the store adapter uses. */
function memoryDomain() {
  const tables: Record<string, Map<string, unknown>> = { groups: new Map(), messages: new Map(), state: new Map() }
  const handle = {
    table(name: string) {
      const map = tables[name]
      return {
        get: (key: string) => map.get(key),
        put: async (key: string, value: unknown) => { map.set(key, value) },
        delete: async (key: string) => map.delete(key),
        deleteMany: async (keys: readonly string[]) => { for (const key of keys) map.delete(key) },
        entries: () => map.entries(),
      }
    },
    close: async () => {},
  }
  return { handle, tables }
}

/** StorageDomain stub serving the in-memory domain. */
class StorageDomainStub extends Service {
  domain = memoryDomain()
  constructor(ctx: Context) {
    super(ctx, 'storageDomain')
  }
  async open() {
    return this.domain.handle
  }
}

/** SessionController stub: create mints ids; resolveAgent serves known sessions with a replaying agent. */
class SessionControllerStub extends Service {
  known = new Map<string, boolean>()
  created: Array<{ cwd?: string; agentId?: string; agentPreset?: string }> = []
  followups: Array<{ sessionId: string; text: string; deliveryId: string }> = []
  behavior: 'reply' | 'silent' = 'reply'
  private nextId = 0
  constructor(ctx: Context) {
    super(ctx, 'sessionController')
  }
  async create(request: { cwd?: string; agentId?: string; agentPreset?: string }) {
    this.created.push(request)
    this.nextId += 1
    const sessionId = `sess-${String(this.nextId)}`
    this.known.set(sessionId, true)
    return { sessionId }
  }
  async resolveAgent(sessionId: string) {
    if (!this.known.has(sessionId)) return { error: { code: 'session/not-found' } }
    const controller = this
    const ctx = this.ctx
    return {
      agent: {
        status: 'idle',
        session: { id: sessionId },
        followup(message: unknown) {
          const typed = message as { content: Array<{ text: string }>; source: { deliveryId: string } }
          controller.followups.push({ sessionId, text: typed.content[0].text, deliveryId: typed.source.deliveryId })
          if (controller.behavior === 'silent') return
          queueMicrotask(() => {
            // The test injects structural session/event stand-ins at the real feed boundary.
            ctx.emit('session/event', { id: sessionId } as never, { type: 'user/message', data: { source: { deliveryId: typed.source.deliveryId } } } as never)
            ctx.emit('session/event', { id: sessionId } as never, { type: 'turn/start', data: { turn: 1 } } as never)
            ctx.emit('session/event', { id: sessionId } as never, { type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: '群回复' }] } } } as never)
            ctx.emit('session/event', { id: sessionId } as never, { type: 'turn/end', data: { turn: 1, reason: { kind: 'complete' } } } as never)
          })
        },
      },
    }
  }
}

/** Agents stub: no initiator scope in the test composition. */
class AgentsStub extends Service {
  constructor(ctx: Context) {
    super(ctx, 'agents')
  }
  withoutInitiator<T>(operation: () => T): T {
    return operation()
  }
}

/** Sessions stub: flush always succeeds. */
class SessionsStub extends Service {
  constructor(ctx: Context) {
    super(ctx, 'sessions')
  }
  async flush() {
    return true
  }
}

/** Tools stub: captures definitions and their disposers. */
class ToolsStub extends Service {
  tools = new Map<string, {
    execute: (args: never) => Promise<unknown>
    description?: string
    parameters?: Record<string, unknown>
    group?: string
    disclosure?: { default: string; unlockBy?: readonly string[] }
  }>()
  constructor(ctx: Context) {
    super(ctx, 'tools')
  }
  register(definition: {
    name: string
    execute: (args: never) => Promise<unknown>
    description?: string
    parameters?: Record<string, unknown>
    group?: string
    disclosure?: { default: string; unlockBy?: readonly string[] }
  }) {
    this.tools.set(definition.name, definition)
    return () => { this.tools.delete(definition.name) }
  }
}

/** ConnectorAccounts stub: captures registrations. */
class ConnectorAccountsStub extends Service {
  registrations: Array<{ key: string; packageName?: string }> = []
  constructor(ctx: Context) {
    super(ctx, 'connectorAccounts')
  }
  register(registration: { key: string; packageName?: string }) {
    this.registrations.push(registration)
    return () => {}
  }
}

/** The mock WeChatFerry service state, mutable per test. */
function mockService() {
  return {
    status: {
      service: 'wechat-bridge', mode: 'wcf' as const, wechatVersion: '3.9.12.51', wcfVersion: '39.5.2',
      loggedIn: true, wxid: 'wxid_bot', nickname: '牺牲号', killSwitch: false,
    },
    groups: [{ roomId: 'r1@chatroom', name: '测试群', memberCount: 3 }],
    contacts: [{ wxid: 'wxid_friend', name: '张三' }, { wxid: 'wxid_other', name: '李四' }],
    events: [] as Array<Record<string, unknown>>,
    sent: [] as Array<{ roomId: string; text: string; atWxids?: string[]; quote?: { svrid?: string; text?: string } }>,
    killed: [] as boolean[],
    eventCalls: 0,
    qrBase64: 'cXI=',
  }
}

const TOKEN = 'secret-token-value'

function installFetchMock(service: ReturnType<typeof mockService>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const headers = (init?.headers ?? {}) as Record<string, string>
    const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
    if (headers.authorization !== `Bearer ${TOKEN}`) return json({ error: 'unauthorized' }, 401)
    switch (url.pathname) {
      case '/status':
        return json(service.status)
      case '/groups':
        return json(service.groups)
      case '/contacts':
        return json({ contacts: service.contacts })
      case '/login/qr':
        return json({ qrBase64: service.qrBase64 })
      case '/events': {
        service.eventCalls += 1
        // Hold briefly like the real long-poll so the loop does not spin.
        await new Promise(resolve => setTimeout(resolve, 15))
        const cursor = Number(url.searchParams.get('cursor') ?? '0')
        const events = service.events.slice(cursor)
        return json({ events, nextCursor: String(service.events.length) })
      }
      case '/send': {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          roomId: string; text: string; atWxids?: string[]; quote?: { svrid?: string; text?: string }
        }
        service.sent.push(body)
        return json({ ok: true, msgId: `out-${String(service.sent.length)}` })
      }
      case '/kill': {
        const body = JSON.parse(String(init?.body ?? '{}')) as { enabled: boolean }
        service.killed.push(body.enabled)
        service.status.killSwitch = body.enabled
        return json({ ok: true })
      }
      default:
        return json({ error: 'unknown route' }, 404)
    }
  })
}

const cleanup: Array<() => void | Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
  vi.restoreAllMocks()
})

async function auditDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'wechat-audit-'))
  cleanup.push(() => rm(dir, { recursive: true, force: true }))
  return dir
}

async function readAuditLines(path: string): Promise<Array<Record<string, unknown>>> {
  try {
    const text = await readFile(path, 'utf8')
    return text.split('\n').filter(line => line !== '').map(line => JSON.parse(line) as Record<string, unknown>)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

async function boot(service: ReturnType<typeof mockService>, config: Record<string, unknown> = {}) {
  installFetchMock(service)
  const ctx = new Context()
  await ctx.plugin(WebServerStub)
  await ctx.plugin(StorageDomainStub)
  await ctx.plugin(SessionControllerStub)
  await ctx.plugin(AgentsStub)
  await ctx.plugin(SessionsStub)
  await ctx.plugin(ToolsStub)
  await ctx.plugin(ConnectorAccountsStub)
  await ctx.plugin(Wechat, { endpoint: 'http://127.0.0.1:8765', token: TOKEN, enabled: false, ...config })
  cleanup.push(async () => { await ctx.fiber.dispose() })
  const web = ctx.get('webServer') as WebServerStub
  const storage = ctx.get('storageDomain') as unknown as StorageDomainStub
  const controller = ctx.get('sessionController') as unknown as SessionControllerStub
  const tools = ctx.get('tools') as unknown as ToolsStub
  const accounts = ctx.get('connectorAccounts') as unknown as ConnectorAccountsStub
  const handler = web.routes.find(route => route.path === '/api/wechat')!.handler
  const call = (method: string, url: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> => {
    let status = 0
    let payload = ''
    const req = {
      method, url, headers: {},
      on(event: string, listener: (chunk?: Buffer | string) => void) {
        if (event === 'data' && body !== undefined) listener(Buffer.from(JSON.stringify(body)))
        if (event === 'end') queueMicrotask(() => { listener() })
      },
    }
    const res = {
      writeHead(value: number) { status = value },
      end(chunk?: string) { payload = chunk ?? '' },
    }
    handler(req, res)
    return new Promise(resolve => setImmediate(() => { resolve({ status, json: JSON.parse(payload) as Record<string, unknown> }) }))
  }
  const waitFor = async (what: string, predicate: () => boolean | Promise<boolean>, budgetMs = 4000): Promise<void> => {
    const deadline = Date.now() + budgetMs
    while (Date.now() < deadline) {
      if (await predicate()) return
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    throw new Error(`timed out waiting for ${what}`)
  }
  const status = async () => (await call('GET', '/api/wechat/status')).json
  return { ctx, call, waitFor, status, storage, controller, tools, accounts, service }
}

const atEvent = (id: string, overrides: Record<string, unknown> = {}) => ({
  id, ts: 1700000000, roomId: 'r1@chatroom', senderWxid: 'wxid_sender', senderName: '张三',
  type: 'text', text: '你好', atList: ['wxid_bot'], isAtSelf: true, ...overrides,
})

describe('T2 kill switch', () => {
  it('boots stopped: no polling, tools refused', async () => {
    const h = await boot(mockService())
    const { service, tools } = h
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(service.eventCalls).toBe(0)
    expect((await h.status()).phase).toBe('stopped')
    await expect(tools.tools.get('wechat_send_group_message')!.execute({ room_id: 'r1@chatroom', text: 'x' } as never)).rejects.toThrow('disabled')
  })
  it('the master switch starts and stops the bridge and kills the service side', async () => {
    const service = mockService()
    const h = await boot(service)
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.call('POST', '/api/wechat/config', { enabled: true })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    expect((await h.status()).phase).toBe('running')
    await h.call('POST', '/api/wechat/config', { enabled: false })
    await h.waitFor('the service kill', () => service.killed.includes(true))
    expect((await h.status()).phase).toBe('stopped')
    await expect(h.tools.tools.get('wechat_send_group_message')!.execute({ room_id: 'r1@chatroom', text: 'x' } as never)).rejects.toThrow('disabled')
  })
  it('the emergency kill route stops the loop and sets the service switch', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    await h.call('POST', '/api/wechat/kill', { enabled: true })
    expect(service.killed).toContain(true)
    await h.waitFor('stopped', async () => (await h.status()).phase === 'stopped')
  })
})

describe('T3 version pin wiring', () => {
  it('refuses bridging on a mismatched WeChat version and never polls events', async () => {
    const service = mockService()
    service.status.wechatVersion = '4.0.0'
    const h = await boot(service, { enabled: true })
    await h.waitFor('version-mismatch', async () => (await h.status()).phase === 'version-mismatch')
    expect(service.eventCalls).toBe(0)
    const status = await h.status()
    expect(String(status.reason)).toContain('3.9.12.51')
  })
})

describe('T6 credentials and cleanup', () => {
  it('never echoes the token over the config route', async () => {
    const h = await boot(mockService())
    const config = await h.call('GET', '/api/wechat/config')
    expect(JSON.stringify(config.json)).not.toContain(TOKEN)
    expect(config.json.tokenSet).toBe(true)
    const saved = await h.call('POST', '/api/wechat/config', { endpoint: 'http://127.0.0.1:9999' })
    expect(JSON.stringify(saved.json)).not.toContain(TOKEN)
  })
  it('purge removes every durable record but keeps group sessions', async () => {
    const h = await boot(mockService())
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    expect(h.storage.domain.tables.groups.size).toBe(1)
    await h.call('POST', '/api/wechat/purge')
    expect(h.storage.domain.tables.groups.size).toBe(0)
    expect(h.storage.domain.tables.messages.size).toBe(0)
    expect(h.storage.domain.tables.state.size).toBe(0)
  })
  it('dispose sets the service kill switch best-effort', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    await h.ctx.fiber.dispose()
    cleanup.pop()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(service.killed).toContain(true)
  })
})

describe('T8 tool contracts', () => {
  it('registers the six disclosed wechat_ tools and the account', async () => {
    const h = await boot(mockService())
    expect([...h.tools.tools.keys()].sort()).toEqual([
      'wechat_bind_group_agent', 'wechat_get_login_status', 'wechat_list_contacts', 'wechat_list_groups', 'wechat_read_group_messages', 'wechat_send_group_message',
    ])
    for (const [name, tool] of h.tools.tools) {
      expect(tool.group, name).toBe('wechat')
      expect(tool.disclosure, name).toEqual({ default: 'hidden', unlockBy: ['skill:wechat'] })
    }
    const sendTool = h.tools.tools.get('wechat_send_group_message')!
    const properties = (sendTool.parameters as { properties?: Record<string, { type?: string }> }).properties
    expect(properties?.at_wxids?.type).toBe('array')
    expect(properties?.at_all?.type).toBe('boolean')
    expect(properties?.quote_msg_id?.type).toBe('string')
    expect(properties?.quote_text?.type).toBe('string')
    expect(sendTool.description).toContain('at_all')
    expect(sendTool.description).toContain('quote_msg_id')
    expect(h.accounts.registrations.some(entry => entry.packageName === '@sparkelf/dsh-wechat')).toBe(true)
    const status = await h.tools.tools.get('wechat_get_login_status')!.execute({} as never) as { status: { phase: string } }
    expect(status.status.phase).toBe('stopped')
    await expect(h.tools.tools.get('wechat_read_group_messages')!.execute({ room_id: 'unknown@chatroom' } as never)).rejects.toThrow('whitelist')
  })
  it('binds a missing bridge room to an agent and adds it to the whitelist', async () => {
    const h = await boot(mockService())
    const bind = h.tools.tools.get('wechat_bind_group_agent')!
    const result = await bind.execute({ room_id: 'r1@chatroom', agent_id: ' bot-g ' } as never) as {
      ok: boolean
      added: boolean
      group: Record<string, unknown>
    }
    expect(result).toMatchObject({
      ok: true,
      added: true,
      group: { roomId: 'r1@chatroom', name: '测试群', agentId: 'bot-g', enabled: true, sessionId: '' },
    })
    expect(h.storage.domain.tables.groups.get('r1@chatroom')).toMatchObject({
      roomId: 'r1@chatroom', name: '测试群', agentId: 'bot-g', enabled: true,
    })
  })
  it('accepts a room the bridge did not report only with an explicit name', async () => {
    const h = await boot(mockService())
    const bind = h.tools.tools.get('wechat_bind_group_agent')!
    const added = await bind.execute({ room_id: 'wxid_unreported', agent_id: 'bot-g', name: '王五' } as never) as {
      added: boolean
      group: Record<string, unknown>
    }
    expect(added).toMatchObject({ added: true, group: { roomId: 'wxid_unreported', name: '王五', agentId: 'bot-g' } })
    await expect(bind.execute({ room_id: 'unknown@chatroom', agent_id: 'bot-g' } as never))
      .rejects.toThrow('pass name to add it explicitly')
    await expect(bind.execute({ room_id: 'wxid_unknown', agent_id: 'bot-g' } as never))
      .rejects.toThrow('reported neither a group nor a contact')
    await expect(bind.execute({ room_id: 'unknown@chatroom', agent_id: 'bot-g', add_if_missing: false } as never))
      .rejects.toThrow('wechat: room is not in the whitelist')
  })
  it('binds a personal wxid without a name by resolving it from the bridge contacts', async () => {
    const h = await boot(mockService())
    const bind = h.tools.tools.get('wechat_bind_group_agent')!
    const result = await bind.execute({ room_id: 'wxid_friend', agent_id: ' bot-f ' } as never) as {
      ok: boolean
      added: boolean
      group: Record<string, unknown>
    }
    expect(result).toMatchObject({
      ok: true,
      added: true,
      group: { roomId: 'wxid_friend', name: '张三', agentId: 'bot-f', enabled: true, sessionId: '' },
    })
    expect(h.storage.domain.tables.groups.get('wxid_friend')).toMatchObject({
      roomId: 'wxid_friend', name: '张三', agentId: 'bot-f', enabled: true,
    })
  })
  it('clears the session binding only when the bound agent changes and preserves room fields', async () => {
    const h = await boot(mockService())
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群', agentId: 'bot-a' })
    const existing = h.storage.domain.tables.groups.get('r1@chatroom') as GroupRecord
    h.storage.domain.tables.groups.set('r1@chatroom', { ...existing, sessionId: 'sess-1' })
    const bind = h.tools.tools.get('wechat_bind_group_agent')!
    const same = await bind.execute({ room_id: 'r1@chatroom', agent_id: 'bot-a' } as never) as { added: boolean; group: Record<string, unknown> }
    expect(same.added).toBe(false)
    expect(h.storage.domain.tables.groups.get('r1@chatroom')).toMatchObject({
      sessionId: 'sess-1', agentId: 'bot-a', name: '测试群', enabled: true,
    })
    const changed = await bind.execute({ room_id: 'r1@chatroom', agent_id: 'bot-b', enable: false } as never) as {
      group: Record<string, unknown>
    }
    expect(changed.group).toMatchObject({ roomId: 'r1@chatroom', name: '测试群', agentId: 'bot-b', enabled: false, sessionId: '' })
  })
  it('clears the per-room override with an empty agent id and validates the room id', async () => {
    const h = await boot(mockService())
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群', agentId: 'bot-a' })
    const bind = h.tools.tools.get('wechat_bind_group_agent')!
    const cleared = await bind.execute({ room_id: 'r1@chatroom', agent_id: '  ' } as never) as {
      group: Record<string, unknown>
    }
    expect(cleared.group.agentId).toBe('')
    await expect(bind.execute({ room_id: '  ', agent_id: 'bot-a' } as never))
      .rejects.toThrow('wechat: roomId is required (a group …@chatroom or one-to-one wxid)')
  })
  it('list_groups merges the service list with whitelist state', async () => {
    const h = await boot(mockService())
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    const result = await h.tools.tools.get('wechat_list_groups')!.execute({} as never) as { groups: Array<{ roomId: string; whitelisted: boolean }> }
    expect(result.groups[0]).toMatchObject({ roomId: 'r1@chatroom', whitelisted: true })
  })
  it('list_contacts merges the service contacts with whitelist state and filters by query', async () => {
    const h = await boot(mockService())
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'wxid_friend', name: '张三', agentId: 'bot-f' })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    const listContacts = h.tools.tools.get('wechat_list_contacts')!
    const result = await listContacts.execute({} as never) as {
      contacts: Array<{ wxid: string; name: string; whitelisted: boolean; enabled: boolean; agentId: string; sessionId: string }>
    }
    expect(result.contacts).toEqual([
      { wxid: 'wxid_friend', name: '张三', whitelisted: true, enabled: true, agentId: 'bot-f', sessionId: '' },
      { wxid: 'wxid_other', name: '李四', whitelisted: false, enabled: false, agentId: '', sessionId: '' },
    ])
    const filtered = await listContacts.execute({ query: 'friend' } as never) as { contacts: Array<{ wxid: string }> }
    expect(filtered.contacts.map(contact => contact.wxid)).toEqual(['wxid_friend'])
    const byName = await listContacts.execute({ query: '李' } as never) as { contacts: Array<{ wxid: string }> }
    expect(byName.contacts.map(contact => contact.wxid)).toEqual(['wxid_other'])
  })
  it('uses a whitelisted personal wxid as room_id for send and read', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true, sendMinIntervalMs: 0, sendJitterMs: 0 })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'wxid_friend', name: '张三' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    const result = await h.tools.tools.get('wechat_send_group_message')!.execute({
      room_id: 'wxid_friend', text: '私聊你好',
    } as never)
    expect(result).toEqual({ ok: true, msg_id: 'out-1' })
    expect(service.sent[0]).toEqual({ roomId: 'wxid_friend', text: '私聊你好' })
    const cached = await h.tools.tools.get('wechat_read_group_messages')!.execute({
      room_id: 'wxid_friend',
    } as never) as { messages: Array<{ roomId: string; text: string }> }
    expect(cached.messages).toHaveLength(1)
    expect(cached.messages[0]).toMatchObject({ roomId: 'wxid_friend', text: '私聊你好' })
  })
  it('passes at_wxids including @all through unchanged', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    const result = await h.tools.tools.get('wechat_send_group_message')!.execute({
      room_id: 'r1@chatroom', text: 'hi', at_wxids: ['@all', 'wxid_a'],
    } as never)
    expect(result).toEqual({ ok: true, msg_id: 'out-1' })
    expect(service.sent[0]).toEqual({ roomId: 'r1@chatroom', text: 'hi', atWxids: ['@all', 'wxid_a'] })
  })
  it('supports multiple wxids and the at_all shorthand', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    await h.tools.tools.get('wechat_send_group_message')!.execute({
      room_id: 'r1@chatroom', text: 'hi all', at_wxids: ['wxid_a', 'wxid_b'], at_all: true,
    } as never)
    expect(service.sent[0]).toEqual({
      roomId: 'r1@chatroom', text: 'hi all', atWxids: ['wxid_a', 'wxid_b', '@all'],
    })
  })
  it('passes the optional quote target through to the bridge', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    const result = await h.tools.tools.get('wechat_send_group_message')!.execute({
      room_id: 'r1@chatroom', text: '引用回复', quote_msg_id: ' 757283427021768634 ',
    } as never)
    expect(result).toEqual({ ok: true, msg_id: 'out-1' })
    expect(service.sent[0]).toEqual({
      roomId: 'r1@chatroom', text: '引用回复', quote: { svrid: '757283427021768634' },
    })
  })
})

describe('T1 end-to-end inbound loop', () => {
  it('admits a whitelisted @ message, creates the group session, and sends the reply', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    service.events.push(atEvent('m1'))
    await h.waitFor('the reply send', () => service.sent.length > 0)
    expect(service.sent[0]).toEqual({ roomId: 'r1@chatroom', text: '群回复', atWxids: ['wxid_sender'] })
    expect(h.controller.created.length).toBe(1)
    expect(h.controller.followups[0].text).toBe('[微信群 测试群] 张三: 你好')
    const cached = await h.call('GET', '/api/wechat/messages?room_id=r1@chatroom')
    expect((cached.json.messages as StoredMessage[]).map(message => message.direction)).toEqual(['in', 'out'])
    const groups = await h.call('GET', '/api/wechat/groups')
    expect((groups.json.groups as Array<GroupRecord & { sessionId: string }>)[0].sessionId).toBe('sess-1')
  })
  it('ignores a non-whitelisted group and a message without an @', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    service.events.push(atEvent('m1', { roomId: 'other@chatroom' }), atEvent('m2', { isAtSelf: false, atList: [] }))
    await new Promise(resolve => setTimeout(resolve, 120))
    expect(service.sent.length).toBe(0)
    expect(h.controller.followups.length).toBe(0)
  })
  it('does not redeliver after a cursor resume (dedup across polls)', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    service.events.push(atEvent('m1'))
    await h.waitFor('the reply send', () => service.sent.length > 0)
    // Re-queue the same id: the cursor already passed it, and dedup guards replays.
    service.events.push(atEvent('m1'))
    await new Promise(resolve => setTimeout(resolve, 120))
    expect(service.sent.length).toBe(1)
  })
  it('binds the configured agent id to the new group session', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true, sessionAgentId: 'bot-a' })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    service.events.push(atEvent('m1'))
    await h.waitFor('the reply send', () => service.sent.length > 0)
    expect(h.controller.created[0]).toEqual({ agentId: 'bot-a', agentPreset: 'bot-a' })
  })
  it('delivers a parsed appmsg title with its quote and caches revoke notices', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    service.events.push(atEvent('a1', {
      type: 'appmsg',
      text: '<msg><appmsg><title>引用回复</title><refermsg><content>原消息</content><svrid>99</svrid></refermsg></appmsg></msg>',
    }))
    await h.waitFor('the reply send', () => service.sent.length > 0)
    expect(h.controller.followups[0].text).toBe('[微信群 测试群] 张三: 引用回复\n[引用] 原消息')
    service.events.push(atEvent('rv1', {
      type: 'sysmsg',
      text: '<sysmsg type="revokemsg"><revokemsg><replacemsg><![CDATA["张三" 撤回了一条消息]]></replacemsg></revokemsg></sysmsg>',
    }))
    await h.waitFor('the revoke cache', async () => {
      const cached = await h.call('GET', '/api/wechat/messages?room_id=r1@chatroom')
      return (cached.json.messages as StoredMessage[]).some(message => message.type === 'revoke')
    })
    expect(service.sent.length).toBe(1)
  })
  it('delivers appmsg description and URL lines from the XML payload', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    service.events.push(atEvent('a2', {
      type: 'appmsg',
      text: '<msg><appmsg><title>文章标题</title><des>文章摘要</des><url>https://example.com/a</url><type>5</type></appmsg></msg>',
    }))
    await h.waitFor('the reply send', () => service.sent.length > 0)
    expect(h.controller.followups[0].text).toBe('[微信群 测试群] 张三: 文章标题\n文章摘要\nhttps://example.com/a')
  })
  it('reports a small health summary', async () => {
    const service = mockService()
    const h = await boot(service)
    const stopped = await h.call('GET', '/api/wechat/health')
    expect(stopped.json).toMatchObject({ ok: false, phase: 'stopped', enabled: false, loggedIn: false, serviceAvailable: false })
    await h.call('POST', '/api/wechat/config', { enabled: true })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    const running = await h.call('GET', '/api/wechat/health')
    expect(running.json).toMatchObject({ ok: true, phase: 'running', enabled: true, loggedIn: true, serviceAvailable: true })
  })
  it('stores and preserves the per-group agent id in the whitelist', async () => {
    const h = await boot(mockService())
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群', agentId: 'bot-g' })
    expect([...h.storage.domain.tables.groups.values()][0]).toMatchObject({ agentId: 'bot-g' })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom' })
    expect([...h.storage.domain.tables.groups.values()][0]).toMatchObject({ agentId: 'bot-g' })
  })
  it('resets a room session binding and creates a fresh session on the next message', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true, sendMinIntervalMs: 0, sendJitterMs: 0 })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群', agentId: 'bot-a' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    service.events.push(atEvent('m1'))
    await h.waitFor('the reply send', () => service.sent.length > 0)
    expect(h.controller.created.length).toBe(1)
    expect(h.storage.domain.tables.groups.get('r1@chatroom')).toMatchObject({ sessionId: 'sess-1', agentId: 'bot-a' })

    const reset = await h.call('POST', '/api/wechat/whitelist', { action: 'reset', roomId: 'r1@chatroom' })
    expect(reset.status).toBe(200)
    expect(h.storage.domain.tables.groups.get('r1@chatroom')).toMatchObject({
      sessionId: '', agentId: 'bot-a', enabled: true, name: '测试群',
    })
    const cleared = await h.call('GET', '/api/wechat/groups')
    expect((cleared.json.groups as Array<{ sessionId: string }>)[0].sessionId).toBe('')

    service.events.push(atEvent('m2', { text: '再来' }))
    await h.waitFor('the second reply', () => service.sent.length > 1)
    expect(h.controller.created.length).toBe(2)
    expect(h.controller.created[1]).toEqual({ agentId: 'bot-a', agentPreset: 'bot-a' })
    const groups = await h.call('GET', '/api/wechat/groups')
    expect((groups.json.groups as Array<{ sessionId: string; agentId: string }>)[0]).toMatchObject({
      sessionId: 'sess-2', agentId: 'bot-a',
    })
  })
  it('changes a per-room agent id and drops the stale session binding only when it changes', async () => {
    const service = mockService()
    const h = await boot(service, { enabled: true, sessionAgentId: 'bot-default', sendMinIntervalMs: 0, sendJitterMs: 0 })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    service.events.push(atEvent('m1'))
    await h.waitFor('the reply send', () => service.sent.length > 0)
    expect(h.controller.created[0]).toEqual({ agentId: 'bot-default', agentPreset: 'bot-default' })

    // Saving the same effective room agent (still empty, inherited from config) keeps the binding.
    const unchanged = await h.call('POST', '/api/wechat/whitelist', { action: 'setAgent', roomId: 'r1@chatroom', agentId: '  ' })
    expect(unchanged.status).toBe(200)
    expect(h.storage.domain.tables.groups.get('r1@chatroom')).toMatchObject({ agentId: '', sessionId: 'sess-1' })

    const changed = await h.call('POST', '/api/wechat/whitelist', { action: 'setAgent', roomId: 'r1@chatroom', agentId: 'bot-room' })
    expect(changed.status).toBe(200)
    expect(h.storage.domain.tables.groups.get('r1@chatroom')).toMatchObject({ agentId: 'bot-room', sessionId: '' })

    service.events.push(atEvent('m2'))
    await h.waitFor('the second reply', () => service.sent.length > 1)
    expect(h.controller.created[1]).toEqual({ agentId: 'bot-room', agentPreset: 'bot-room' })
  })
  it('rejects whitelist changes for unknown rooms and missing agent ids', async () => {
    const h = await boot(mockService())
    const unknown = await h.call('POST', '/api/wechat/whitelist', { action: 'reset', roomId: 'unknown@chatroom' })
    expect(unknown.status).toBe(400)
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    const missing = await h.call('POST', '/api/wechat/whitelist', { action: 'setAgent', roomId: 'r1@chatroom' })
    expect(missing.status).toBe(400)
  })
  it('whitelists a personal wxid for one-to-one chats', async () => {
    const h = await boot(mockService())
    const added = await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'wxid_friend', name: '张三' })
    expect(added.json.ok).toBe(true)
    const groups = await h.call('GET', '/api/wechat/groups')
    const rows = groups.json.groups as Array<{ roomId: string; name: string; whitelisted: boolean; enabled: boolean }>
    expect(rows.find(row => row.roomId === 'wxid_friend')).toMatchObject({ name: '张三', whitelisted: true, enabled: true })
  })
})

describe('operation audit', () => {
  it('writes no audit file while auditLog keeps its default false', async () => {
    const path = join(await auditDir(), 'wechat-audit.jsonl')
    const service = mockService()
    const h = await boot(service, { auditLogPath: path, enabled: true })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    await h.tools.tools.get('wechat_send_group_message')!.execute({ room_id: 'r1@chatroom', text: 'hi' } as never)
    await h.call('POST', '/api/wechat/config', { atSender: false })
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(existsSync(path)).toBe(false)
  })

  it('appends JSONL lines with action fields when enabled', async () => {
    const path = join(await auditDir(), 'wechat-audit.jsonl')
    const service = mockService()
    const h = await boot(service, {
      auditLog: true, auditLogPath: path, enabled: true, sessionAgentId: 'bot-a', sendMinIntervalMs: 0, sendJitterMs: 0,
    })
    await h.call('POST', '/api/wechat/whitelist', { action: 'add', roomId: 'r1@chatroom', name: '测试群' })
    await h.waitFor('the bridge to run', () => service.eventCalls > 0)
    const longText = 'x'.repeat(250)
    const result = await h.tools.tools.get('wechat_send_group_message')!.execute({
      room_id: 'r1@chatroom', text: longText, at_wxids: ['wxid_a'], at_all: true,
    } as never)
    expect(result).toEqual({ ok: true, msg_id: 'out-1' })
    service.events.push(atEvent('m1'))
    await h.waitFor('the reply send', () => service.sent.length > 1)
    await h.call('POST', '/api/wechat/config', { atSender: false })
    await h.waitFor('the audit lines', async () => (await readAuditLines(path)).length >= 5)

    const lines = await readAuditLines(path)
    const sendLines = lines.filter(line => line.action === 'send')
    expect(sendLines).toHaveLength(2)
    expect(sendLines[0]).toMatchObject({
      action: 'send', roomId: 'r1@chatroom', agentId: 'bot-a', text: 'x'.repeat(200),
      atWxids: ['wxid_a', '@all'], ok: true, msgId: 'out-1',
    })
    expect(Number.isNaN(Date.parse(String(sendLines[0]!.time)))).toBe(false)
    expect(sendLines[1]).toMatchObject({
      action: 'send', roomId: 'r1@chatroom', agentId: 'bot-a', text: '群回复',
      atWxids: ['wxid_sender'], ok: true, msgId: 'out-2',
    })
    expect(lines.find(line => line.action === 'whitelist.add')).toMatchObject({ roomId: 'r1@chatroom', ok: true })
    expect(lines.find(line => line.action === 'inbound')).toMatchObject({
      roomId: 'r1@chatroom', agentId: 'bot-a', text: '你好', ok: true, msgId: 'm1',
    })
    expect(lines.find(line => line.action === 'config.update')).toMatchObject({ ok: true, fields: ['atSender'] })
    expect(JSON.stringify(lines)).not.toContain(TOKEN)
  })

  it('records a refused send with ok=false and the error message', async () => {
    const path = join(await auditDir(), 'wechat-audit.jsonl')
    const h = await boot(mockService(), { auditLog: true, auditLogPath: path, enabled: false })
    await expect(h.tools.tools.get('wechat_send_group_message')!.execute({ room_id: 'r1@chatroom', text: 'blocked' } as never))
      .rejects.toThrow('disabled')
    await h.waitFor('the failed audit line', async () => (await readAuditLines(path)).length >= 1)
    const [line] = await readAuditLines(path)
    expect(line).toMatchObject({ action: 'send', roomId: 'r1@chatroom', text: 'blocked', ok: false })
    expect(String(line!.error)).toContain('disabled')
  })
})
