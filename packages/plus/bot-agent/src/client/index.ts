/**
 * Bot agent management — browser half.
 *
 * Contributes the official sidebar entry and the keyed main page it opens, plus
 * the session-row avatar seat occupant. One shared bot store feeds both the page
 * and every row, so a created or edited bot reaches the session list without a
 * second fetch. New sessions bind a bot through the preset navigation with both
 * its preset and its direct `agentId` header binding.
 * An `@bot` mention dispatches inside the current session: the host spawns a
 * subagent running the bot's preset and agent binding under the live parent agent, and the child's
 * result reports back to that session. No new session is opened.
 *
 * @module @sparkelf/dsh-bot-agent/client
 */
import type { Context } from '@deepseek-ai/cordis'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceArchiveError } from '@deepseek-ai/dsh-api-workspace-controller/client'
// Type-only: pull the slot, layout, sidebar, locale, and workspace service merges.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {} from '@deepseek-ai/dsh-client-ui-subagent/client'
// Type-only: pull the preset-menu avatar seat SlotMap merge.
import type {} from '@deepseek-ai/dsh-client-ui-agent-preset/client'
// Type-only: pull the trigger registry, session, and workspace service merges.
import type {} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { InputTriggerServiceContract } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SubmitOutcome } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { BotApi } from './api.ts'
import { createBotStore } from './store.ts'
import { BotPanel, type BotPanelInjected } from './BotPanel.tsx'
import { BotPanelIcon } from './BotPanelIcon.tsx'
import { SessionRowAvatar } from './SessionRowAvatar.tsx'
import { PresetSeatAvatar } from './PresetSeatAvatar.tsx'
import { createBotMentionSource } from './mention.ts'
import { templateToDraft } from './templates.ts'
import { SuperSessionArchiveDialog, type SuperSessionArchiveInjected } from './SuperSessionArchiveDialog.tsx'
import { en, zh, type BotLocaleKey } from './locales.ts'
import { SUPER_SESSION_ARCHIVE_PROTECTED, type BotWire } from '../api.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Bot-agent surface copy. */
    'botAgent': BotLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'botAgent'

/** The id shared by the sidebar entry and the main panel it opens. */
export const PANEL_ID = 'bot-agent' as MainPanelId

/** Services required by the registrations, the new-session hop, and `@bot` dispatch. */
export const inject = ['slots', 'locale', 'uiWorkspace', 'inputTriggers', 'sessions']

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
  const startSession: BotPanelInjected['startSession'] = (botId) => {
    ctx.uiWorkspace.startSession(undefined, { agentPreset: botId, agentId: botId })
  }
  const resolveText: BotPanelInjected['resolveText'] = text => ctx.locale.resolveText(text)
  const addTemplate: BotPanelInjected['addTemplate'] = async (template) => { const bot = await api.create(templateToDraft(template, resolveText)); await refresh(); return bot }
  const listMemoryTasks: BotPanelInjected['listMemoryTasks'] = () => api.listMemoryTasks()
  const createMemoryTask: BotPanelInjected['createMemoryTask'] = draft => api.createMemoryTask(draft)
  const updateMemoryTask: BotPanelInjected['updateMemoryTask'] = (id, draft) => api.updateMemoryTask(id, draft)
  const removeMemoryTask: BotPanelInjected['removeMemoryTask'] = id => api.deleteMemoryTask(id)
  const copyMemoryTask: BotPanelInjected['copyMemoryTask'] = id => api.copyMemoryTask(id)
  const installMemoryTask: BotPanelInjected['installMemoryTask'] = id => api.installMemoryTask(id)
  const injected = (): BotPanelInjected => ({
    refresh, createBot, updateBot, removeBot, startSession, resolveText, addTemplate,
    listMemoryTasks, createMemoryTask, updateMemoryTask, removeMemoryTask, copyMemoryTask, installMemoryTask,
  })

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

  // The hero preset menu marks bot entries with their avatar, left of the name,
  // so a bot preset reads apart from the deployment's ordinary presets.
  ctx.slots.inject('agentPreset.seat.item.avatar', () => ctx.slots.register({
    name: 'agentPreset.seat.item.avatar', id: 'bot-agent', store,
  }, PresetSeatAvatar))

  // `@bot` explicit dispatch: spawn a subagent running the bot's preset inside
  // the current session. The host owns the delegation (live parent agent, preset
  // composition, parent result delivery); the caller stays in this session.
  const dispatch = async (bot: BotWire, args: string, actx: Context): Promise<SubmitOutcome> => {
    const text = args.trim()
    if (text === '') throw new Error(t('mentionEmptyTask', { name: bot.name }))
    const sessionId = ctx.sessions.scopeOf(actx)
    if (sessionId === undefined) throw new Error(t('mentionNoSession'))
    await api.dispatch({ sessionId, botId: bot.id, text })
    return { kind: 'success' }
  }
  const inputTriggers = ctx.get('inputTriggers') as InputTriggerServiceContract
  ctx.effect(() => inputTriggers.registerSource(createBotMentionSource({
    bots: () => instance.getSnapshot().bots,
    dispatch,
    t,
  })), 'bot-agent: @bot source')

  // The dedicated super-assistant session is archive-protected on the Host; the
  // shared archive action emits the refusal here, and this dialog offers the
  // sanctioned reinitialization. The workspace and session follow feeds refresh
  // the sidebar with the archived old session and the fresh pinned one.
  const archiveGuardRequest = createSnapshotStore<SessionId | null>(null)
  ctx.effect(() => ctx.on('workspace/archive-rejected', (_sessionId, reason) => {
    const protectedId = superSessionProtection(reason)
    if (protectedId !== undefined) archiveGuardRequest.set(brandString<SessionId>(protectedId))
  }), 'bot-agent: super session archive guard')
  const reinitSuperSession = async (): Promise<void> => {
    const outcome = await api.superReinit()
    ctx.uiWorkspace.openSession(brandString<SessionId>(outcome.sessionId))
  }
  const archiveGuardInjected = (): SuperSessionArchiveInjected => ({
    hooks: { archiveGuardRequest },
    settleArchiveGuard: () => { archiveGuardRequest.set(null) },
    reinitSuperSession,
  })
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'bot-agent.super-session-archive', locale: NS, inject: archiveGuardInjected,
  }, SuperSessionArchiveDialog))

  // Load once so the avatar seat has data even when the page is never opened.
  void refresh()
  ctx.effect(() => ctx.on('connection/reset', () => { void refresh() }), 'bot-agent: reload on reconnect')
}

/**
 * The protected session id a Host archive refusal names, or undefined for any
 * other failure. The class identity check goes by name: client plugin bundles
 * do not share error-class identity.
 * @param reason - the archive failure the shared action emitted.
 * @returns the protected session id when the refusal carries the protection code.
 */
function superSessionProtection(reason: unknown): string | undefined {
  if (!(reason instanceof Error) || reason.name !== 'WorkspaceArchiveError') return undefined
  const { rpcError } = reason as WorkspaceArchiveError
  return rpcError.code === SUPER_SESSION_ARCHIVE_PROTECTED ? rpcError.details.sessionId : undefined
}
