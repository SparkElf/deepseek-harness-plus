/**
 * Real-composition coverage: a bot's preset is the base composition with the
 * bot's persona, and an agent composed from it sees the bot's prompt and the
 * base tools. This is the model-visible evidence that the duplicate-then-edit
 * composition copy and the durable preset binding work end to end.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { assembleContextFor } from '@deepseek-ai/dsh-agent'
import { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { callRoute, harness } from './harness.ts'
import { BUILTIN_BOT_ID } from '../src/builtin.ts'
import type { BotWire } from '../src/api.ts'

let ctx: Context
let routes: WebRoute[]

beforeEach(async () => { ({ ctx, routes } = await harness()) })
afterEach(async () => { await ctx.fiber.dispose() })

async function agentOn(id: string, presetId: string) {
  const handle = await ctx.agents.create({
    sessionId: brandString<SessionId>(id),
    setup: async (agentCtx: Context) => { await ctx.agentPresets.mount(agentCtx, presetId) },
  })
  return handle.agent
}

describe('bot preset composition', () => {
  it('composes an agent with the bot persona and the base tools', async () => {
    const created = await callRoute(routes, 'create', {
      name: 'Helper', avatar: 'robot', retrievalSummary: 'S',
      preset: { identity: 'BOT PERSONA MARKER', duties: 'DUTY MARKER', workStyle: '', replyStyle: '' },
    })
    const bot = created.json.bot as BotWire
    const document = await ctx.agentPresets.readDocument(bot.id)
    expect(document.content).toContain('BOT PERSONA MARKER')
    const agent = await agentOn('bot-session', bot.id)
    expect(ctx.tools.getAll(agent).map(tool => tool.name)).toContain('base-tool')
    const prompt = renderPrompt(await ctx.systemPrompt.assemble(assembleContextFor(agent)))
    expect(prompt).toContain('BOT PERSONA MARKER')
    expect(prompt).toContain('Duties:')
    expect(prompt).toContain('DUTY MARKER')
    expect(prompt).not.toContain('BASE PERSONA')
  })

  it('composes the built-in assistant with the base persona', async () => {
    const agent = await agentOn('super-session', BUILTIN_BOT_ID)
    expect(ctx.tools.getAll(agent).map(tool => tool.name)).toContain('base-tool')
    expect(ctx.agentPresets.composedPreset(agent.ctx)).toBe(BUILTIN_BOT_ID)
    // The built-in keeps the deployment's coding-agent identity (its {{model}}
    // template interpolates against a live model route, absent in this harness).
    expect((await ctx.agentPresets.readDocument(BUILTIN_BOT_ID)).content).toContain('coding agent')
  })

  it('binds the agent to the bot preset id, the durable session binding', async () => {
    const created = await callRoute(routes, 'create', {
      name: 'Helper', avatar: 'robot', preset: { identity: 'X', duties: '', workStyle: '', replyStyle: '' },
    })
    const bot = created.json.bot as BotWire
    const agent = await agentOn('bound-session', bot.id)
    expect(ctx.agentPresets.composedPreset(agent.ctx)).toBe(bot.id)
  })

  it('refreshes the preset when the bot persona changes, keeping live sessions on their revision', async () => {
    const created = await callRoute(routes, 'create', {
      name: 'Helper', avatar: 'robot', preset: { identity: 'FIRST MARKER', duties: '', workStyle: '', replyStyle: '' },
    })
    const bot = created.json.bot as BotWire
    const agent = await agentOn('live-session', bot.id)
    await callRoute(routes, 'update', { id: bot.id, name: 'Helper', avatar: 'robot', preset: { identity: 'SECOND MARKER', duties: '', workStyle: '', replyStyle: '' } })
    // The live agent keeps the revision it composed from.
    expect(renderPrompt(await ctx.systemPrompt.assemble(assembleContextFor(agent)))).toContain('FIRST MARKER')
    // A new agent composes the refreshed persona.
    const fresh = await agentOn('fresh-session', bot.id)
    expect(renderPrompt(await ctx.systemPrompt.assemble(assembleContextFor(fresh)))).toContain('SECOND MARKER')
  })
})
