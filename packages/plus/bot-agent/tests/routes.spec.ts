import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { callRoute, harness } from './harness.ts'
import { BUILTIN_BOT_ID, RESIDENT_BOT_ID } from '../src/builtin.ts'
import type { BotWire } from '../src/api.ts'

let ctx: Context
let routes: WebRoute[]

beforeEach(async () => { ({ ctx, routes } = await harness()) })
afterEach(async () => { await ctx.fiber.dispose() })

const draft = (name: string) => ({
  name, avatar: 'robot', preset: { identity: 'I am ' + name, duties: 'D', workStyle: '', replyStyle: '' },
})

describe('built-in super assistant', () => {
  it('is seeded on boot, marked builtin, and listed first', async () => {
    const { status, json } = await callRoute(routes, 'list')
    expect(status).toBe(200)
    const bots = json.bots as BotWire[]
    expect(bots[0]).toMatchObject({ id: BUILTIN_BOT_ID, builtin: true, name: '超级助手' })
  })

  it('seeds the memory-first personal-assistant persona', async () => {
    const { json } = await callRoute(routes, 'get', { id: BUILTIN_BOT_ID })
    const bot = json.bot as BotWire
    expect(bot.preset.identity).toContain('最懂用户的私人助理')
    expect(bot.preset.duties).toContain('memory_search')
    expect(bot.preset.duties).toContain('memory_record')
    expect(bot.preset.duties).toContain('bot_self_profile_update')
    expect(bot.preset.workStyle).toContain('先召回再答')
    expect(bot.preset.replyStyle).toContain('用户最新的明确纠正')
    expect(bot.selfProfile).toEqual({ address: '', replyStyle: '', verbosity: '', taboos: '', habits: '', notes: '' })
  })

  it('cannot be deleted', async () => {
    const { status, json } = await callRoute(routes, 'delete', { id: BUILTIN_BOT_ID })
    expect(status).toBe(403)
    expect(json.error).toContain('built-in')
  })

  it('stays configurable', async () => {
    const { status, json } = await callRoute(routes, 'update', { id: BUILTIN_BOT_ID, ...draft('Renamed') })
    expect(status).toBe(200)
    expect(json.bot).toMatchObject({ id: BUILTIN_BOT_ID, builtin: true, name: 'Renamed' })
  })
})

describe('built-in proactive resident', () => {
  it('is seeded on boot, hidden, builtin, and wears the super avatar', async () => {
    const { json } = await callRoute(routes, 'get', { id: RESIDENT_BOT_ID })
    const bot = json.bot as BotWire
    expect(bot).toMatchObject({ id: RESIDENT_BOT_ID, builtin: true, hidden: true, name: '超级助手后台', avatar: 'super' })
  })

  it('seeds a background persona that reinforces the no-memory-write iron rule', async () => {
    const { json } = await callRoute(routes, 'get', { id: RESIDENT_BOT_ID })
    const bot = json.bot as BotWire
    expect(bot.preset.identity).toContain('超级助手后台')
    expect(bot.preset.duties).toContain('不写记忆')
    expect(bot.preset.duties).toContain('memory_guardian_send')
    // The resident must not carry the super assistant's memory-writing duty.
    expect(bot.preset.duties).not.toContain('用 memory_record 记录')
  })

  it('is listed with the hidden flag so the management page can filter it', async () => {
    const { json } = await callRoute(routes, 'list')
    const bots = json.bots as BotWire[]
    const resident = bots.find(bot => bot.id === RESIDENT_BOT_ID)
    expect(resident).toMatchObject({ hidden: true, builtin: true })
  })

  it('cannot be deleted', async () => {
    const { status, json } = await callRoute(routes, 'delete', { id: RESIDENT_BOT_ID })
    expect(status).toBe(403)
    expect(json.error).toContain('built-in')
  })

  it('registers its agent preset so a session can bind it', async () => {
    // Boot preset registration runs in the background sync loop; wait for it.
    await vi.waitFor(async () => {
      const preset = await ctx.agentPresets.resolve(RESIDENT_BOT_ID)
      expect(preset.id).toBe(RESIDENT_BOT_ID)
    })
  })

  it('keeps its preset out of the picker roster while direct resolution still works', async () => {
    await vi.waitFor(async () => {
      const roster = await ctx.agentPresets.remoteExportList()
      expect(roster.presets.some(preset => preset.id === RESIDENT_BOT_ID)).toBe(false)
      expect(roster.presets.some(preset => preset.id === BUILTIN_BOT_ID)).toBe(true)
      expect(roster.unavailable?.[RESIDENT_BOT_ID]).toMatchObject({ name: '超级助手后台' })
    })
    const preset = await ctx.agentPresets.resolve(RESIDENT_BOT_ID)
    expect(preset.id).toBe(RESIDENT_BOT_ID)
  })
})

describe('botAgent service', () => {
  it('lists visible bots with the built-in super assistant first for other plugins', async () => {
    const created = await callRoute(routes, 'create', draft('Helper'))
    const service = ctx.get('botAgent') as { listAgents?: () => Array<{ id: string; name: string }> }
    const agents = service.listAgents?.() ?? []
    expect(agents[0]).toEqual({ id: BUILTIN_BOT_ID, name: '超级助手' })
    expect(agents.some(agent => agent.id === RESIDENT_BOT_ID)).toBe(false)
    expect(agents.some(agent => (
      agent.id === (created.json.bot as BotWire).id && agent.name === 'Helper'
    ))).toBe(true)
  })
})

describe('CRUD', () => {
  it('creates a custom bot, registers its preset, and persists the record', async () => {
    const created = await callRoute(routes, 'create', draft('Helper'))
    expect(created.status).toBe(200)
    const bot = created.json.bot as BotWire
    expect(bot.id).toMatch(/^bot-[0-9a-f]{12}$/)
    expect(bot.builtin).toBe(false)
    expect(bot.preset.identity).toBe('I am Helper')
    const roster = await ctx.agentPresets.list()
    expect(roster.some(preset => preset.id === bot.id)).toBe(true)
    const stored = ctx.storageDomain.get('agents')!.table('bots').get(bot.id as never)
    expect(stored).toMatchObject({ name: 'Helper' })
  })

  it('reads one bot and refuses an unknown id', async () => {
    const created = await callRoute(routes, 'create', draft('Helper'))
    const id = (created.json.bot as BotWire).id
    expect((await callRoute(routes, 'get', { id })).json.bot).toMatchObject({ id })
    expect((await callRoute(routes, 'get', { id: 'bot-missing' })).status).toBe(404)
  })

  it('updates editable fields and keeps id, createdAt, and builtin', async () => {
    const created = await callRoute(routes, 'create', draft('Helper'))
    const before = created.json.bot as BotWire
    const updated = await callRoute(routes, 'update', { id: before.id, ...draft('Renamed'), summary: 'new' })
    expect(updated.json.bot).toMatchObject({ id: before.id, createdAt: before.createdAt, builtin: false, name: 'Renamed', summary: 'new' })
  })

  it('deletes a custom bot and disposes its preset', async () => {
    const created = await callRoute(routes, 'create', draft('Helper'))
    const id = (created.json.bot as BotWire).id
    expect((await callRoute(routes, 'delete', { id })).status).toBe(200)
    expect((await callRoute(routes, 'get', { id })).status).toBe(404)
    const roster = await ctx.agentPresets.list()
    expect(roster.some(preset => preset.id === id)).toBe(false)
  })

  it('refuses an unknown delete and a create without a name', async () => {
    expect((await callRoute(routes, 'delete', { id: 'bot-missing' })).status).toBe(404)
    expect((await callRoute(routes, 'create', { avatar: 'a', preset: {} })).status).toBe(400)
  })

  it('applies policy defaults when the draft omits them', async () => {
    const created = await callRoute(routes, 'create', draft('Helper'))
    expect(created.json.bot).toMatchObject({
      kbScope: { mode: 'all', paths: [] }, skillPolicy: { mode: 'all', list: [] }, toolPolicy: { mode: 'all', list: [] },
    })
  })
})

describe('composition route', () => {
  it('answers the universe read under all when no id or template is given', async () => {
    const { status, json } = await callRoute(routes, 'composition', {})
    expect(status).toBe(200)
    const composition = json.composition as { tools: { mode: string; enabled: string[] }; skills: { mode: string; enabled: string[] } }
    expect(composition.tools.mode).toBe('all')
    expect(Array.isArray(composition.tools.enabled)).toBe(true)
    expect(composition.skills.mode).toBe('all')
    expect(Array.isArray(composition.skills.enabled)).toBe(true)
  })

  it('reports a stored deny list as excluded names', async () => {
    const created = await callRoute(routes, 'create', { ...draft('Helper'), toolPolicy: { mode: 'deny', list: ['bash'] } })
    const id = (created.json.bot as { id: string }).id
    const { json } = await callRoute(routes, 'composition', { id })
    const tools = (json.composition as { tools: { mode: string; excluded: string[] } }).tools
    expect(tools.mode).toBe('deny')
    expect(tools.excluded).toContain('bash')
  })

  it('still refuses an unknown bot id', async () => {
    expect((await callRoute(routes, 'composition', { id: 'bot-missing' })).status).toBe(404)
  })
})

describe('in-session dispatch', () => {
  it('refuses an unknown bot', async () => {
    const { status } = await callRoute(routes, 'dispatch', { sessionId: 'session-x', botId: 'bot-missing', text: 'task' })
    expect(status).toBe(404)
  })

  it('refuses when the subagent service is unavailable', async () => {
    const { status, json } = await callRoute(routes, 'dispatch', { sessionId: 'session-x', botId: BUILTIN_BOT_ID, text: 'task' })
    expect(status).toBe(503)
    expect(json.error).toContain('subagent')
  })

  it('refuses a session with no live agent', async () => {
    ctx.provide('subagents', { startActivation: vi.fn(), resolveMaxDepth: () => 1 } as never)
    const { status } = await callRoute(routes, 'dispatch', { sessionId: 'session-missing', botId: BUILTIN_BOT_ID, text: 'task' })
    expect(status).toBe(409)
  })

  it('spawns the bot preset under the live parent with parent delivery', async () => {
    const startActivation = vi.fn(async (_spec: Record<string, unknown>) => ({ childId: 'session-child', name: 'agent-1' }))
    ctx.provide('subagents', { startActivation, resolveMaxDepth: () => 1 } as never)
    const handle = await ctx.agents.create({
      sessionId: brandString<SessionId>('session-parent'),
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    try {
      const { status, json } = await callRoute(routes, 'dispatch', {
        sessionId: 'session-parent', botId: BUILTIN_BOT_ID, text: 'do the task',
      })
      expect(status).toBe(200)
      expect(json).toMatchObject({ childId: 'session-child', name: 'agent-1' })
      expect(startActivation).toHaveBeenCalledTimes(1)
      const spec = startActivation.mock.calls[0]![0]
      expect(spec.parent).toBe(handle.agent)
      const { parent: _parent, ...rest } = spec
      expect(rest).toMatchObject({
        provider: 'spawn',
        agentPreset: BUILTIN_BOT_ID,
        agentId: BUILTIN_BOT_ID,
        delivery: 'parent',
        label: '超级助手',
        prompt: [{ type: 'text', text: 'do the task' }],
      })
    } finally {
      await handle.dispose()
    }
  })
})

describe('bot summary blurb', () => {
  it('seeds the built-in with a user-facing summary', async () => {
    const { json } = await callRoute(routes, 'get', { id: BUILTIN_BOT_ID })
    expect((json.bot as BotWire).summary).toContain('记忆优先')
  })

  it('stores a custom summary and keeps it when an update omits it', async () => {
    const created = await callRoute(routes, 'create', { ...draft('Helper'), summary: '一句话简介' })
    const id = (created.json.bot as BotWire).id
    expect((created.json.bot as BotWire).summary).toBe('一句话简介')
    const updated = await callRoute(routes, 'update', { id, ...draft('Renamed') })
    expect((updated.json.bot as BotWire).summary).toBe('一句话简介')
    expect((updated.json.bot as BotWire).name).toBe('Renamed')
  })
})
