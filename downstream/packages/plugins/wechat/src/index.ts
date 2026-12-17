/**
 * WeChat connector plugin: dials OUT to the Windows-side WeChatFerry bridge
 * service, admits @-mentions from whitelisted groups into one persistent DSH
 * session per group, and sends the turn's reply back to the group. The master
 * switch defaults off, the whitelist defaults empty (deny all), and the version
 * pin refuses bridging on a mismatched WeChat/WeChatFerry pair.
 * @module @sparkelf/dsh-wechat
 */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-client-ui-connector-account'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type SettingsForms from '@deepseek-ai/dsh-settings'
import { WeChatServiceClient, ServiceError } from './service-client.ts'
import { wechatSkillProvider } from './skill.ts'
import { admitEvent, checkVersionPin, nextBackoffMs, normalizeInboundEvent, RateLimiter, resolveAtWxids, resolveQuoteTarget, type ContactInfo, type GroupInfo, type ServiceStatus } from './protocol.ts'
import { BridgeRouter, resolveRoomAgentId, type RouterSessionFace } from './router.ts'
import { DomainStore, wechatDomain, type GroupRecord } from './storage.ts'
import { WechatAccount, COPY, NOTICES, present, type WechatAccountState } from './account.ts'
import { AuditLogger, type AuditAction } from './audit.ts'

const PACKAGE_NAME = '@sparkelf/dsh-wechat'
/** The profile entry id the settings service addresses this plugin's config by. */
export const WECHAT_SETTINGS_NAMESPACE = 'wechat'
const MAX_BODY_BYTES = 64 * 1024

/**
 * Plugin row config. Every user-editable field is volatile: the settings form
 * writes it without remounting the plugin, and `current()` resolves the live
 * references for one operation.
 */
export interface WechatConfig {
  /** The Windows bridge service base URL, e.g. http://172.28.16.1:8765. */
  endpoint: Volatile<string>
  /** The shared bearer token the service printed on first start; never echoed. */
  token: Volatile<string>
  /** The master kill switch; off stops polling, sending, and the tools. */
  enabled: Volatile<boolean>
  /** The transport fallback expectation: off (WeChatFerry) or wxauto (manual runbook). */
  fallback: Volatile<string>
  pinnedWechatVersion: Volatile<string>
  pinnedWcfVersion: Volatile<string>
  pollTimeoutMs: Volatile<number>
  replyTimeoutMs: Volatile<number>
  sendMinIntervalMs: Volatile<number>
  sendJitterMs: Volatile<number>
  /** Whether group replies @ the sender. */
  atSender: Volatile<boolean>
  /** Default working directory for new group sessions; empty uses the deployment default. */
  sessionCwd: Volatile<string>
  /** Default bot/agent id for new group sessions; empty falls back to the legacy preset path. */
  sessionAgentId: Volatile<string>
  /** Default agent preset for new group sessions; empty uses the deployment default. */
  sessionPreset: Volatile<string>
  messageCachePerRoom: Volatile<number>
  /** Append one JSONL line per connector operation; off by default. */
  auditLog: Volatile<boolean>
  /** Audit JSONL path; empty uses `$DSH_HOME/wechat-audit.jsonl`. */
  auditLogPath: Volatile<string>
}

/** One resolved snapshot of the config, read live per operation. */
export interface ResolvedWechatConfig {
  endpoint: string
  token: string
  enabled: boolean
  fallback: string
  pinnedWechatVersion: string
  pinnedWcfVersion: string
  pollTimeoutMs: number
  replyTimeoutMs: number
  sendMinIntervalMs: number
  sendJitterMs: number
  atSender: boolean
  sessionCwd: string
  sessionAgentId: string
  sessionPreset: string
  messageCachePerRoom: number
  auditLog: boolean
  auditLogPath: string
}

/** Schema for the settings section; secrets render masked, editable fields are volatile. */
export const Config = z.object({
  endpoint: z.string().default('').volatile(),
  token: z.string().role('secret').default('').volatile(),
  enabled: z.boolean().default(false).volatile(),
  fallback: z.string().default('off').volatile(),
  pinnedWechatVersion: z.string().default('3.9.12.51').volatile(),
  pinnedWcfVersion: z.string().default('39.5.2').volatile(),
  pollTimeoutMs: z.number().step(1).min(5000).max(60000).default(25000).volatile(),
  replyTimeoutMs: z.number().step(1).min(10000).max(1800000).default(300000).volatile(),
  sendMinIntervalMs: z.number().step(1).min(0).max(60000).default(3000).volatile(),
  sendJitterMs: z.number().step(1).min(0).max(30000).default(1500).volatile(),
  atSender: z.boolean().default(true).volatile(),
  sessionCwd: z.string().default('').volatile(),
  sessionAgentId: z.string().default('').volatile(),
  sessionPreset: z.string().default('').volatile(),
  messageCachePerRoom: z.number().step(1).min(10).max(2000).default(200).volatile(),
  auditLog: z.boolean().default(false).volatile(),
  auditLogPath: z.string().default('').volatile(),
})

/** Cordis assembly must provide WebServer before the plugin registers its routes. */
export const inject = ['webServer']

/** The bridge state machine phase the account and the connect page render. */
type BridgePhase = WechatAccountState['phase']

/** Structural session-controller face (proactive precedent; no private imports). */
interface SessionControllerFace {
  create(request: { sessionId?: string; cwd?: string; agentId?: string; agentPreset?: string }): Promise<{ sessionId: string }>
  resolveAgent(sessionId: string): Promise<{ agent?: { status?: string; followup(message: unknown): void; session?: unknown }; error?: unknown }>
}

/** Structural agents face. */
interface AgentsFace {
  withoutInitiator<T>(operation: () => T): T
}

/** Structural sessions face. */
interface SessionsFace {
  flush(session: unknown): Promise<boolean>
}

/** The webServer face the plugin registers its routes on. */
interface WebServerFace {
  register(route: {
    kind: 'prefix'
    path: string
    handler: (req: NodeRequest, res: NodeResponse) => void
  }): () => void
}

/** The node-style request the webServer handler receives. */
interface NodeRequest {
  method?: string
  url?: string
  headers?: Record<string, string | string[] | undefined>
  on(event: 'data', listener: (chunk: Buffer | string) => void): void
  on(event: 'end', listener: () => void): void
  on(event: 'error', listener: (error: Error) => void): void
}

/** The node-style response the webServer handler writes. */
interface NodeResponse {
  writeHead(status: number, headers?: Record<string, string>): void
  end(body?: string): void
}

/** Read one bounded JSON request body. */
function readBody(req: NodeRequest): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk) => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      size += buffer.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('wechat: request body too large'))
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        const parsed: unknown = text === '' ? {} : JSON.parse(text)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          reject(new Error('wechat: body must be a JSON object'))
          return
        }
        resolve(parsed as Record<string, unknown>)
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
    req.on('error', reject)
  })
}

/** Write one JSON response with no-store caching. */
function sendJson(res: NodeResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

export function apply(ctx: Context, config: WechatConfig): void {
  /** Runtime overrides for compositions without the settings service. */
  const overrides: Partial<ResolvedWechatConfig> = {}
  const resolved = (): ResolvedWechatConfig => ({
    endpoint: config.endpoint.get(),
    token: config.token.get(),
    enabled: config.enabled.get(),
    fallback: config.fallback.get(),
    pinnedWechatVersion: config.pinnedWechatVersion.get(),
    pinnedWcfVersion: config.pinnedWcfVersion.get(),
    pollTimeoutMs: config.pollTimeoutMs.get(),
    replyTimeoutMs: config.replyTimeoutMs.get(),
    sendMinIntervalMs: config.sendMinIntervalMs.get(),
    sendJitterMs: config.sendJitterMs.get(),
    atSender: config.atSender.get(),
    sessionCwd: config.sessionCwd.get(),
    sessionAgentId: config.sessionAgentId.get(),
    sessionPreset: config.sessionPreset.get(),
    messageCachePerRoom: config.messageCachePerRoom.get(),
    auditLog: config.auditLog.get(),
    auditLogPath: config.auditLogPath.get(),
  })
  const current = (): ResolvedWechatConfig => ({ ...resolved(), ...overrides })
  const log = ctx.logger
  const audit = new AuditLogger({
    enabled: () => current().auditLog,
    path: () => current().auditLogPath,
    onError: error => { log.warn('wechat-bridge: audit write failed', error) },
  })

  const state = {
    phase: 'stopped' as BridgePhase,
    reason: '',
    status: undefined as ServiceStatus | undefined,
    serviceGroups: [] as GroupInfo[],
  }
  const listeners = new Set<() => void>()
  const notify = (): void => { for (const listener of listeners) listener() }
  const setPhase = (phase: BridgePhase, reason = ''): void => {
    if (state.phase === phase && state.reason === reason) return
    state.phase = phase
    state.reason = reason
    notify()
  }

  const client = new WeChatServiceClient({
    baseUrl: () => current().endpoint,
    token: () => current().token,
  })
  const limiter = new RateLimiter(config.sendMinIntervalMs.get(), config.sendJitterMs.get())

  let store: DomainStore | undefined
  let router: BridgeRouter | undefined
  let disposed = false
  let loopGeneration = 0
  let loopAbort: AbortController | undefined
  let loopRunning = false

  const getSessionsFace = (): RouterSessionFace | undefined => {
    const controller = ctx.get('sessionController') as SessionControllerFace | undefined
    const agents = ctx.get('agents') as AgentsFace | undefined
    const sessions = ctx.get('sessions') as SessionsFace | undefined
    if (controller === undefined || agents === undefined || sessions === undefined) return undefined
    return {
      withoutInitiator: operation => agents.withoutInitiator(operation),
      resolveAgent: sessionId => controller.resolveAgent(sessionId),
      create: request => controller.create(request),
      flush: session => sessions.flush(session),
    }
  }

  const feed = {
    onSessionEvent: (listener: (session: { id?: unknown }, event: { type?: unknown; data?: unknown }) => void): (() => void) =>
      ctx.on('session/event', listener as (...args: never[]) => void),
  }

  const enabledWhitelist = (): Set<string> =>
    new Set((store?.listGroups() ?? []).filter(group => group.enabled).map(group => group.roomId))

  const healthSummary = (): Record<string, string | number | boolean> => {
    const status = state.status
    return {
      ok: state.phase === 'running' && current().enabled,
      phase: state.phase,
      enabled: current().enabled,
      serviceAvailable: status !== undefined,
      loggedIn: status?.loggedIn ?? false,
      mode: status?.mode ?? '',
      groupCount: enabledWhitelist().size,
      reason: state.reason,
    }
  }

  const accountState = (): WechatAccountState => ({
    phase: state.phase,
    endpoint: current().endpoint,
    enabled: current().enabled,
    nickname: state.status?.nickname ?? '',
    wxid: state.status?.wxid ?? '',
    wechatVersion: state.status?.wechatVersion ?? '',
    wcfVersion: state.status?.wcfVersion ?? '',
    mode: state.status?.mode ?? 'wcf',
    groupCount: (store?.listGroups() ?? []).filter(group => group.enabled).length,
    reason: state.reason,
  })

  /** One long-poll iteration sequence; restarts on config changes, stops on dispose. */
  const runLoop = async (generation: number): Promise<void> => {
    let attempt = 0
    const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))
    while (!disposed && generation === loopGeneration && current().enabled && current().endpoint !== '') {
      const signal = loopAbort?.signal
      try {
        const status = await client.status(signal)
        if (disposed || generation !== loopGeneration) return
        state.status = status
        if (status.mode === 'wcf') {
          const pin = checkVersionPin(status, {
            wechatVersion: current().pinnedWechatVersion,
            wcfVersion: current().pinnedWcfVersion,
          })
          if (!pin.ok) {
            setPhase('version-mismatch', pin.reason ?? '')
            await sleep(nextBackoffMs(attempt++))
            continue
          }
        }
        if (status.killSwitch) {
          setPhase('stopped', 'service kill switch engaged')
          await sleep(5000)
          continue
        }
        if (!status.loggedIn) {
          setPhase('logged-out')
          await sleep(5000)
          continue
        }
        const sessionsFace = getSessionsFace()
        if (sessionsFace === undefined || store === undefined) {
          setPhase('failed', 'session services or storage unavailable in this composition')
          await sleep(nextBackoffMs(attempt++))
          continue
        }
        router ??= new BridgeRouter({
          sessions: sessionsFace,
          store,
          feed,
          limiter,
          send: request => client.send(request),
          audit: entry => { audit.record(entry) },
          config: () => ({
            replyTimeoutMs: current().replyTimeoutMs,
            atSender: current().atSender,
            sessionCwd: current().sessionCwd,
            sessionAgentId: current().sessionAgentId,
            sessionPreset: current().sessionPreset,
            sendMinIntervalMs: current().sendMinIntervalMs,
            sendJitterMs: current().sendJitterMs,
          }),
          logger: log,
        })
        setPhase('running')
        attempt = 0
        const page = await client.pollEvents(store.getCursor(), current().pollTimeoutMs, signal)
        if (disposed || generation !== loopGeneration) return
        const rule = { enabled: current().enabled, selfWxid: status.wxid, whitelist: enabledWhitelist() }
        for (const raw of page.events) {
          const event = normalizeInboundEvent(raw)
          if (admitEvent(event, rule)) await router.handleEvent(event)
        }
        await store.setCursor(page.nextCursor)
      } catch (error) {
        if (disposed || generation !== loopGeneration) return
        const message = error instanceof Error ? error.message : String(error)
        setPhase('failed', message)
        log.warn('wechat-bridge: poll loop error', message)
        await sleep(nextBackoffMs(attempt++) + Math.floor(Math.random() * 1000))
      }
    }
    if (!disposed && generation === loopGeneration) {
      loopRunning = false
      setPhase('stopped')
    }
  }

  const startLoop = (): void => {
    if (disposed || !current().enabled || current().endpoint === '' || loopRunning) return
    loopRunning = true
    loopAbort = new AbortController()
    const generation = ++loopGeneration
    setPhase('connecting')
    void runLoop(generation)
  }

  const stopLoop = (): void => {
    loopGeneration += 1
    loopAbort?.abort()
    loopAbort = undefined
    loopRunning = false
    router?.dispose()
    router = undefined
    if (!disposed) setPhase('stopped')
  }

  /** Persist one config edit through the settings service when composed; runtime overrides otherwise. */
  const persistConfig = async (patch: Partial<ResolvedWechatConfig>): Promise<void> => {
    // The runtime effect is immediate: a kill-switch flip must not wait for a
    // settings reload. The settings write persists the same value for the next boot.
    Object.assign(overrides, patch)
    const settings = ctx.get('settings') as SettingsForms | undefined
    if (settings !== undefined) {
      try {
        await settings.mutate(WECHAT_SETTINGS_NAMESPACE, Object.entries(patch).map(([key, value]) => ({ op: 'set' as const, path: [key], value })))
      } catch (error) {
        log.warn('wechat-bridge: settings write failed; runtime value applied', error)
      }
    }
  }

  // A settled reload carries the persisted document; an override yields once the
  // assembled config caught up with it, and otherwise stays the runtime authority.
  ctx.on('app-boot/config-reload', () => {
    const assembled = resolved()
    for (const [key, value] of Object.entries(overrides)) {
      if (assembled[key as keyof ResolvedWechatConfig] === value) delete overrides[key as keyof ResolvedWechatConfig]
    }
  })

  const connectNow = (): void => {
    void persistConfig({ enabled: true }).then(() => { startLoop() })
  }

  const disconnectNow = (): void => {
    stopLoop()
    void persistConfig({ enabled: false })
    void client.kill(true).catch(() => { /* the service may be down; the plugin side is already stopped */ })
  }

  // ---- durable store ----
  ctx.inject(['storageDomain'], (scope) => {
    void (async () => {
      const storageDomain = (scope as Context & { storageDomain: { open(spec: typeof wechatDomain): Promise<Domain<typeof wechatDomain>> } }).storageDomain
      const domain = await storageDomain.open(wechatDomain)
      if (disposed) { await domain.close(); return }
      store = new DomainStore(domain, current().messageCachePerRoom)
      scope.effect(() => () => {
        store = undefined
        void domain.close()
      }, 'dsh-wechat: storage domain')
      startLoop()
    })().catch(error => { log.warn('wechat-bridge: storage domain open failed', error) })
  })

  // ---- connector account ----
  ctx.inject(['connectorAccounts'], (scope) => {
    const account = new WechatAccount({
      read: accountState,
      subscribe: (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
      connect: connectNow,
      disconnect: disconnectNow,
    })
    scope.effect(() => {
      const withdraw = scope.connectorAccounts.register({
        key: PACKAGE_NAME,
        packageName: PACKAGE_NAME,
        source: account,
        operations: [
          { kind: 'connect', notice: NOTICES.connect },
          { kind: 'disconnect', notice: NOTICES.disconnect },
        ],
        copy: COPY,
        present,
      })
      return () => { withdraw(); account.dispose() }
    }, 'dsh-wechat: connector account')
  })

  // ---- bundled skill registration ----
  ctx.inject(['skills'], (scope) => {
    const skills = (scope as unknown as { skills?: { registerProvider: (provider: () => unknown) => unknown } }).skills
    if (skills !== undefined) skills.registerProvider(() => wechatSkillProvider() as never)
  })

  // ---- model-facing tools ----
  ctx.inject(['tools'], (scope) => {
    const WECHAT_TOOL_DISCLOSURE = {
      group: 'wechat',
      disclosure: { default: 'hidden', unlockBy: ['skill:wechat'] },
    } as const
    const registerTool = (tool: ReturnType<typeof defineTool>): () => void => scope.tools.register({ ...tool, ...WECHAT_TOOL_DISCLOSURE })
    const requireRunning = (): void => {
      if (!current().enabled) throw new Error('wechat bridge is disabled (enabled=false); operation refused')
      if (state.phase !== 'running') throw new Error(`wechat bridge is not running (phase=${state.phase}${state.reason === '' ? '' : `: ${state.reason}`})`)
    }
    const registrations: Array<() => void> = []
    registrations.push(registerTool(defineTool({
      name: 'wechat_send_group_message',
      description: 'Send one text message to a whitelisted WeChat room (a group …@chatroom or a one-to-one personal wxid) through the Windows bridge service. In groups, optionally @ one member or several via at_wxids, or @all via at_all (or the @all entry in at_wxids). Optionally quote the latest message in the room via quote_msg_id (svrid) and/or quote_text; on the hook4 transport the target chat must be open in the WeChat client, the quote cannot be combined with at_wxids/at_all, and only the logged-in account\'s own latest message can be located. Refused while the bridge is disabled or not running. Rate-limited; use only for replies the user asked for.',
      parameters: {
        room_id: { type: 'string', required: true, description: 'The room id: a group id (…@chatroom) from wechat_list_groups or a personal wxid from wechat_list_contacts.' },
        text: { type: 'string', required: true, description: 'The message text.' },
        at_wxids: { type: 'array', items: { type: 'string' }, description: "Optional wxids to @-mention; pass several entries to @ multiple members. The '@all' entry is passed through to the bridge unchanged." },
        at_all: { type: 'boolean', description: "Optional shorthand to @all group members; equivalent to adding '@all' to at_wxids. Only works where the account and transport permit @all." },
        quote_msg_id: { type: 'string', description: 'Optional svrid (message id) of the latest message in the room to quote. On hook4 the target chat must be open and the message must be the latest, sent by the logged-in account; cannot be combined with at_wxids/at_all.' },
        quote_text: { type: 'string', description: 'Optional verbatim text guard for the latest message to quote; used when quote_msg_id is omitted.' },
      },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, msg_id: { type: 'string' } } },
        render: (_args: unknown, value: { ok: boolean }) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute(args: { room_id: string; text: string; at_wxids?: string[]; at_all?: boolean; quote_msg_id?: string; quote_text?: string }) {
        const atWxids = resolveAtWxids(args.at_wxids, args.at_all)
        const quote = resolveQuoteTarget(args.quote_msg_id, args.quote_text)
        const quoteFields = quote === undefined ? {} : { quote }
        let agentId = ''
        let recorded = false
        try {
          requireRunning()
          const group = store?.getGroup(args.room_id)
          if (group === undefined || !group.enabled) throw new Error('wechat: room is not in the enabled whitelist')
          agentId = resolveRoomAgentId(group, current())
          const wait = limiter.reserve()
          if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
          const result = await client.send({ roomId: args.room_id, text: args.text, ...atWxids.length === 0 ? {} : { atWxids }, ...quoteFields })
          const agentFields = agentId === '' ? {} : { agentId }
          audit.record({
            action: 'send', roomId: args.room_id, ...agentFields, text: args.text,
            ...atWxids.length === 0 ? {} : { atWxids },
            ...quoteFields,
            ok: result.ok,
            ...result.msgId === undefined ? {} : { msgId: result.msgId },
            ...result.ok ? {} : { error: result.error ?? 'send failed' },
          })
          recorded = true
          if (result.ok && store !== undefined) {
            await store.putMessage({
              key: `${args.room_id}:out:${result.msgId ?? String(Date.now())}`,
              roomId: args.room_id, msgId: result.msgId ?? '', ts: Math.floor(Date.now() / 1000),
              senderWxid: '', senderName: 'bot', text: args.text, direction: 'out', type: 'text',
            })
          }
          return { ok: result.ok, ...result.msgId === undefined ? {} : { msg_id: result.msgId } }
        } catch (error) {
          if (!recorded) {
            const agentFields = agentId === '' ? {} : { agentId }
            audit.record({
              action: 'send', roomId: args.room_id, ...agentFields, text: args.text,
              ...atWxids.length === 0 ? {} : { atWxids },
              ...quoteFields,
              ok: false, error: error instanceof Error ? error.message : String(error),
            })
          }
          throw error
        }
      },
    })))
    registrations.push(registerTool(defineTool({
      name: 'wechat_list_groups',
      description: 'List the WeChat group chats (…@chatroom) the bridge service can see, merged with the whitelist state (whitelisted/enabled/session binding). Personal chats are listed by wechat_list_contacts; call that when the user names a person rather than a group. Requires a configured endpoint and a logged-in account.',
      parameters: {},
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { groups: { type: 'array', required: true, items: { type: 'object', additionalProperties: true } } } },
        render: (_args: unknown, value: { groups: unknown[] }) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute(): Promise<{ groups: Array<Record<string, string | number | boolean>> }> {
        if (current().endpoint === '') throw new Error('wechat: endpoint is not configured')
        const groups = await client.groups()
        state.serviceGroups = groups
        return { groups: mergeGroups(groups, store?.listGroups() ?? []).map(row => ({ ...row })) }
      },
    })))
    registrations.push(registerTool(defineTool({
      name: 'wechat_list_contacts',
      description: 'List the personal WeChat contacts (wxids) the bridge service can see and that can be whitelisted as one-to-one rooms, merged with the whitelist state (whitelisted/enabled/session binding). Each wxid works as room_id for wechat_bind_group_agent, wechat_send_group_message, and wechat_read_group_messages. Use query to filter by a case-insensitive name or wxid substring. Requires a configured endpoint and a logged-in account.',
      parameters: {
        query: { type: 'string', description: 'Optional case-insensitive substring to filter contacts by name or wxid.' },
      },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { contacts: { type: 'array', required: true, items: { type: 'object', additionalProperties: true } } } },
        render: (_args: unknown, value: { contacts: unknown[] }) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute(args: { query?: string }): Promise<{ contacts: Array<Record<string, string | boolean>> }> {
        if (current().endpoint === '') throw new Error('wechat: endpoint is not configured')
        const contacts = await client.contacts()
        return { contacts: mergeContacts(contacts, store?.listGroups() ?? [], args.query).map(row => ({ ...row })) }
      },
    })))
    registrations.push(registerTool(defineTool({
      name: 'wechat_read_group_messages',
      description: 'Read the bounded cache of messages the bridge observed in one whitelisted room (a group …@chatroom or a personal wxid; inbound and outbound, oldest first). Only messages received while the bridge ran are cached; this is not the full WeChat history.',
      parameters: {
        room_id: { type: 'string', required: true, description: 'The room id: a group id (…@chatroom) or a personal wxid.' },
        limit: { type: 'number', description: 'Maximum messages to return (default 50, max 200).' },
      },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { messages: { type: 'array', required: true, items: { type: 'object', additionalProperties: true } } } },
        render: (_args: unknown, value: { messages: unknown[] }) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute(args: { room_id: string; limit?: number }) {
        const group = store?.getGroup(args.room_id)
        if (group === undefined) throw new Error('wechat: room is not in the whitelist')
        const limit = Math.min(200, Math.max(1, args.limit ?? 50))
        return { messages: store?.listMessages(args.room_id, limit) ?? [] }
      },
    })))
    registrations.push(registerTool(defineTool({
      name: 'wechat_get_login_status',
      description: 'Read the WeChat bridge status: master switch, bridge phase, login state, account nickname, WeChat/WeChatFerry versions, transport mode, and the current failure reason. Always available, even while stopped.',
      parameters: {},
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { status: { type: 'object', additionalProperties: true, required: true } } },
        render: (_args: unknown, value: { status: unknown }) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute(): Promise<{ status: Record<string, string | number | boolean> }> {
        return { status: { ...accountState() } }
      },
    })))
    registrations.push(registerTool(defineTool({
      name: 'wechat_bind_group_agent',
      description: 'Bind a WeChat group room (…@chatroom) or one-to-one personal wxid to a DSH agent (bot). Adds the room to the whitelist when missing: without an explicit name the room must be listed by the bridge service group list (for groups) or contact list (for personal wxids), while a name accepts the room explicitly. Use wechat_list_groups or wechat_list_contacts to discover the room id. Changing the bound agent clears the room\'s current session binding so the next message creates a fresh session with the new agent; binding the same agent keeps it. Set add_if_missing=false to refuse rooms outside the whitelist.',
      parameters: {
        room_id: { type: 'string', required: true, description: 'The group room id (…@chatroom) or personal wxid.' },
        agent_id: { type: 'string', required: true, description: 'The agent (bot) id to bind to the room; an empty string clears the per-room override.' },
        name: { type: 'string', description: 'Optional room display name used when adding a missing room or renaming an existing whitelist entry.' },
        add_if_missing: { type: 'boolean', description: 'Optional: add a room outside the whitelist (default true). When false, an unknown room is refused.' },
        enable: { type: 'boolean', description: "Optional whitelist enable switch; omitted keeps an existing room's state and enables a newly added room." },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            added: { type: 'boolean', required: true },
            group: { type: 'json', required: true },
          },
        },
        render: (_args: unknown, value: { ok: boolean; added: boolean; group: unknown }) => [{
          type: 'text',
          text: `${value.added ? '已加入白名单并绑定' : '已更新绑定'}：${JSON.stringify(value.group)}`,
        }],
      },
      async execute(args: { room_id: string; agent_id: string; name?: string; add_if_missing?: boolean; enable?: boolean }) {
        const roomId = args.room_id
        let action: AuditAction = 'whitelist.add'
        let agentId = ''
        try {
          if (store === undefined) throw new Error('wechat: storage unavailable')
          if (typeof roomId !== 'string' || roomId.trim() === '') throw new Error('wechat: roomId is required (a group …@chatroom or one-to-one wxid)')
          if (typeof args.agent_id !== 'string') throw new Error('wechat: agentId must be a string')
          const existing = store.getGroup(roomId)
          action = existing === undefined ? 'whitelist.add' : 'whitelist.setAgent'
          agentId = args.agent_id.trim()
          let next: GroupRecord
          let added = false
          if (existing === undefined) {
            if (args.add_if_missing === false) throw new Error('wechat: room is not in the whitelist')
            let name = args.name
            if (name === undefined) {
              let reportedName: string | undefined
              if (current().endpoint !== '') {
                try {
                  const serviceGroups: GroupInfo[] = await client.groups()
                  state.serviceGroups = serviceGroups
                  reportedName = serviceGroups.find(group => group.roomId === roomId)?.name
                } catch (error) {
                  log.warn('wechat-bridge: groups read failed', error)
                }
                if (reportedName === undefined) {
                  try {
                    const serviceContacts: ContactInfo[] = await client.contacts()
                    reportedName = serviceContacts.find(contact => contact.wxid === roomId)?.name
                  } catch (error) {
                    log.warn('wechat-bridge: contacts read failed', error)
                  }
                }
              }
              if (reportedName === undefined) {
                throw new Error('wechat: room is not in the whitelist and the bridge reported neither a group nor a contact for it; pass name to add it explicitly')
              }
              name = reportedName
            }
            next = {
              roomId,
              name,
              sessionId: '',
              enabled: args.enable ?? true,
              agentId,
              preset: '',
              cwd: '',
              addedAt: Math.floor(Date.now() / 1000),
            }
            added = true
          } else {
            next = {
              ...existing,
              name: args.name ?? existing.name,
              enabled: args.enable ?? existing.enabled,
              agentId,
              // A changed agent invalidates the room's current session binding;
              // the next message creates a new session for the new agent.
              sessionId: existing.agentId === agentId ? existing.sessionId : '',
            }
          }
          await store.putGroup(next)
          notify()
          audit.record({
            action, roomId,
            ...agentId === '' ? {} : { agentId },
            ok: true,
          })
          return {
            ok: true,
            added,
            group: {
              roomId: next.roomId,
              name: next.name,
              sessionId: next.sessionId,
              enabled: next.enabled,
              agentId: next.agentId,
              preset: next.preset,
              cwd: next.cwd,
              addedAt: next.addedAt,
            },
          }
        } catch (error) {
          audit.record({
            action, roomId,
            ...agentId === '' ? {} : { agentId },
            ok: false, error: error instanceof Error ? error.message : String(error),
          })
          throw error
        }
      },
    })))
    scope.effect(() => () => {
      for (const withdraw of registrations.splice(0).reverse()) withdraw()
    }, 'dsh-wechat: tools')
  })

  // ---- connect-page routes (authenticated by the webServer default admission) ----
  ctx.effect(() => {
    const web = (ctx as Context & { webServer: WebServerFace }).webServer
    const dispose = web.register({
      kind: 'prefix',
      path: '/api/wechat',
      handler: (req, res) => {
        void (async () => {
          const url = new URL(String(req.url ?? ''), 'http://placeholder')
          const route = url.pathname
          const method = req.method ?? 'GET'
          if (method === 'GET' && route === '/api/wechat/status') {
            sendJson(res, 200, { ...accountState(), serviceAvailable: state.status !== undefined })
            return
          }
          if (method === 'GET' && route === '/api/wechat/health') {
            sendJson(res, 200, healthSummary())
            return
          }
          if (method === 'GET' && route === '/api/wechat/config') {
            const { token, ...rest } = current()
            sendJson(res, 200, { ...rest, tokenSet: token !== '' })
            return
          }
          if (method === 'POST' && route === '/api/wechat/config') {
            const body = await readBody(req)
            const patch: Partial<ResolvedWechatConfig> = {}
            for (const key of ['endpoint', 'token', 'enabled', 'fallback', 'pinnedWechatVersion', 'pinnedWcfVersion', 'atSender', 'sessionCwd', 'sessionAgentId', 'sessionPreset', 'auditLog', 'auditLogPath'] as const) {
              if (key in body) (patch as Record<string, unknown>)[key] = body[key]
            }
            for (const key of ['pollTimeoutMs', 'replyTimeoutMs', 'sendMinIntervalMs', 'sendJitterMs', 'messageCachePerRoom'] as const) {
              if (key in body && typeof body[key] === 'number') patch[key] = body[key] as number
            }
            const wasEnabled = current().enabled
            try {
              await persistConfig(patch)
            } catch (error) {
              audit.record({
                action: 'config.update', fields: Object.keys(patch), ok: false,
                error: error instanceof Error ? error.message : String(error),
              })
              throw error
            }
            audit.record({ action: 'config.update', fields: Object.keys(patch), ok: true })
            if (current().enabled && !wasEnabled) startLoop()
            if (!current().enabled && wasEnabled) {
              // The handler already persisted enabled=false; stop and kill without a second settings write.
              stopLoop()
              void client.kill(true).catch(() => { /* the service may be down; the plugin side is already stopped */ })
            }
            if (current().enabled && wasEnabled) { stopLoop(); startLoop() }
            const { token, ...rest } = current()
            sendJson(res, 200, { ...rest, tokenSet: token !== '' })
            return
          }
          if (method === 'GET' && route === '/api/wechat/groups') {
            let serviceGroups: GroupInfo[] = state.serviceGroups
            let serviceAvailable = false
            if (current().endpoint !== '') {
              try {
                serviceGroups = await client.groups()
                state.serviceGroups = serviceGroups
                serviceAvailable = true
              } catch (error) {
                log.warn('wechat-bridge: groups read failed', error)
              }
            }
            sendJson(res, 200, { serviceAvailable, groups: mergeGroups(serviceGroups, store?.listGroups() ?? []) })
            return
          }
          if (method === 'POST' && route === '/api/wechat/whitelist') {
            const body = await readBody(req)
            const action = String(body.action ?? '')
            const roomId = String(body.roomId ?? '')
            const auditAction: AuditAction | undefined = action === 'add'
              ? 'whitelist.add'
              : action === 'remove'
                ? 'whitelist.remove'
                : action === 'enable'
                  ? 'whitelist.enable'
                  : action === 'disable'
                    ? 'whitelist.disable'
                    : action === 'reset'
                      ? 'whitelist.reset'
                      : action === 'setAgent'
                        ? 'whitelist.setAgent'
                        : undefined
            let agentId = ''
            try {
              if (store === undefined) throw new Error('wechat: storage unavailable')
              if (roomId.trim() === '') throw new Error('wechat: roomId is required (a group …@chatroom or one-to-one wxid)')
              if (action === 'add') {
                const existing = store.getGroup(roomId)
                agentId = typeof body.agentId === 'string' ? body.agentId.trim() : existing?.agentId ?? ''
                await store.putGroup({
                  roomId,
                  name: typeof body.name === 'string' ? body.name : existing?.name ?? '',
                  // A session header binds its agent, so a changed room agent drops the old binding.
                  sessionId: existing !== undefined && existing.agentId !== agentId ? '' : existing?.sessionId ?? '',
                  enabled: existing?.enabled ?? true,
                  agentId,
                  preset: existing?.preset ?? '',
                  cwd: existing?.cwd ?? '',
                  addedAt: existing?.addedAt ?? Math.floor(Date.now() / 1000),
                })
              } else if (action === 'remove') {
                agentId = store.getGroup(roomId)?.agentId ?? ''
                await store.removeGroup(roomId)
              } else if (action === 'enable' || action === 'disable') {
                const existing = store.getGroup(roomId)
                if (existing === undefined) throw new Error('wechat: room is not in the whitelist')
                agentId = existing.agentId
                await store.putGroup({ ...existing, enabled: action === 'enable' })
              } else if (action === 'reset') {
                // Clear only the room-to-session binding; the old DSH session record stays as user data.
                const existing = store.getGroup(roomId)
                if (existing === undefined) throw new Error('wechat: room is not in the whitelist')
                agentId = existing.agentId
                await store.putGroup({ ...existing, sessionId: '' })
              } else if (action === 'setAgent') {
                if (typeof body.agentId !== 'string') throw new Error('wechat: agentId must be a string')
                const existing = store.getGroup(roomId)
                if (existing === undefined) throw new Error('wechat: room is not in the whitelist')
                agentId = body.agentId.trim()
                // A changed agent invalidates the room's current session binding; the next message creates a new session.
                await store.putGroup({
                  ...existing,
                  agentId,
                  sessionId: existing.agentId === agentId ? existing.sessionId : '',
                })
              } else {
                throw new Error('wechat: unknown whitelist action')
              }
              notify()
              if (auditAction !== undefined) {
                audit.record({
                  action: auditAction, roomId,
                  ...agentId === '' ? {} : { agentId },
                  ok: true,
                })
              }
              sendJson(res, 200, { ok: true, groups: store.listGroups() })
            } catch (error) {
              if (auditAction !== undefined) {
                audit.record({
                  action: auditAction, roomId,
                  ...agentId === '' ? {} : { agentId },
                  ok: false, error: error instanceof Error ? error.message : String(error),
                })
              }
              throw error
            }
            return
          }
          if (method === 'GET' && route === '/api/wechat/qr') {
            const qr = await client.loginQr()
            sendJson(res, 200, qr)
            return
          }
          if (method === 'POST' && route === '/api/wechat/kill') {
            const body = await readBody(req)
            const enabled = body.enabled === true
            await client.kill(enabled)
            if (enabled) stopLoop()
            else startLoop()
            sendJson(res, 200, { ok: true })
            return
          }
          if (method === 'GET' && route === '/api/wechat/messages') {
            const roomId = url.searchParams.get('room_id') ?? ''
            const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? '50')))
            sendJson(res, 200, { messages: store?.listMessages(roomId, limit) ?? [] })
            return
          }
          if (method === 'POST' && route === '/api/wechat/purge') {
            // Uninstall cleanup while installed: remove every durable record this plugin owns.
            // Group sessions themselves are user data and are never deleted here.
            if (store === undefined) throw new Error('wechat: storage unavailable')
            stopLoop()
            await store.clearAll()
            notify()
            sendJson(res, 200, { ok: true })
            return
          }
          sendJson(res, 404, { error: 'unknown wechat route' })
        })().catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error)
          const status = error instanceof ServiceError && error.status !== undefined ? error.status : 400
          sendJson(res, status, { error: message })
        })
      },
    })
    return dispose
  }, 'dsh-wechat: connect-page routes')

  // ---- config watcher: settings edits start/stop the loop within one second ----
  ctx.effect(() => {
    const timer = setInterval(() => {
      if (disposed) return
      const shouldBeRunning = current().enabled && current().endpoint !== ''
      if (shouldBeRunning && !loopRunning) startLoop()
      if (!shouldBeRunning && loopRunning) stopLoop()
    }, 1000)
    return () => { clearInterval(timer) }
  }, 'dsh-wechat: config watcher')

  // ---- lifecycle ----
  ctx.effect(() => () => {
    disposed = true
    stopLoop()
    listeners.clear()
    // The service-side kill switch is set best-effort so a removed plugin leaves no live hook sending.
    void client.kill(true).catch(() => { /* service may be down */ })
  }, 'dsh-wechat: lifecycle')

  startLoop()
}

/** Merge the service's live group list with the stored whitelist bindings. */
function mergeGroups(serviceGroups: readonly GroupInfo[], stored: readonly GroupRecord[]): Array<GroupInfo & { whitelisted: boolean; enabled: boolean; sessionId: string; agentId: string }> {
  const byRoom = new Map(stored.map(record => [record.roomId, record]))
  const merged = serviceGroups.map(group => ({
    ...group,
    whitelisted: byRoom.has(group.roomId),
    enabled: byRoom.get(group.roomId)?.enabled ?? false,
    sessionId: byRoom.get(group.roomId)?.sessionId ?? '',
    agentId: byRoom.get(group.roomId)?.agentId ?? '',
  }))
  for (const record of stored) {
    if (!serviceGroups.some(group => group.roomId === record.roomId)) {
      merged.push({ roomId: record.roomId, name: record.name, memberCount: 0, whitelisted: true, enabled: record.enabled, sessionId: record.sessionId, agentId: record.agentId })
    }
  }
  return merged
}

/** Merge the service's personal contact list with the stored whitelist bindings. */
function mergeContacts(
  serviceContacts: readonly ContactInfo[],
  stored: readonly GroupRecord[],
  query?: string,
): Array<ContactInfo & { whitelisted: boolean; enabled: boolean; sessionId: string; agentId: string }> {
  const byRoom = new Map(stored.map(record => [record.roomId, record]))
  const contacts = serviceContacts.filter(contact => !contact.wxid.endsWith('@chatroom'))
  const merged = contacts.map(contact => ({
    ...contact,
    whitelisted: byRoom.has(contact.wxid),
    enabled: byRoom.get(contact.wxid)?.enabled ?? false,
    sessionId: byRoom.get(contact.wxid)?.sessionId ?? '',
    agentId: byRoom.get(contact.wxid)?.agentId ?? '',
  }))
  for (const record of stored) {
    if (record.roomId.endsWith('@chatroom') || contacts.some(contact => contact.wxid === record.roomId)) continue
    merged.push({
      wxid: record.roomId,
      name: record.name,
      whitelisted: true,
      enabled: record.enabled,
      sessionId: record.sessionId,
      agentId: record.agentId,
    })
  }
  const needle = query?.trim().toLowerCase() ?? ''
  if (needle === '') return merged
  return merged.filter(contact => contact.wxid.toLowerCase().includes(needle) || contact.name.toLowerCase().includes(needle))
}
