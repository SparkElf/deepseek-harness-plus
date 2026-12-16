/**
 * Self-profile coverage over the real composition: the two tools read and write
 * the calling bot's durable profile, a write refreshes the preset document new
 * sessions compose from, the bot's toolPolicy masks the tools, and callers
 * outside a bot session are refused. The legacy built-in seed upgrades on boot.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import { callRoute, harness } from './harness.ts'
import { BUILTIN_BOT_ID, BUILTIN_SUMMARY, builtinPreset, isUnsetBuiltinSummary, upgradeLegacyBuiltin } from '../src/builtin.ts'
import { readBaseDocument } from '../src/presets.ts'
import { descriptorOf } from '@deepseek-ai/dsh-storage-domain'
import { agentsDomain, botSchema, EMPTY_SELF_PROFILE, type Bot, type BotId } from '../src/storage.ts'
import type { BotWire } from '../src/api.ts'

let ctx: Context
let routes: WebRoute[]

beforeEach(async () => { ({ ctx, routes } = await harness()) })
afterEach(async () => { await ctx.fiber.dispose() })

async function agentOn(id: string, presetId: string, meta?: { agentId?: string }) {
  const handle = await ctx.agents.create({
    sessionId: brandString<SessionId>(id),
    ...meta === undefined ? {} : { meta },
    setup: async (agentCtx: Context) => { await ctx.agentPresets.mount(agentCtx, presetId) },
  })
  return handle.agent
}

async function exec(agent: Awaited<ReturnType<typeof agentOn>>, name: string, args: Record<string, unknown> = {}) {
  const result = await ctx.tools.execute({
    calls: [{ type: 'tool-call', id: brandString<ToolCallId>(`call-${name}`), name, arguments: JSON.stringify(args) }],
    signal: new AbortController().signal,
    agent,
  })
  return result.results[0]!.result
}

const storedBot = (id: string): Bot => ctx.storageDomain.get('agents')!.table('bots').get(brandString<BotId>(id)) as Bot

describe('bot_self_profile_get', () => {
  it('is visible on a bot session and reads the empty seed profile', async () => {
    const agent = await agentOn('profile-get-session', BUILTIN_BOT_ID)
    expect(ctx.tools.getAll(agent).map(tool => tool.name)).toContain('bot_self_profile_get')
    const result = await exec(agent, 'bot_self_profile_get')
    expect(result).toMatchObject({ isError: false, value: { botId: BUILTIN_BOT_ID, name: '超级助手', selfProfile: EMPTY_SELF_PROFILE } })
  })

  it('refuses a session that runs no bot preset', async () => {
    const agent = await agentOn('profile-base-session', 'base')
    const result = await exec(agent, 'bot_self_profile_get')
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe('TOOL_CONTEXT_UNAVAILABLE')
  })

  it('resolves the bot from the Session header agentId even when the composed preset differs', async () => {
    const agent = await agentOn('profile-header-bound-session', 'base', { agentId: BUILTIN_BOT_ID })
    const result = await exec(agent, 'bot_self_profile_get')
    expect(result).toMatchObject({ isError: false, value: { botId: BUILTIN_BOT_ID, name: '超级助手' } })
  })
})

describe('bot_self_profile_update', () => {
  it('persists the structured fields with a reason and reads back through get', async () => {
    const agent = await agentOn('profile-update-session', BUILTIN_BOT_ID)
    const updated = await exec(agent, 'bot_self_profile_update', { address: '老板', verbosity: '结论先行，三句以内', reason: '用户要求称呼老板并简短回复' })
    expect(updated).toMatchObject({
      isError: false,
      value: {
        botId: BUILTIN_BOT_ID,
        selfProfile: { ...EMPTY_SELF_PROFILE, address: '老板', verbosity: '结论先行，三句以内' },
        updatedFields: ['address', 'verbosity'],
        reason: '用户要求称呼老板并简短回复',
      },
    })
    expect(storedBot(BUILTIN_BOT_ID).selfProfile).toMatchObject({ address: '老板', verbosity: '结论先行，三句以内' })
    const read = await exec(agent, 'bot_self_profile_get')
    expect(read.value).toMatchObject({ selfProfile: { address: '老板', verbosity: '结论先行，三句以内' } })
  })

  it('merges a partial update and clears a field with an empty string', async () => {
    const agent = await agentOn('profile-merge-session', BUILTIN_BOT_ID)
    await exec(agent, 'bot_self_profile_update', { address: '老板', taboos: '不谈政治', reason: '用户设定' })
    await exec(agent, 'bot_self_profile_update', { verbosity: '详细展开', reason: '用户改口要详细' })
    expect(storedBot(BUILTIN_BOT_ID).selfProfile).toMatchObject({ address: '老板', taboos: '不谈政治', verbosity: '详细展开' })
    await exec(agent, 'bot_self_profile_update', { taboos: '', reason: '用户撤销禁忌' })
    expect(storedBot(BUILTIN_BOT_ID).selfProfile.taboos).toBe('')
  })

  it('requires a reason and at least one profile field', async () => {
    const agent = await agentOn('profile-invalid-session', BUILTIN_BOT_ID)
    const noReason = await exec(agent, 'bot_self_profile_update', { address: '老板' })
    expect(noReason.error?.info?.code).toBe('INVALID_ARGS')
    const emptyReason = await exec(agent, 'bot_self_profile_update', { address: '老板', reason: '  ' })
    expect(emptyReason.error?.info?.code).toBe('INVALID_ARGS')
    const noField = await exec(agent, 'bot_self_profile_update', { reason: '没有字段' })
    expect(noField.error?.info?.code).toBe('INVALID_ARGS')
    expect(storedBot(BUILTIN_BOT_ID).selfProfile).toEqual(EMPTY_SELF_PROFILE)
  })

  it('refreshes the preset document so a new session composes the profile', async () => {
    const agent = await agentOn('profile-inject-session', BUILTIN_BOT_ID)
    await exec(agent, 'bot_self_profile_update', { address: '老板', reason: '用户要求' })
    const document = await ctx.agentPresets.readDocument(BUILTIN_BOT_ID)
    expect(document.content).toContain('自身画像（selfProfile）')
    expect(document.content).toContain('称呼用户：老板')
    const fresh = await agentOn('profile-inject-fresh-session', BUILTIN_BOT_ID)
    expect(ctx.agentPresets.composedPreset(fresh.ctx)).toBe(BUILTIN_BOT_ID)
  })

  it('is masked by the bot toolPolicy like any inherited tool', async () => {
    const created = await callRoute(routes, 'create', {
      name: 'Narrow', avatar: 'robot', preset: { identity: 'X', duties: '', workStyle: '', replyStyle: '' },
      summary: '', toolPolicy: { mode: 'deny', list: ['bot_self_profile_get', 'bot_self_profile_update'] },
    })
    const bot = created.json.bot as BotWire
    const agent = await agentOn('profile-denied-session', bot.id)
    const names = ctx.tools.getAll(agent).map(tool => tool.name)
    expect(names).not.toContain('bot_self_profile_get')
    expect(names).not.toContain('bot_self_profile_update')
    expect((await exec(agent, 'bot_self_profile_update', { address: '老板', reason: 'x' })).error?.info?.code).toBe('UNKNOWN_TOOL')
  })
})

describe('self-profile persistence through CRUD', () => {
  it('keeps the stored profile when an update draft omits it and accepts an explicit edit', async () => {
    const agent = await agentOn('profile-crud-session', BUILTIN_BOT_ID)
    await exec(agent, 'bot_self_profile_update', { address: '老板', reason: '用户要求' })
    const renamed = await callRoute(routes, 'update', {
      id: BUILTIN_BOT_ID, name: '超级助手', avatar: 'super',
      preset: builtinPreset(), summary: '最懂用户的私人助理',
    })
    expect((renamed.json.bot as BotWire).selfProfile.address).toBe('老板')
    const edited = await callRoute(routes, 'update', {
      id: BUILTIN_BOT_ID, name: '超级助手', avatar: 'super',
      preset: builtinPreset(), summary: '最懂用户的私人助理',
      selfProfile: { ...EMPTY_SELF_PROFILE, address: '李老师' },
    })
    expect((edited.json.bot as BotWire).selfProfile.address).toBe('李老师')
    expect(storedBot(BUILTIN_BOT_ID).selfProfile.address).toBe('李老师')
  })

  it('reads an older row without selfProfile through the schema defaults', () => {
    const legacy = botSchema.parse({
      id: 'bot-old', name: 'Old', avatar: 'robot',
      preset: { identity: '', duties: '', workStyle: '', replyStyle: '' },
      createdAt: 0,
    })
    expect(legacy.selfProfile).toEqual(EMPTY_SELF_PROFILE)
  })
})

describe('legacy built-in upgrade', () => {
  const legacyRow = botSchema.parse({
    id: BUILTIN_BOT_ID, name: '超级助手', avatar: 'super',
    preset: { identity: 'You are a coding agent powered by the {{model}} model.', duties: '', workStyle: '', replyStyle: '' },
    retrievalSummary: '通用主助手', createdAt: 0, builtin: true,
  })

  it('upgrades an untouched legacy seed on boot', async () => {
    expect(legacyRow.summary).toBe('通用主助手')
    await ctx.fiber.dispose()
    ;({ ctx, routes } = await harness(async (bootCtx) => {
      // Seed the exact old row shape (retrievalSummary, no selfProfile/summary);
      // the boot must fold the retired field into summary, upgrade the persona,
      // and reseed the retired blurb to the current one.
      const { id, name, avatar, preset, createdAt, builtin } = legacyRow
      const kv = bootCtx.storage.backend.get('fixture').kv!
      const unit = await kv.open(descriptorOf(agentsDomain))
      await unit.putRecord('bots', id, { id, name, avatar, preset, retrievalSummary: '通用主助手', createdAt, builtin })
      await unit.close()
    }))
    // The boot effect registers routes and presets asynchronously; the preset
    // registration is the last step, so waiting it out settles the whole boot.
    await readBaseDocument(ctx, BUILTIN_BOT_ID, 10_000)
    const { json } = await callRoute(routes, 'get', { id: BUILTIN_BOT_ID })
    const bot = json.bot as BotWire
    expect(bot.preset.identity).toContain('最懂用户的私人助理')
    expect(bot.preset.duties).toContain('memory_search')
    expect(bot.summary).toBe(BUILTIN_SUMMARY)
    expect('retrievalSummary' in bot).toBe(false)
    expect(bot.selfProfile).toEqual(EMPTY_SELF_PROFILE)
  })

  it('never overwrites a configured persona', () => {
    expect(upgradeLegacyBuiltin(legacyRow)).toMatchObject({ preset: builtinPreset() })
    expect(upgradeLegacyBuiltin(legacyRow)?.summary).toBe(BUILTIN_SUMMARY)
    const configured = { ...legacyRow, preset: { ...legacyRow.preset, duties: '自定义职责' } }
    expect(upgradeLegacyBuiltin(configured)).toBeUndefined()
    const customSummary = { ...legacyRow, summary: '我的摘要' }
    expect(upgradeLegacyBuiltin(customSummary)?.summary).toBe('我的摘要')
  })
})

describe('retired built-in summary normalization', () => {
  // Boot the real composition over a pre-seeded built-in record whose persona
  // is already current, mirroring a deployment that skipped the intermediate
  // releases: the retired blurb arrived in `summary` through the fold migration.
  const seedAndBoot = async (summary: string): Promise<BotWire> => {
    await ctx.fiber.dispose()
    ;({ ctx, routes } = await harness(async (bootCtx) => {
      const kv = bootCtx.storage.backend.get('fixture').kv!
      const unit = await kv.open(descriptorOf(agentsDomain))
      await unit.putRecord('bots', BUILTIN_BOT_ID, {
        id: BUILTIN_BOT_ID, name: '超级助手', avatar: 'super',
        preset: builtinPreset(), summary, createdAt: 0, builtin: true,
      })
      await unit.close()
    }))
    await readBaseDocument(ctx, BUILTIN_BOT_ID, 10_000)
    const { json } = await callRoute(routes, 'get', { id: BUILTIN_BOT_ID })
    return json.bot as BotWire
  }

  it('reseeds the original retired blurb on a current-persona record', async () => {
    const bot = await seedAndBoot('通用主助手')
    expect(bot.summary).toBe(BUILTIN_SUMMARY)
    expect(bot.preset.identity).toContain('最懂用户的私人助理')
  })

  it('reseeds the intermediate retired blurb', async () => {
    const bot = await seedAndBoot('最懂用户的私人助理')
    expect(bot.summary).toBe(BUILTIN_SUMMARY)
  })

  it('keeps a user-configured summary verbatim', async () => {
    const bot = await seedAndBoot('我的自定义简介')
    expect(bot.summary).toBe('我的自定义简介')
  })

  it('keeps the current blurb and the stored record intact', async () => {
    const bot = await seedAndBoot(BUILTIN_SUMMARY)
    expect(bot.summary).toBe(BUILTIN_SUMMARY)
    expect(storedBot(BUILTIN_BOT_ID).createdAt).toBe(0)
    expect(storedBot(BUILTIN_BOT_ID).preset).toEqual(builtinPreset())
  })

  it('fills an empty summary', async () => {
    const bot = await seedAndBoot('')
    expect(bot.summary).toBe(BUILTIN_SUMMARY)
  })

  it('classifies unset versus chosen summaries', () => {
    expect(isUnsetBuiltinSummary('')).toBe(true)
    expect(isUnsetBuiltinSummary('通用主助手')).toBe(true)
    expect(isUnsetBuiltinSummary('最懂用户的私人助理')).toBe(true)
    expect(isUnsetBuiltinSummary(BUILTIN_SUMMARY)).toBe(false)
    expect(isUnsetBuiltinSummary('我的自定义简介')).toBe(false)
  })
})
