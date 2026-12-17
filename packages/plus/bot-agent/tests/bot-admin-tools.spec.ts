/**
 * Bot-admin model tools: registration under the hidden `bot-admin` group, the
 * agent-authoring skill reference unlocking it, a create/list/update/delete
 * round trip over the shared CRUD operations (same validation and preset
 * refresh as the HTTP routes), and the built-in delete guard.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { harness } from './harness.ts'
import { BUILTIN_BOT_ID, RESIDENT_BOT_ID } from '../src/builtin.ts'
import { BOT_ADMIN_TOOL_DISCLOSURE, BOT_ADMIN_TOOL_GROUP } from '../src/bot-admin-tools.ts'
import type { BotWire } from '../src/api.ts'

let ctx: Context

beforeEach(async () => { ({ ctx } = await harness()) })
afterEach(async () => { await ctx.fiber.dispose() })

const TOOL_NAMES = ['bot_list', 'bot_create', 'bot_update', 'bot_delete'] as const

function tool(name: typeof TOOL_NAMES[number]): ToolDefinition {
  const definition = ctx.tools.getAll().find(item => item.name === name)
  if (definition === undefined) throw new Error(`missing tool ${name}`)
  return definition
}

const exec = {} as never

describe('bot-admin tool registration', () => {
  it('registers every tool hidden under the bot-admin group with the skill disclosure', () => {
    for (const name of TOOL_NAMES) {
      const definition = tool(name)
      expect(definition.group).toBe(BOT_ADMIN_TOOL_GROUP)
      expect(definition.disclosure).toEqual(BOT_ADMIN_TOOL_DISCLOSURE)
      expect(definition.disclosure).toEqual({ default: 'hidden', unlockBy: ['skill:agent-authoring'] })
    }
  })

  it('keeps the tools hidden until the agent-authoring tools reference is read', async () => {
    const handle = await ctx.agents.create({
      sessionId: brandString<SessionId>('admin-unlock-session'),
      setup: async (agentCtx: Context) => { await ctx.agentPresets.mount(agentCtx, 'base') },
    })
    const agent = handle.agent
    const visible = (): string[] => ctx.tools.getAll(agent).map(item => item.name)
    expect(visible()).not.toContain('bot_list')
    agent.session.append('skill/invocation', { name: 'agent-authoring', via: 'tool' })
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(visible()).not.toContain('bot_list')
    agent.session.append('skill/reference-read', { name: 'agent-authoring', ref: 'references/tools.md' })
    await vi.waitFor(() => { expect(visible()).toContain('bot_list') })
    expect(visible()).toEqual(expect.arrayContaining([...TOOL_NAMES]))
    await handle.dispose()
  })
})

describe('bot-admin tool round trip', () => {
  it('creates, lists, updates, and deletes a bot through the shared CRUD operations', async () => {
    const created = await tool('bot_create').execute({
      name: '答疑助手',
      avatar: 'robot',
      summary: '回答产品使用问题',
      preset: { identity: '我是答疑助手', duties: '答疑' },
      kbScope: { mode: 'include', paths: ['docs'] },
      skillPolicy: { mode: 'allow', list: ['agent-authoring'] },
      toolPolicy: { mode: 'deny', list: ['bash'] },
    }, exec) as { bot: BotWire }
    expect(created.bot.id).toMatch(/^bot-[0-9a-f]{12}$/)
    expect(created.bot).toMatchObject({
      name: '答疑助手',
      avatar: 'robot',
      builtin: false,
      hidden: false,
      summary: '回答产品使用问题',
      preset: { identity: '我是答疑助手', duties: '答疑', workStyle: '', replyStyle: '' },
      kbScope: { mode: 'include', paths: ['docs'] },
      skillPolicy: { mode: 'allow', list: ['agent-authoring'] },
      toolPolicy: { mode: 'deny', list: ['bash'] },
    })
    expect(created.bot.memoryPolicy?.proactive).toBe(true)
    expect(created.bot.memoryPolicy?.taskIds.length).toBeGreaterThan(0)
    expect(await ctx.agentPresets.readDocument(created.bot.id).then(doc => doc.content)).toContain('我是答疑助手')

    const listed = await tool('bot_list').execute({}, exec) as { count: number; bots: BotWire[] }
    expect(listed.count).toBe(listed.bots.length)
    expect(listed.bots.map(bot => bot.id)).toContain(created.bot.id)
    expect(listed.bots[0]).toMatchObject({ id: BUILTIN_BOT_ID, builtin: true })
    expect(listed.bots.find(bot => bot.id === RESIDENT_BOT_ID)).toMatchObject({ hidden: true, builtin: true })

    // Full-update semantics: omitted preset/policies fall back to defaults,
    // while an omitted summary/selfProfile/memoryPolicy keeps the stored value.
    const updated = await tool('bot_update').execute({
      id: created.bot.id,
      name: '改名助手',
      avatar: 'spark',
      summary: '新简介',
    }, exec) as { bot: BotWire }
    expect(updated.bot).toMatchObject({
      id: created.bot.id,
      name: '改名助手',
      avatar: 'spark',
      summary: '新简介',
      preset: { identity: '', duties: '', workStyle: '', replyStyle: '' },
      kbScope: { mode: 'all', paths: [] },
      skillPolicy: { mode: 'all', list: [] },
      toolPolicy: { mode: 'all', list: [] },
      builtin: false,
    })
    const kept = await tool('bot_update').execute({
      id: created.bot.id,
      name: '再改助手',
      avatar: 'spark',
    }, exec) as { bot: BotWire }
    expect(kept.bot.summary).toBe('新简介')

    const removed = await tool('bot_delete').execute({ id: created.bot.id }, exec)
    expect(removed).toEqual({ ok: true, id: created.bot.id })
    const after = await tool('bot_list').execute({}, exec) as { bots: BotWire[] }
    expect(after.bots.some(bot => bot.id === created.bot.id)).toBe(false)
    expect((await ctx.agentPresets.list()).some(preset => preset.id === created.bot.id)).toBe(false)
  })

  it('defaults avatar to super and applies schema defaults on create', async () => {
    const created = await tool('bot_create').execute({ name: '默认助手' }, exec) as { bot: BotWire }
    expect(created.bot).toMatchObject({
      name: '默认助手',
      avatar: 'super',
      summary: '',
      preset: { identity: '', duties: '', workStyle: '', replyStyle: '' },
      kbScope: { mode: 'all', paths: [] },
      skillPolicy: { mode: 'all', list: [] },
      toolPolicy: { mode: 'all', list: [] },
    })
  })

  it('validates fields like the HTTP create and update routes', async () => {
    await expect(tool('bot_create').execute({ name: '' }, exec)).rejects.toThrow()
    await expect(tool('bot_create').execute({ name: '坏策略', kbScope: { mode: 'bogus', paths: [] } }, exec)).rejects.toThrow()
    await expect(tool('bot_update').execute({ id: 'bot-missing', name: '不存在', avatar: 'robot' }, exec))
      .rejects.toThrow('unknown bot')
    await expect(tool('bot_update').execute({ id: 'bot-x' }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(tool('bot_create').execute({ avatar: 'robot' }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
  })

  it('refuses to delete built-in bots and unknown ids', async () => {
    await expect(tool('bot_delete').execute({ id: BUILTIN_BOT_ID }, exec))
      .rejects.toThrow('the built-in assistant cannot be deleted')
    await expect(tool('bot_delete').execute({ id: RESIDENT_BOT_ID }, exec))
      .rejects.toThrow('the built-in assistant cannot be deleted')
    await expect(tool('bot_delete').execute({ id: 'bot-missing' }, exec))
      .rejects.toThrow('unknown bot')
  })
})
