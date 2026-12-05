/**
 * Bot agent management — browser half.
 *
 * Contributes the official sidebar entry and the keyed main page it opens, plus
 * the session-row avatar seat occupant. One shared bot store feeds both the page
 * and every row, so a created or edited bot reaches the session list without a
 * second fetch. New sessions bind a bot through the existing preset navigation:
 * the bot's preset id is the durable session binding.
 *
 * @module @sparkelf/dsh-bot-agent/client
 */
import type { Context } from '@deepseek-ai/cordis'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: pull the slot, layout, sidebar, locale, and workspace service merges.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {} from '@deepseek-ai/dsh-client-ui-subagent/client'
// Type-only: pull the trigger registry, session, and workspace service merges.
import type {} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { InputTriggerServiceContract } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SubmitOutcome } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { BotApi } from './api.ts'
import { createBotStore } from './store.ts'
import { BotPanel, type BotPanelInjected } from './BotPanel.tsx'
import { BotPanelIcon } from './BotPanelIcon.tsx'
import { SessionRowAvatar } from './SessionRowAvatar.tsx'
import { createBotMentionSource } from './mention.ts'
import { templateToDraft } from './templates.ts'
import { en, zh, type BotLocaleKey } from './locales.ts'
import type { BotWire } from '../api.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Bot-agent surface copy. */
    'botAgent': BotLocaleKey
  }
}

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** One `@bot` dispatch retaining its target session through the prompt. */
    botDispatch: unknown
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'botAgent'

/** The id shared by the sidebar entry and the main panel it opens. */
export const PANEL_ID = 'bot-agent' as MainPanelId

/** Services required by the registrations, the new-session hop, and `@bot` dispatch. */
export const inject = ['slots', 'locale', 'uiWorkspace', 'inputTriggers', 'sessions', 'workspaces']

/**
 * Contribute the Agents entry, the management page, and the session-row avatar.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'bot-agent: dictionaries')
  const t = ctx.locale.bind(NS)
  const api = new BotApi()
  const handle = createBotStore()
  const instance = handle.create()
  // One shared instance: the page and every avatar row read the same bot list.
  const store: typeof handle = { ...handle, create: () => instance }

  const refresh = async (): Promise<void> => {
    instance.actions.setLoading()
    try {
      instance.actions.setBots(await api.list())
    } catch (error) {
      instance.actions.setError(error instanceof Error ? error.message : String(error))
    }
  }
  const createBot: BotPanelInjected['createBot'] = async (draft) => { const bot = await api.create(draft); await refresh(); return bot }
  const updateBot: BotPanelInjected['updateBot'] = async (id, draft) => { const bot = await api.update(id, draft); await refresh(); return bot }
  const removeBot: BotPanelInjected['removeBot'] = async (id) => { await api.remove(id); await refresh() }
  const startSession: BotPanelInjected['startSession'] = (presetId) => { ctx.uiWorkspace.startSession(undefined, { agentPreset: presetId }) }
  const resolveText: BotPanelInjected['resolveText'] = text => ctx.locale.resolveText(text)
  const addTemplate: BotPanelInjected['addTemplate'] = async (template) => { const bot = await api.create(templateToDraft(template, resolveText)); await refresh(); return bot }
  const injected = (): BotPanelInjected => ({ refresh, createBot, updateBot, removeBot, startSession, resolveText, addTemplate })

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main', key: PANEL_ID, locale: NS, store, inject: injected,
  }, BotPanel))

  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist', id: PANEL_ID, order: 12, label: () => t('panel'), locale: NS,
  }, BotPanelIcon))

  ctx.slots.inject('sidebar.session.row.avatar', () => ctx.slots.register({
    name: 'sidebar.session.row.avatar', id: 'bot-agent', store,
  }, SessionRowAvatar))

  // The same occupant serves the subagent catalog row seat: a tool-spawned child
  // running a bot preset shows that bot's avatar beside its activity badge.
  ctx.slots.inject('subagent.catalog.row.avatar', () => ctx.slots.register({
    name: 'subagent.catalog.row.avatar', id: 'bot-agent', store,
  }, SessionRowAvatar))

  // `@bot` explicit dispatch: route the message to a session running the bot's
  // preset — the workspace's reusable blank under that preset, or a new one.
  const dispatch = async (bot: BotWire, args: string, actx: Context): Promise<SubmitOutcome> => {
    const currentId = ctx.sessions.scopeOf(actx)
    const workspaces = ctx.workspaces.list.getSnapshot()
    const workspace = workspaces.items.find(item => currentId !== undefined && item.sessionIds.includes(currentId))
      ?? workspaces.items[0]
    if (workspace === undefined) throw new Error(t('mentionNoWorkspace'))
    const sessionId = await ctx.uiWorkspace.connectWorkspace(workspace.workspaceId, { agentPreset: bot.id })
    const text = args.trim()
    if (text !== '') {
      await ctx.sessions.using(sessionId, { source: 'botDispatch' }, async (reference) => {
        await reference.ready
        const state = reference.binding.session.getSnapshot()
        if (state.openState !== 'open') throw state.openError ?? new Error(`session "${sessionId}" is not open`)
        const result = await reference.binding.session.prompt([{ type: 'text', text }], 'queue')
        if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
      })
    }
    ctx.uiWorkspace.openSession(sessionId)
    return { kind: 'success' }
  }
  const inputTriggers = ctx.get('inputTriggers') as InputTriggerServiceContract
  ctx.effect(() => inputTriggers.registerSource(createBotMentionSource({
    bots: () => instance.getSnapshot().bots,
    dispatch,
    t,
  })), 'bot-agent: @bot source')

  // Load once so the avatar seat has data even when the page is never opened.
  void refresh()
  ctx.effect(() => ctx.on('connection/reset', () => { void refresh() }), 'bot-agent: reload on reconnect')
}
