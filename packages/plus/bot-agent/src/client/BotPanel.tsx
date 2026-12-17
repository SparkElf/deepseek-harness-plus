/**
 * Bot management page: a view switcher between the user's agents (a grid of
 * cards and the detail form one opens) and the agent marketplace. Reads the
 * shared bot store; the host fetch and mutation callbacks arrive through the
 * inject face, and selection and view through the store's own actions.
 *
 * @module @sparkelf/dsh-bot-agent/client/BotPanel
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Button,
  IconCloseOutlineRegular,
  IconPlusOutlineRegular,
  IconSearchOutlineRegular,
  Input,
  SegmentedControl,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { TextSearchIndex, type SearchKeys } from '@deepseek-ai/dsh-util-text-search'
import type { PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { BotDraftWire, BotWire, MemoryTaskDraftWire, MemoryTaskWire } from '../api.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { BotDetail } from './BotDetail.tsx'
import { BotMarket } from './BotMarket.tsx'
import { MemoryTasksPanel } from './MemoryTasksPanel.tsx'
import type { BotTemplate, TemplateText } from './templates.ts'
import type { BotStoreHandle } from './SessionRowAvatar.tsx'
import type { BotView } from './store.ts'
import css from './BotPanel.module.css'

/** The host callbacks the page drives. */
export interface BotPanelInjected {
  refresh: () => Promise<void>
  createBot: (draft: BotDraftWire) => Promise<BotWire>
  updateBot: (id: string, draft: BotDraftWire) => Promise<BotWire>
  removeBot: (id: string) => Promise<void>
  startSession: (botId: string) => void
  /** Resolve a bilingual template string to the active locale. */
  resolveText: (text: TemplateText) => string
  /** Copy a marketplace template into a new bot and refresh the store. */
  addTemplate: (template: BotTemplate) => Promise<BotWire>
  /** Memory task library operations. */
  listMemoryTasks?: () => Promise<MemoryTaskWire[]>
  createMemoryTask?: (draft: MemoryTaskDraftWire) => Promise<MemoryTaskWire>
  updateMemoryTask?: (id: string, draft: MemoryTaskDraftWire) => Promise<MemoryTaskWire>
  removeMemoryTask?: (id: string) => Promise<void>
  copyMemoryTask?: (id: string) => Promise<MemoryTaskWire>
  installMemoryTask?: (id: string) => Promise<MemoryTaskWire>
}

/** Full page props: the main seat, the shared store, the locale seat, and the host callbacks. */
export type BotPanelProps = PropsRuntime<'main'> & PropsStore<BotStoreHandle> & PropsLocale<'botAgent'> & BotPanelInjected

/** Selection marker for the unsaved new-bot form. */
const NEW_ID = '__new__'

/** Keystroke settle delay before the my-agents query applies. */
const DEBOUNCE_MS = 250

/** Search keys: the bot name fuzzily, duties and retrieval summary as substrings. */
function botKeys(bot: BotWire): SearchKeys {
  return { fuzzy: [bot.name], substring: [bot.summary, bot.preset.duties] }
}

/**
 * Render the management page.
 * @param props - the seat shares and host callbacks.
 * @returns the marketplace, the grid, or the detail form.
 */
export function BotPanel({
  t, useStore, actions, refresh, createBot, updateBot, removeBot, startSession, resolveText, addTemplate,
  listMemoryTasks, createMemoryTask, updateMemoryTask, removeMemoryTask, copyMemoryTask, installMemoryTask,
}: BotPanelProps): ReactNode {
  const allBots = useStore(state => state.bots)
  // Hidden bots (the proactive resident) bind sessions and avatars but stay out
  // of the management list; the shared store keeps them for the avatar seat.
  const bots = useMemo(() => allBots.filter(bot => !bot.hidden), [allBots])
  const status = useStore(state => state.status)
  const error = useStore(state => state.error)
  const selectedId = useStore(state => state.selectedId)
  const view = useStore(state => state.view)
  const [saving, setSaving] = useState(false)
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [memoryTasks, setMemoryTasks] = useState<MemoryTaskWire[]>([])

  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    if (listMemoryTasks === undefined) return
    let alive = true
    void listMemoryTasks().then((tasks) => { if (alive) setMemoryTasks(tasks) }).catch(() => undefined)
    return () => { alive = false }
  }, [listMemoryTasks, view])

  // Debounce the query so filtering settles after the keystroke burst.
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(input) }, DEBOUNCE_MS)
    return () => { clearTimeout(timer) }
  }, [input])

  const index = useMemo(() => new TextSearchIndex(bots, botKeys), [bots])
  const visibleBots = useMemo(() => index.search(query), [index, query])

  const save = (draft: BotDraftWire): void => {
    setSaving(true)
    const run = selectedId === NEW_ID ? createBot(draft) : updateBot(selectedId as string, draft)
    void run.then((bot) => { actions.select(bot.id) }).catch(() => undefined).finally(() => { setSaving(false) })
  }
  const remove = (id: string): void => {
    void removeBot(id).then(() => { actions.select(null) }).catch(() => undefined)
  }
  const openBot = (id: string): void => { actions.select(id); actions.setView('mine') }

  // The detail form is a focused surface with its own back action; the switcher
  // shows on the grid and the marketplace so the user can move between them.
  const inDetail = view === 'mine' && selectedId !== null
  const switcher = (
    <SegmentedControl<BotView>
      id="bot-agent-view"
      value={view}
      label={t('viewSwitcher')}
      options={[
        { value: 'mine', label: t('tabMine') },
        { value: 'market', label: t('tabMarket') },
        { value: 'tasks', label: t('tabTasks') },
      ]}
      onChange={(next) => { actions.setView(next) }}
    />
  )

  // One header line, identical across views: the fixed page title and subtitle
  // left, the compact create action and the view tabs right. Creating always
  // opens the new-bot form in My Agents, even from the marketplace.
  const header = (
    <div className={css.header}>
      <div>
        <h1 className={css.title}>{t('title')}</h1>
        <p className={css.subtitle}>{t('subtitle')}</p>
      </div>
      <div className={css.headActions}>
        {view !== 'tasks' && (
          <Button variant="primary" size="sm" icon={<IconPlusOutlineRegular size={16} />} onClick={() => { actions.select(NEW_ID); actions.setView('mine') }}>
            {t('create')}
          </Button>
        )}
        {switcher}
      </div>
    </div>
  )

  if (inDetail) {
    const bot = selectedId === NEW_ID ? null : bots.find(candidate => candidate.id === selectedId) ?? null
    return (
      <div className={css.root}><div className={css.frame}>
        <BotDetail
          key={selectedId}
          bot={bot}
          t={t}
          saving={saving}
          onSave={save}
          onDelete={() => { if (selectedId !== NEW_ID) remove(selectedId) }}
          onStartSession={() => { if (bot !== null) startSession(bot.id) }}
          onBack={() => { actions.select(null) }}
          memoryTasks={memoryTasks}
        />
      </div></div>
    )
  }

  if (view === 'tasks') {
    return (
      <div className={css.root}><div className={css.frame}>
        {header}
        <MemoryTasksPanel
          t={t}
          list={listMemoryTasks ?? (async () => [])}
          create={createMemoryTask ?? (async () => { throw new Error(t('error')) })}
          update={updateMemoryTask ?? (async () => { throw new Error(t('error')) })}
          remove={removeMemoryTask ?? (async () => { throw new Error(t('error')) })}
          copy={copyMemoryTask ?? (async () => { throw new Error(t('error')) })}
          install={installMemoryTask}
        />
      </div></div>
    )
  }

  if (view === 'market') {
    return (
      <div className={css.root}><div className={css.frame}>
        {header}
        <BotMarket t={t} resolveText={resolveText} bots={bots} addTemplate={addTemplate} onOpenBot={openBot} />
      </div></div>
    )
  }

  return (
    <div className={css.root}><div className={css.frame}>
      {header}
      <div className={css.toolbar}>
        <Input
          className={css.search as string}
          type="search"
          icon={<IconSearchOutlineRegular size={16} />}
          value={input}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchPlaceholder')}
          onChange={(event) => { setInput(event.currentTarget.value) }}
        />
        {input !== '' && (
          <button type="button" className={css.searchClear} aria-label={t('searchClear')} onClick={() => { setInput('') }}>
            <IconCloseOutlineRegular size={14} />
          </button>
        )}
      </div>
      {status === 'error'
        ? (
          <div className={css.state}>
            <span>{t('error')}{error === null ? '' : `: ${error}`}</span>
            <Button size="sm" onClick={() => { void refresh() }}>{t('retry')}</Button>
          </div>
        )
        : status === 'ready' && bots.length === 0
          ? <div className={css.state}>{t('empty')}</div>
          : (
            <div className={css.grid}>
              {visibleBots.map(bot => (
                <button key={bot.id} type="button" className={css.card} onClick={() => { actions.select(bot.id) }}>
                  <BotAvatar avatar={bot.avatar} size={40} fill />
                  <span className={css.cardBody}>
                    <span className={css.cardName}>
                      {bot.name}
                      {bot.builtin && <span className={css.badge}>{t('builtin')}</span>}
                    </span>
                    <span className={css.cardSummary}>{bot.summary || t('dutiesFallback')}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
    </div></div>
  )
}
