/**
 * Delivery: the auto-resume shape (withoutInitiator → resolveAgent →
 * superseded → followup → flush) and the three source-kind directions.
 */
import { describe, expect, it, vi } from 'vitest'
import { buildSource, deliverProactiveMessage, type DeliveryFace } from '../src/delivery.ts'

function fakeFace(options: { status?: string; flushSaved?: boolean; flushThrows?: boolean; resolveError?: unknown } = {}) {
  const followup = vi.fn()
  const agent = { status: options.status ?? 'idle', followup, session: { id: 'target' } }
  const flush = vi.fn(async () => {
    if (options.flushThrows === true) throw new Error('persistence down')
    return options.flushSaved ?? true
  })
  const withoutInitiator = vi.fn(<T,>(operation: () => T): T => operation())
  const face: DeliveryFace = {
    // The identity implementation is generic-safe; the Mock wrapper erases the
    // generic call signature, so assert the face type back onto it.
    withoutInitiator: withoutInitiator as DeliveryFace['withoutInitiator'],
    resolveAgent: vi.fn(async () => options.resolveError !== undefined
      ? { error: options.resolveError }
      : { agent }),
    flush,
    logger: { warn: vi.fn() },
  }
  return { face, followup, flush, withoutInitiator, agent }
}

describe('buildSource', () => {
  it('agent-message carries relay form and the sender session', () => {
    expect(buildSource({ sessionId: 's', text: 't', kind: 'agent-message', senderSessionId: 'heartbeat-1' }))
      .toEqual({ kind: 'agent-message', form: 'relay', senderSessionId: 'heartbeat-1' })
  })

  it('agent-message without a sender is refused', () => {
    expect(() => buildSource({ sessionId: 's', text: 't', kind: 'agent-message' })).toThrow('senderSessionId')
  })

  it('schedule wake uses the schedule kind, with an optional notice summary', () => {
    expect(buildSource({ sessionId: 's', text: 't', kind: 'schedule' })).toEqual({ kind: 'schedule' })
    expect(buildSource({ sessionId: 's', text: 't', kind: 'schedule', summary: '巡检唤醒' }))
      .toEqual({ kind: 'schedule', form: 'notice', summary: '巡检唤醒' })
  })

  it('webhook wake carries the full attribution', () => {
    const webhook = { provider: 'github', source: 'repo', deliveryId: 'd1', ruleId: 'r1', summary: '部署完成' }
    expect(buildSource({ sessionId: 's', text: 't', kind: 'webhook', webhook }))
      .toEqual({ kind: 'webhook', form: 'notice', ...webhook })
    expect(() => buildSource({ sessionId: 's', text: 't', kind: 'webhook' })).toThrow('attribution')
  })
})

describe('deliverProactiveMessage', () => {
  const request = { sessionId: 'user-session', text: '决策载荷', kind: 'agent-message' as const, senderSessionId: 'heartbeat-1' }

  it('runs inside withoutInitiator and flushes after followup', async () => {
    const { face, followup, flush, withoutInitiator } = fakeFace()
    const result = await deliverProactiveMessage(face, request)
    expect(result.outcome).toBe('delivered')
    expect(withoutInitiator).toHaveBeenCalledTimes(1)
    expect(followup).toHaveBeenCalledTimes(1)
    const message = followup.mock.calls[0][0] as { role: string; source: { kind: string }; content: Array<{ text: string }> }
    expect(message.role).toBe('user')
    expect(message.source.kind).toBe('agent-message')
    expect(message.content[0].text).toBe('决策载荷')
    expect(flush).toHaveBeenCalledWith({ id: 'target' })
  })

  it('an unacknowledged flush is unsaved, not a failed delivery', async () => {
    const { face } = fakeFace({ flushSaved: false })
    expect((await deliverProactiveMessage(face, request)).outcome).toBe('unsaved')
  })

  it('a throwing flush still counts as unsaved because the turn already started', async () => {
    const { face, followup } = fakeFace({ flushThrows: true })
    const result = await deliverProactiveMessage(face, request)
    expect(result.outcome).toBe('unsaved')
    expect(followup).toHaveBeenCalledTimes(1)
  })

  it('agent-message queues behind a running recipient (inbox is the queue)', async () => {
    const { face, followup } = fakeFace({ status: 'running' })
    expect((await deliverProactiveMessage(face, request)).outcome).toBe('delivered')
    expect(followup).toHaveBeenCalledTimes(1)
  })

  it('a wake kind skips a running heartbeat (superseded, no duplicate wake)', async () => {
    const { face, followup } = fakeFace({ status: 'running' })
    const result = await deliverProactiveMessage(face, { sessionId: 'heartbeat-1', text: '醒醒', kind: 'schedule' })
    expect(result.outcome).toBe('superseded')
    expect(followup).not.toHaveBeenCalled()
  })

  it('an external superseded predicate skips delivery', async () => {
    const { face, followup } = fakeFace()
    const result = await deliverProactiveMessage(face, { ...request, superseded: () => true })
    expect(result.outcome).toBe('superseded')
    expect(followup).not.toHaveBeenCalled()
  })

  it('session/not-found is its own outcome', async () => {
    const { face, followup } = fakeFace({ resolveError: { code: 'session/not-found' } })
    expect((await deliverProactiveMessage(face, request)).outcome).toBe('not-found')
    expect(followup).not.toHaveBeenCalled()
  })

  it('other resolution errors surface as error', async () => {
    const { face } = fakeFace({ resolveError: { code: 'session/writer-held' } })
    const result = await deliverProactiveMessage(face, request)
    expect(result.outcome).toBe('error')
    expect(result.error).toEqual({ code: 'session/writer-held' })
  })
})