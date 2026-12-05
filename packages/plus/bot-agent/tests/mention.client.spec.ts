// @vitest-environment jsdom
/**
 * `@bot` trigger source coverage: the picker lists bots (built-in included), a pick
 * or a typed `@name` line claims the token, and the claim's submit routes the message
 * through the dispatch verb. Names with spaces and longest-match are checked.
 */
import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ClientSessionContext, InputTriggerPick } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { createBotMentionSource } from '../src/client/mention.ts'
import { zh, type BotLocaleKey } from '../src/client/locales.ts'
import type { BotWire } from '../src/api.ts'

const bot = (id: string, name: string, over: Partial<BotWire> = {}): BotWire => ({
  id, name, avatar: 'super', preset: { identity: '', duties: `Duty ${name}`, workStyle: '', replyStyle: '' },
  retrievalSummary: '', summary: '', kbScope: { mode: 'all', paths: [] }, skillPolicy: { mode: 'all', list: [] },
  toolPolicy: { mode: 'all', list: [] }, selfProfile: { address: '', replyStyle: '', verbosity: '', taboos: '', habits: '', notes: '' }, createdAt: 0, builtin: false, ...over,
})

const t = (key: BotLocaleKey, params?: Record<string, unknown>): string => {
  let text: string = zh[key]
  if (typeof params?.name === 'string') text = text.replace('{name}', params.name)
  return text
}

const session: ClientSessionContext = { sessionId: 'session-1' as SessionId }
const signal = new AbortController().signal
const actx = {} as Context

function setup(bots: BotWire[]) {
  const dispatch = vi.fn(async () => ({ kind: 'success' as const }))
  const source = createBotMentionSource({ bots: () => bots, dispatch, t })
  return { source, dispatch }
}

const pick = (value: string): InputTriggerPick => ({
  candidate: { name: value, value },
  session, position: 'leading', via: 'menu', action: 'pick',
  span: { start: 0, end: value.length + 1, draftRev: 0 },
})

describe('createBotMentionSource', () => {
  it('lists every bot including the built-in, and searches by name', async () => {
    const { source } = setup([bot('bot-super', '超级助手', { builtin: true }), bot('bot-a', '合同审查')])
    const all = await source.candidates(session, { query: '', position: 'leading', drilled: false, signal })
    expect(all.map(row => row.name)).toEqual(['超级助手', '合同审查'])
    const hit = await source.candidates(session, { query: '合同', position: 'leading', drilled: false, signal })
    expect(hit.map(row => row.name)).toEqual(['合同审查'])
  })

  it('a menu pick claims the bot token and submit dispatches the args', async () => {
    const target = bot('bot-a', '合同审查')
    const { source, dispatch } = setup([target])
    const outcome = source.onPick(pick('bot-a'))
    if (typeof outcome !== 'object' || outcome === null || !('claim' in outcome)) throw new Error('expected a claim')
    expect(outcome.claim.token).toBe('@合同审查 ')
    const result = await outcome.claim.submit('请审查这份合同', actx, [])
    expect(result).toEqual({ kind: 'success' })
    expect(dispatch).toHaveBeenCalledWith(target, '请审查这份合同', actx)
  })

  it('a typed @name line claims and routes the message, longest name first', async () => {
    const short = bot('bot-short', 'Bot')
    const long = bot('bot-long', 'Bot Two')
    const { source, dispatch } = setup([short, long])
    const outcome = await source.matchEnter!(session, '@Bot Two hello there', signal, { attachments: 0 })
    if (typeof outcome !== 'object' || outcome === null || !('claim' in outcome)) throw new Error('expected a claim')
    expect(outcome.claim.name).toBe('bot-long')
    await outcome.claim.submit('hello there', actx, [])
    expect(dispatch).toHaveBeenCalledWith(long, 'hello there', actx)
  })

  it('a name with spaces dispatches its args', async () => {
    const target = bot('bot-sp', 'My Bot')
    const { source, dispatch } = setup([target])
    const outcome = await source.matchEnter!(session, '@My Bot do it', signal, { attachments: 0 })
    if (typeof outcome !== 'object' || outcome === null || !('claim' in outcome)) throw new Error('expected a claim')
    await outcome.claim.submit('do it', actx, [])
    expect(dispatch).toHaveBeenCalledWith(target, 'do it', actx)
  })

  it('refuses attachments on enter and on submit', async () => {
    const { source } = setup([bot('bot-a', 'Helper')])
    await expect(source.matchEnter!(session, '@Helper hi', signal, { attachments: 1 })).rejects.toThrow('Helper')
    const outcome = source.onPick(pick('bot-a'))
    if (typeof outcome !== 'object' || outcome === null || !('claim' in outcome)) throw new Error('expected a claim')
    await expect(outcome.claim.submit('hi', actx, [{ type: 'file', receiptId: 'r1' }])).rejects.toThrow('Helper')
  })

  it('does not claim a line naming no bot', async () => {
    const { source } = setup([bot('bot-a', 'Helper')])
    expect(await source.matchEnter!(session, '@unknown hi', signal, { attachments: 0 })).toBeUndefined()
    expect(await source.matchEnter!(session, 'plain text', signal, { attachments: 0 })).toBeUndefined()
  })

  it('matchSpace and matchClaim claim an exact bot token', async () => {
    const { source } = setup([bot('bot-a', 'Helper')])
    const space = source.matchSpace!(session, '@Helper')
    expect(space && typeof space === 'object' && 'claim' in space && space.claim.name).toBe('bot-a')
    const claim = await source.matchClaim!(session, '@Helper', signal)
    expect(claim?.name).toBe('bot-a')
    expect(source.matchSpace!(session, '@Other')).toBeUndefined()
  })
})
