/**
 * Policy enforcement coverage: a bot's toolPolicy masks the inherited tool surface
 * (invisible AND uncallable), its kbScope guards knowledge-base file paths at
 * execution, and the pure decision helpers are checked directly. This is the
 * model-visible evidence that a narrowed bot does not leak the tools it denies.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import { callRoute, harness } from './harness.ts'
import { BUILTIN_BOT_ID } from '../src/builtin.ts'
import { kbScopeDenial, toolRestrictionFilter } from '../src/policy.ts'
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

async function createBot(over: Record<string, unknown>): Promise<BotWire> {
  const created = await callRoute(routes, 'create', {
    name: 'Helper', avatar: 'robot', preset: { identity: 'X', duties: '', workStyle: '', replyStyle: '' }, ...over,
  })
  return created.json.bot as BotWire
}

const names = (agent: Awaited<ReturnType<typeof agentOn>>): string[] => ctx.tools.getAll(agent).map(tool => tool.name)

async function exec(agent: Awaited<ReturnType<typeof agentOn>>, name: string, args: Record<string, unknown> = {}) {
  const result = await ctx.tools.execute({
    calls: [{ type: 'tool-call', id: brandString<ToolCallId>(`call-${name}`), name, arguments: JSON.stringify(args) }],
    signal: new AbortController().signal,
    agent,
  })
  return result.results[0]!.result
}

describe('bot toolPolicy enforcement', () => {
  it('deny hides the named tool and refuses its execution, keeping the rest', async () => {
    const bot = await createBot({ toolPolicy: { mode: 'deny', list: ['base-tool'] } })
    const agent = await agentOn('deny-session', bot.id)
    expect(names(agent)).toContain('extra-tool')
    expect(names(agent)).not.toContain('base-tool')
    expect((await exec(agent, 'base-tool')).error?.info?.code).toBe('UNKNOWN_TOOL')
    expect(await exec(agent, 'extra-tool')).toMatchObject({ isError: false, value: 'extra-tool' })
  })

  it('allow keeps only the named tools and refuses every other inherited tool', async () => {
    const bot = await createBot({ toolPolicy: { mode: 'allow', list: ['base-tool'] } })
    const agent = await agentOn('allow-session', bot.id)
    expect(names(agent)).toContain('base-tool')
    expect(names(agent)).not.toContain('extra-tool')
    expect((await exec(agent, 'extra-tool')).error?.info?.code).toBe('UNKNOWN_TOOL')
    expect(await exec(agent, 'base-tool')).toMatchObject({ isError: false, value: 'base-tool' })
  })

  it('allow naming nothing the composition offers hides every inherited tool', async () => {
    const bot = await createBot({ toolPolicy: { mode: 'allow', list: ['ghost'] } })
    const agent = await agentOn('allow-ghost-session', bot.id)
    expect(names(agent)).not.toContain('base-tool')
    expect(names(agent)).not.toContain('extra-tool')
    expect((await exec(agent, 'base-tool')).error?.info?.code).toBe('UNKNOWN_TOOL')
  })

  it('an unrestricted bot keeps the base tool surface', async () => {
    const bot = await createBot({})
    const agent = await agentOn('all-session', bot.id)
    expect(names(agent)).toContain('base-tool')
    expect(names(agent)).toContain('extra-tool')
  })

  it('does not mask agents on other compositions', async () => {
    await createBot({ toolPolicy: { mode: 'deny', list: ['base-tool'] } })
    const base = await agentOn('base-session', 'base')
    const builtin = await agentOn('super-session', BUILTIN_BOT_ID)
    expect(names(base)).toContain('base-tool')
    expect(names(builtin)).toContain('base-tool')
  })

  it('enforces the bot named by the Session header agentId even when the composed preset is another one', async () => {
    const bot = await createBot({ toolPolicy: { mode: 'deny', list: ['base-tool'] } })
    const agent = await agentOn('header-bound-session', 'base', { agentId: bot.id })
    expect(names(agent)).toContain('extra-tool')
    expect(names(agent)).not.toContain('base-tool')
    expect((await exec(agent, 'base-tool')).error?.info?.code).toBe('UNKNOWN_TOOL')
  })
})

describe('bot kbScope enforcement', () => {
  it('include admits paths under the scope and guards the rest at execution', async () => {
    const bot = await createBot({ kbScope: { mode: 'include', paths: ['global/制度'] } })
    const agent = await agentOn('kb-include-session', bot.id)
    expect(await exec(agent, 'kb_file_write', { path: 'global/制度/a.md', content: 'x' })).toMatchObject({ isError: false })
    const denied = await exec(agent, 'kb_file_write', { path: 'personal/secret.md', content: 'x' })
    expect(denied.isError).toBe(true)
    expect(denied.error?.message).toContain('knowledge scope')
  })

  it('exclude guards paths under the excluded prefix', async () => {
    const bot = await createBot({ kbScope: { mode: 'exclude', paths: ['personal'] } })
    const agent = await agentOn('kb-exclude-session', bot.id)
    expect(await exec(agent, 'kb_file_write', { path: 'global/a.md', content: 'x' })).toMatchObject({ isError: false })
    const denied = await exec(agent, 'kb_file_write', { path: 'personal/secret.md', content: 'x' })
    expect(denied.isError).toBe(true)
  })
})

describe('toolRestrictionFilter', () => {
  const known = new Set(['base-tool', 'extra-tool'])
  it('all and an empty deny list impose no mask', () => {
    expect(toolRestrictionFilter({ mode: 'all', list: [] }, known)).toBeUndefined()
    expect(toolRestrictionFilter({ mode: 'deny', list: [] }, known)).toBeUndefined()
  })
  it('deny passes the list through unchanged', () => {
    expect(toolRestrictionFilter({ mode: 'deny', list: ['base-tool', 'ghost'] }, known)).toEqual({ deny: ['base-tool', 'ghost'] })
  })
  it('allow intersects the live tool universe', () => {
    expect(toolRestrictionFilter({ mode: 'allow', list: ['base-tool', 'ghost'] }, known)).toEqual({ allow: ['base-tool'] })
    expect(toolRestrictionFilter({ mode: 'allow', list: [] }, known)).toEqual({ allow: [] })
  })
})

describe('kbScopeDenial', () => {
  it('all never denies', () => {
    expect(kbScopeDenial({ mode: 'all', paths: [] }, 'kb_file_write', { path: 'personal/x' })).toBeUndefined()
  })
  it('include admits only paths under a listed prefix', () => {
    const scope = { mode: 'include' as const, paths: ['global/制度'] }
    expect(kbScopeDenial(scope, 'kb_file_write', { path: 'global/制度/a.md' })).toBeUndefined()
    expect(kbScopeDenial(scope, 'kb_file_write', { path: 'global/制度' })).toBeUndefined()
    expect(kbScopeDenial(scope, 'kb_file_write', { path: 'global/其他/a.md' })).toContain('knowledge scope')
  })
  it('exclude denies paths under a listed prefix', () => {
    const scope = { mode: 'exclude' as const, paths: ['personal'] }
    expect(kbScopeDenial(scope, 'kb_file_write', { path: 'personal/x.md' })).toContain('knowledge scope')
    expect(kbScopeDenial(scope, 'kb_file_write', { path: 'global/x.md' })).toBeUndefined()
  })
  it('checks both endpoints of a move', () => {
    const scope = { mode: 'include' as const, paths: ['global'] }
    expect(kbScopeDenial(scope, 'kb_file_move', { from: 'global/a.md', to: 'personal' })).toContain('knowledge scope')
  })
  it('refuses a whole-tree extract under a narrowed scope', () => {
    expect(kbScopeDenial({ mode: 'exclude', paths: ['personal'] }, 'kb_file_extract', {})).toContain('whole-tree')
  })
  it('leaves non-knowledge tools alone', () => {
    expect(kbScopeDenial({ mode: 'include', paths: ['global'] }, 'base-tool', { path: 'personal/x' })).toBeUndefined()
  })
})
