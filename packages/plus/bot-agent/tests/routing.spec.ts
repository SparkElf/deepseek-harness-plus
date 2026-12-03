/**
 * Task→bot routing: the pure coverage matcher and the host half's answer to the
 * `subagent/preset-proposal` waterfall. The integration cases boot the real
 * composition, create bots through the CRUD route, and emit the waterfall the
 * delegation tool uses, so the asserted proposal is the one a delegation receives.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-tool-subagent'
import { callRoute, harness } from './harness.ts'
import { matchBotPreset, matchTokens } from '../src/routing.ts'
import type { BotWire } from '../src/api.ts'

describe('matchTokens', () => {
  it('splits lowercase ASCII words and CJK character bigrams', () => {
    const tokens = matchTokens('知识库检索 API')
    expect([...tokens]).toEqual(expect.arrayContaining(['知识', '识库', '库检', '检索', 'api']))
  })

  it('yields no bigram for a single CJK character', () => {
    expect([...matchTokens('库')]).toEqual([])
  })
})

describe('matchBotPreset', () => {
  const bots = [
    { id: 'bot-kb', retrievalSummary: '知识库检索与文档问答' },
    { id: 'bot-code', retrievalSummary: '代码审查' },
  ]

  it('routes a task to the bot whose summary it covers', () => {
    expect(matchBotPreset(bots, '帮我检索知识库里的文档', 0.3)).toBe('bot-kb')
    expect(matchBotPreset(bots, '审查这段代码', 0.3)).toBe('bot-code')
  })

  it('returns undefined when no summary reaches the threshold', () => {
    expect(matchBotPreset(bots, '写一首诗', 0.3)).toBeUndefined()
  })

  it('never selects a bot with an empty summary', () => {
    expect(matchBotPreset([{ id: 'bot-empty', retrievalSummary: '' }], '任意任务', 0)).toBeUndefined()
  })

  it('keeps the caller order on a coverage tie', () => {
    const tied = [
      { id: 'bot-first', retrievalSummary: '文档问答' },
      { id: 'bot-second', retrievalSummary: '文档问答' },
    ]
    expect(matchBotPreset(tied, '文档问答', 0.5)).toBe('bot-first')
  })
})

describe('subagent preset routing', () => {
  let ctx: Context
  let routes: WebRoute[]
  beforeEach(async () => { ({ ctx, routes } = await harness()) })
  afterEach(async () => { await ctx.fiber.dispose() })

  const propose = (prompt: string, description = ''): Promise<string | undefined> =>
    ctx.waterfall('subagent/preset-proposal', { prompt, description }, () => Promise.resolve(undefined))

  const createBot = async (retrievalSummary: string): Promise<BotWire> => {
    const created = await callRoute(routes, 'create', {
      name: 'Helper', avatar: 'robot', retrievalSummary,
      preset: { identity: 'X', duties: '', workStyle: '', replyStyle: '' },
    })
    return created.json.bot as BotWire
  }

  it('routes a matching delegation to the custom bot preset', async () => {
    const bot = await createBot('知识库检索与文档问答')
    expect(await propose('帮我检索知识库里的文档')).toBe(bot.id)
  })

  it('falls through to the default when no bot matches', async () => {
    await createBot('知识库检索与文档问答')
    expect(await propose('写一首诗')).toBeUndefined()
  })

  it('excludes the built-in assistant from routing', async () => {
    // The built-in summary is 通用主助手; even a task that covers it fully must
    // not route, because the super assistant is the user's main assistant.
    expect(await propose('通用主助手帮我做点事')).toBeUndefined()
  })

  it('does not route to a bot whose preset failed to register', async () => {
    // A bot is only offered once its preset registered; deleting it removes the
    // registration, so a later matching delegation falls through.
    const bot = await createBot('知识库检索与文档问答')
    expect(await propose('帮我检索知识库里的文档')).toBe(bot.id)
    await callRoute(routes, 'delete', { id: bot.id })
    expect(await propose('帮我检索知识库里的文档')).toBeUndefined()
  })
})
