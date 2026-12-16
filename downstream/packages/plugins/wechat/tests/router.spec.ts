/**
 * T1/T4/T5/T9/T10: the routing loop against structural mocks — closed inbound
 * loop, dedup, admission rejections, session persistence/resume/rebind, and
 * reply timeout.
 */
import { describe, expect, it } from 'vitest'
import { BridgeRouter, type RouterSessionFace, type SessionEventLike, type SessionLike } from '../src/router.ts'
import type { GroupRecord, StoredMessage } from '../src/storage.ts'
import type { SendResult } from '../src/protocol.ts'

const ROOM = 'r1@chatroom'

function group(overrides: Partial<GroupRecord> = {}): GroupRecord {
  return { roomId: ROOM, name: '测试群', sessionId: '', enabled: true, agentId: '', preset: '', cwd: '', addedAt: 0, ...overrides }
}

const inbound = { id: 'm1', ts: 1700000000, roomId: ROOM, senderWxid: 'wxid_sender', senderName: '张三', text: '你好', type: 'text' }

function harness(options: { replyTimeoutMs?: number; agentBehavior?: 'reply' | 'silent' | 'empty'; sessionAgentId?: string; sessionPreset?: string } = {}) {
  const groups = new Map<string, GroupRecord>([[ROOM, group()]])
  const messages: StoredMessage[] = []
  const seen = new Set<string>()
  const sent: Array<{ roomId: string; text: string; atWxids?: string[] }> = []
  const followups: Array<{ sessionId: string; message: { content: Array<{ text: string }>; source: { deliveryId: string } } }> = []
  const created: Array<{ cwd?: string; agentId?: string; agentPreset?: string }> = []
  const listeners = new Set<(session: SessionLike, event: SessionEventLike) => void>()
  let nextSession = 0
  const known = new Map<string, { id: string }>()

  const emit = (sessionId: string, type: string, data: unknown): void => {
    for (const listener of listeners) listener({ id: sessionId }, { type, data })
  }
  /** The mock agent replays one full turn synchronously after the followup. */
  const agentFor = (sessionId: string) => ({
    status: 'idle',
    session: { id: sessionId },
    followup: (message: unknown) => {
      const typed = message as { content: Array<{ text: string }>; source: { deliveryId: string } }
      followups.push({ sessionId, message: typed })
      if (options.agentBehavior === 'silent') return
      const deliveryId = typed.source.deliveryId
      queueMicrotask(() => {
        emit(sessionId, 'user/message', { source: { deliveryId } })
        emit(sessionId, 'turn/start', { turn: 1 })
        if (options.agentBehavior !== 'empty') {
          emit(sessionId, 'assistant/message', { turn: 1, message: { content: [{ type: 'text', text: '自动回复' }] } })
        }
        emit(sessionId, 'turn/end', { turn: 1, reason: { kind: 'complete' } })
      })
    },
  })

  const sessions: RouterSessionFace = {
    withoutInitiator: operation => operation(),
    resolveAgent: async sessionId => {
      if (!known.has(sessionId)) return { error: { code: 'session/not-found' } }
      return { agent: agentFor(sessionId) }
    },
    create: async request => {
      created.push(request)
      nextSession += 1
      const sessionId = `sess-${String(nextSession)}`
      known.set(sessionId, { id: sessionId })
      return { sessionId }
    },
    flush: async () => true,
  }

  const router = new BridgeRouter({
    sessions,
    store: {
      getGroup: roomId => groups.get(roomId),
      putGroup: async record => { groups.set(record.roomId, record) },
      seenId: msgId => seen.has(msgId),
      markSeen: async msgId => { seen.add(msgId) },
      putMessage: async message => { messages.push(message) },
    },
    feed: {
      onSessionEvent: listener => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    send: async request => {
      sent.push(request)
      return { ok: true, msgId: `out-${String(sent.length)}` } satisfies SendResult
    },
    config: () => ({
      replyTimeoutMs: options.replyTimeoutMs ?? 5000,
      atSender: true,
      sessionCwd: '/ws/demo',
      sessionAgentId: options.sessionAgentId ?? '',
      sessionPreset: options.sessionPreset ?? 'preset-x',
      sendMinIntervalMs: 0,
      sendJitterMs: 0,
    }),
    sleep: async () => {},
  })
  return { router, groups, messages, sent, followups, created, emit, known }
}

describe('T1 inbound closed loop', () => {
  it('routes an @ message into a new per-group session and sends the reply back', async () => {
    const h = harness()
    const outcome = await h.router.handleEvent(inbound)
    expect(outcome).toBe('delivered')
    expect(h.created).toEqual([{ cwd: '/ws/demo', agentPreset: 'preset-x' }])
    expect(h.groups.get(ROOM)?.sessionId).toBe('sess-1')
    expect(h.followups[0].message.content[0].text).toBe('[微信群 测试群] 张三: 你好')
    expect(h.followups[0].message.source.deliveryId).toBe('m1')
    expect(h.sent).toEqual([{ roomId: ROOM, text: '自动回复', atWxids: ['wxid_sender'] }])
    expect(h.messages.map(message => message.direction)).toEqual(['in', 'out'])
    h.router.dispose()
  })
  it('serializes same-room events and reuses the bound session', async () => {
    const h = harness()
    const [first, second] = await Promise.all([
      h.router.handleEvent(inbound),
      h.router.handleEvent({ ...inbound, id: 'm2', text: '再来' }),
    ])
    expect([first, second]).toEqual(['delivered', 'delivered'])
    expect(h.created.length).toBe(1)
    expect(h.followups.map(entry => entry.sessionId)).toEqual(['sess-1', 'sess-1'])
    h.router.dispose()
  })
})

describe('T4 dedup', () => {
  it('ignores a redelivered message id', async () => {
    const h = harness()
    expect(await h.router.handleEvent(inbound)).toBe('delivered')
    expect(await h.router.handleEvent(inbound)).toBe('ignored')
    expect(h.sent.length).toBe(1)
    h.router.dispose()
  })
})

describe('T5 routing rejections', () => {
  it('ignores a disabled group', async () => {
    const h = harness()
    h.groups.set(ROOM, group({ enabled: false }))
    expect(await h.router.handleEvent(inbound)).toBe('ignored')
    expect(h.followups.length).toBe(0)
    h.router.dispose()
  })
  it('ignores an unknown group', async () => {
    const h = harness()
    expect(await h.router.handleEvent({ ...inbound, roomId: 'other@chatroom' })).toBe('ignored')
    h.router.dispose()
  })
})

describe('T9 session persistence', () => {
  it('resumes the stored session instead of creating one', async () => {
    const h = harness()
    h.groups.set(ROOM, group({ sessionId: 'sess-existing' }))
    h.known.set('sess-existing', { id: 'sess-existing' })
    expect(await h.router.handleEvent(inbound)).toBe('delivered')
    expect(h.created.length).toBe(0)
    expect(h.followups[0].sessionId).toBe('sess-existing')
    h.router.dispose()
  })
  it('rebinds a new session when the stored one is gone', async () => {
    const h = harness()
    h.groups.set(ROOM, group({ sessionId: 'sess-deleted' }))
    expect(await h.router.handleEvent(inbound)).toBe('delivered')
    expect(h.created.length).toBe(1)
    expect(h.groups.get(ROOM)?.sessionId).toBe('sess-1')
    h.router.dispose()
  })
  it('honors per-group cwd/preset overrides', async () => {
    const h = harness()
    h.groups.set(ROOM, group({ cwd: '/ws/other', preset: 'preset-y' }))
    await h.router.handleEvent(inbound)
    expect(h.created).toEqual([{ cwd: '/ws/other', agentPreset: 'preset-y' }])
    h.router.dispose()
  })
  it('binds the configured agent id as both agentId and agentPreset', async () => {
    const h = harness({ sessionAgentId: 'bot-a' })
    h.groups.set(ROOM, group({ preset: 'legacy-preset' }))
    expect(await h.router.handleEvent(inbound)).toBe('delivered')
    expect(h.created).toEqual([{ cwd: '/ws/demo', agentId: 'bot-a', agentPreset: 'bot-a' }])
    h.router.dispose()
  })
  it('lets a per-group agent id override the configured agent id', async () => {
    const h = harness({ sessionAgentId: 'bot-a' })
    h.groups.set(ROOM, group({ agentId: 'bot-b' }))
    await h.router.handleEvent(inbound)
    expect(h.created).toEqual([{ cwd: '/ws/demo', agentId: 'bot-b', agentPreset: 'bot-b' }])
    h.router.dispose()
  })
})

describe('quote and revoke events', () => {
  it('includes quoted message info in the delivered prompt', async () => {
    const h = harness()
    const outcome = await h.router.handleEvent({
      ...inbound, id: 'q1', type: 'appmsg', text: '我的回复', quote: { title: '原消息', ref: 'svrid-1' },
    })
    expect(outcome).toBe('delivered')
    expect(h.followups[0].message.content[0].text).toBe('[微信群 测试群] 张三: 我的回复\n[引用] 原消息')
    h.router.dispose()
  })
  it('caches a revoke notice without starting a turn', async () => {
    const h = harness()
    const outcome = await h.router.handleEvent({
      ...inbound, id: 'r1', type: 'revoke', text: '"张三" 撤回了一条消息',
    })
    expect(outcome).toBe('ignored')
    expect(h.followups.length).toBe(0)
    expect(h.sent.length).toBe(0)
    expect(h.messages.map(message => [message.type, message.text])).toEqual([['revoke', '"张三" 撤回了一条消息']])
    h.router.dispose()
  })
})

describe('T10 reply timeout and empty replies', () => {
  it('fails without sending when no turn completes in time', async () => {
    const h = harness({ replyTimeoutMs: 20, agentBehavior: 'silent' })
    expect(await h.router.handleEvent(inbound)).toBe('failed')
    expect(h.followups.length).toBe(1)
    expect(h.sent.length).toBe(0)
    h.router.dispose()
  })
  it('fails without sending when the turn ends with no assistant text', async () => {
    const h = harness({ agentBehavior: 'empty' })
    expect(await h.router.handleEvent(inbound)).toBe('failed')
    expect(h.sent.length).toBe(0)
    h.router.dispose()
  })
  it('dispose settles pending watchers without sending', async () => {
    const h = harness({ agentBehavior: 'silent', replyTimeoutMs: 5000 })
    const pending = h.router.handleEvent(inbound)
    // Let processing reach the reply await before disposing.
    await new Promise(resolve => setTimeout(resolve, 10))
    h.router.dispose()
    expect(await pending).toBe('failed')
    expect(h.sent.length).toBe(0)
  })
})
