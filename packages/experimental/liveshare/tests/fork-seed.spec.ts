/**
 * Owner-side `session/forkSeed`: the completed-prefix seed read, its boundary selection, and its
 * refusals. The seed construction itself is the core fork seam's; this covers the Remote boundary.
 */

import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import { LiveshareForkSeed } from '../src/host/fork-seed.ts'

let ctx: Context | undefined

afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
})

/** One observation the mock query answers with, disposable as the real lease is. */
function observation(events: unknown[], cwd?: string, title?: string | null) {
  return {
    header: cwd === undefined ? {} : { cwd },
    events,
    projections: { values: { title: title ?? null } },
    [Symbol.dispose]: () => {},
  }
}

function host(observeSession: (id: string) => Promise<unknown>) {
  ctx = new Context()
  ctx.provide('sessionQuery', { observeSession } as never)
  return new LiveshareForkSeed(ctx)
}

const completed = [{ type: 'turn/end', seq: 0, time: 0, data: {} }]

describe('session/forkSeed', () => {
  it('returns the latest completed prefix with the source title and cwd', async () => {
    const remote = host(async () => observation(completed, '/work', 'My session'))
    const value = await remote.forkSeed({ sessionId: 'session-1' })
    expect(value.boundary).toBe(0)
    expect(value.sessionTitle).toBe('My session')
    expect(value.cwd).toBe('/work')
    // The seed carries the inherited prefix plus the synthetic end-seed marker.
    expect(value.events.length).toBeGreaterThan(1)
    expect(value.events.some(event => (event as { type: string }).type === 'session/end-seed')).toBe(true)
  })

  it('honors an exact atSeq cut and omits an absent cwd', async () => {
    const events = [
      { type: 'turn/end', seq: 0, time: 0, data: {} },
      { type: 'turn/end', seq: 1, time: 1, data: {} },
    ]
    const remote = host(async () => observation(events))
    const value = await remote.forkSeed({ sessionId: 'session-1', atSeq: 1 })
    expect(value.boundary).toBe(1)
    expect(value.cwd).toBeUndefined()
    expect(value.sessionTitle).toBe('')
  })

  it('refuses a session with no completed turn, an unknown session, and a bad boundary', async () => {
    const noTurn = host(async () => observation([{ type: 'user/message', seq: 0, time: 0, data: {} }]))
    await expect(noTurn.forkSeed({ sessionId: 'session-1' }))
      .rejects.toMatchObject({ code: 'session/fork-unavailable' })

    const missing = host(async () => { throw Object.assign(new Error('gone'), { code: 'SESSION_QUERY_SESSION_NOT_FOUND' }) })
    await expect(missing.forkSeed({ sessionId: 'session-1' })).rejects.toMatchObject({ code: 'session/not-found' })

    const remote = host(async () => observation(completed))
    await expect(remote.forkSeed({ sessionId: 'session-1', atSeq: -1 }))
      .rejects.toMatchObject({ code: 'gateway/bad-request' })
    await expect(remote.forkSeed({ sessionId: '' })).rejects.toMatchObject({ code: 'gateway/bad-request' })
    await expect(remote.forkSeed({ sessionId: 'session-1', atSeq: 9 }))
      .rejects.toMatchObject({ code: 'session/fork-unavailable' })
  })

  it('refuses loudly when the deployment mounts no session query', async () => {
    ctx = new Context()
    const remote = new LiveshareForkSeed(ctx)
    await expect(remote.forkSeed({ sessionId: 'session-1' })).rejects.toMatchObject({ code: 'gateway/internal' })
  })
})
