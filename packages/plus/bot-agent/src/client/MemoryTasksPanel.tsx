/**
 * Memory task library: browse built-in tasks, locally installed or user-created
 * tasks, and the built-in recommendation market; search and filter by kind;
 * install market tasks as local editable copies; toggle local tasks; create,
 * edit, copy, and delete tasks. Built-in tasks are read-only and are referenced
 * by agents only after installation creates a local copy.
 *
 * @module @sparkelf/dsh-bot-agent/client/MemoryTasksPanel
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Button,
  IconCloseOutlineRegular,
  IconCopyOutlineRegular,
  IconDownloadOutlineRegular,
  IconEditOutlineRegular,
  IconEllipsisOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  IconSearchOutlineRegular,
  IconTrashOutlineRegular,
  Input,
  Menu,
  MenuItemButton,
  Modal,
  Pill,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  MemoryTaskDraftWire,
  MemoryTaskKindWire,
  MemoryTaskTriggerWire,
  MemoryTaskWire,
} from '../api.ts'
import type { BotLocaleKey } from './locales.ts'
import { MemoryTaskIcon } from './MemoryTaskIcon.tsx'
import {
  MEMORY_TASK_DIM_LABEL,
  MEMORY_TASK_KIND_LABEL,
  MEMORY_TASK_TRIGGER_LABEL,
  MEMORY_TASK_TYPE_LABEL,
  MEMORY_TASK_WEEKDAY_LABEL,
  memoryTaskMetaText,
} from './memoryTaskView.ts'
import css from './MemoryTasksPanel.module.css'

/** Props of the memory task library. */
export interface MemoryTasksPanelProps {
  t: (key: BotLocaleKey) => string
  list: () => Promise<MemoryTaskWire[]>
  create: (draft: MemoryTaskDraftWire) => Promise<MemoryTaskWire>
  update: (id: string, draft: MemoryTaskDraftWire) => Promise<MemoryTaskWire>
  remove: (id: string) => Promise<void>
  copy: (id: string) => Promise<MemoryTaskWire>
  /** Install one built-in market task into a local editable copy. */
  install?: ((id: string) => Promise<MemoryTaskWire>) | undefined
}

/** Editor form state; the trigger is flattened for simple controlled inputs. */
interface FormState {
  name: string
  kind: MemoryTaskKindWire
  dims: number[]
  types: string[]
  prompt: string
  triggerKind: MemoryTaskTriggerWire['kind']
  time: string
  weekday: number
  minutes: string
  event: string
  enabled: boolean
}

/** Top-level sections of the memory task page. */
type MemoryTaskTab = 'builtin' | 'personal' | 'market'

/** Kind filter value. */
type KindFilter = 'all' | MemoryTaskKindWire

const KINDS: readonly MemoryTaskKindWire[] = ['perception', 'extract', 'organize']
const TRIGGERS: readonly MemoryTaskTriggerWire['kind'][] = ['daily', 'weekly', 'interval', 'event']
const DIMS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const
const MEMORY_TYPES = ['preference', 'lesson', 'fact', 'episodic', 'sop'] as const
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const

/** Selected text of one task-local control. */
function emptyForm(): FormState {
  return {
    name: '', kind: 'perception', dims: [], types: [], prompt: '',
    triggerKind: 'daily', time: '08:00', weekday: 1, minutes: '30', event: '', enabled: true,
  }
}

/** Convert one stored task into editor state. */
function formOf(task: MemoryTaskWire): FormState {
  const trigger = task.trigger
  return {
    name: task.name,
    kind: task.kind,
    dims: [...task.dims],
    types: [...task.types],
    prompt: task.prompt,
    triggerKind: trigger.kind,
    time: trigger.kind === 'daily' || trigger.kind === 'weekly' ? trigger.time : '08:00',
    weekday: trigger.kind === 'weekly' ? trigger.weekday : 1,
    minutes: trigger.kind === 'interval' ? String(trigger.minutes) : '30',
    event: trigger.kind === 'event' ? trigger.event : '',
    enabled: task.enabled,
  }
}

/** Toggle one value in an array. */
function toggleNumber(list: number[], value: number): number[] {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value]
}

/** Toggle one string in an array. */
function toggleString(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value]
}

/** Convert one stored task into its editable draft. */
function draftOf(task: MemoryTaskWire): MemoryTaskDraftWire {
  return {
    name: task.name,
    kind: task.kind,
    dims: [...task.dims],
    types: [...task.types],
    prompt: task.prompt,
    trigger: task.trigger,
    enabled: task.enabled,
  }
}

/** Whether one task matches the search text. */
function matchesQuery(task: MemoryTaskWire, query: string, t: (key: BotLocaleKey) => string): boolean {
  const needle = query.trim().toLowerCase()
  if (needle === '') return true
  const haystack = [
    task.name,
    task.prompt,
    task.kind,
    task.installedFrom ?? '',
    t(MEMORY_TASK_KIND_LABEL[task.kind]),
    memoryTaskMetaText(task, t),
    task.dims.map(dim => t(MEMORY_TASK_DIM_LABEL[dim] ?? 'dim1')).join(' '),
    task.types.map(type => t(MEMORY_TASK_TYPE_LABEL[type] ?? 'typeFact')).join(' '),
  ].join(' ').toLowerCase()
  return needle.split(/\s+/u).filter(Boolean).every(term => haystack.includes(term))
}

/**
 * Render the memory task library.
 * @param props - copy resolver and memory task CRUD, copy, and install callbacks.
 * @returns the tabbed searchable card library with the inline editor dialog.
 */
export function MemoryTasksPanel({
  t, list, create, update, remove, copy, install,
}: MemoryTasksPanelProps): ReactNode {
  const [tasks, setTasks] = useState<MemoryTaskWire[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [tab, setTab] = useState<MemoryTaskTab>('builtin')
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
  const [input, setInput] = useState('')
  const [editing, setEditing] = useState<MemoryTaskWire | 'new' | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  const reload = async (): Promise<void> => {
    try {
      setTasks(await list())
      setStatus('ready')
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      setStatus('error')
    }
  }
  useEffect(() => { void reload() }, [])

  const builtinTasks = useMemo(() => tasks.filter(task => task.builtin), [tasks])
  const localTasks = useMemo(() => tasks.filter(task => !task.builtin), [tasks])
  const installedBySource = useMemo(() => {
    const map = new Map<string, MemoryTaskWire>()
    for (const task of localTasks) {
      if (task.installedFrom !== undefined && !map.has(task.installedFrom)) map.set(task.installedFrom, task)
    }
    return map
  }, [localTasks])

  const marketTasks = builtinTasks
  const tabTasks = tab === 'builtin' ? builtinTasks : tab === 'personal' ? localTasks : marketTasks
  const kindCounts = useMemo(() => {
    const counts = new Map<MemoryTaskKindWire, number>()
    for (const task of tabTasks) counts.set(task.kind, (counts.get(task.kind) ?? 0) + 1)
    return counts
  }, [tabTasks])
  const visibleTasks = useMemo(() => tabTasks.filter(task => {
    if (kindFilter !== 'all' && task.kind !== kindFilter) return false
    return matchesQuery(task, input, t)
  }), [tabTasks, kindFilter, input, t])

  const selectTab = (next: MemoryTaskTab): void => {
    setTab(next)
    setKindFilter('all')
    setNotice(null)
  }
  const openNew = (): void => {
    setForm(emptyForm())
    setFormError(null)
    setEditing('new')
  }
  const openEdit = (task: MemoryTaskWire): void => {
    setForm(formOf(task))
    setFormError(null)
    setEditing(task)
  }
  const closeEditor = (): void => { setEditing(null); setFormError(null) }

  const submit = (): void => {
    if (form.name.trim() === '') { setFormError(t('memoryTaskNameRequired')); return }
    if (form.prompt.trim() === '') { setFormError(t('memoryTaskPromptRequired')); return }
    if (form.kind === 'perception' && form.dims.length === 0) { setFormError(t('memoryTaskDimsRequired')); return }
    if (form.kind !== 'perception' && form.types.length === 0) { setFormError(t('memoryTaskTypesRequired')); return }
    let trigger: MemoryTaskTriggerWire
    switch (form.triggerKind) {
      case 'daily': trigger = { kind: 'daily', time: form.time }; break
      case 'weekly': trigger = { kind: 'weekly', weekday: form.weekday, time: form.time }; break
      case 'interval': trigger = { kind: 'interval', minutes: Math.max(1, Math.floor(Number(form.minutes) || 1)) }; break
      case 'event': trigger = { kind: 'event', event: form.event.trim() }; break
    }
    const draft: MemoryTaskDraftWire = {
      name: form.name.trim(),
      kind: form.kind,
      dims: form.kind === 'perception' ? form.dims : [],
      types: form.kind === 'perception' ? [] : form.types,
      prompt: form.prompt.trim(),
      trigger,
      enabled: form.enabled,
    }
    setSaving(true)
    setFormError(null)
    const run = editing === 'new' || editing === null
      ? create(draft)
      : update(editing.id, draft)
    void run
      .then(async () => { setEditing(null); await reload() })
      .catch((caught: unknown) => { setFormError(caught instanceof Error ? caught.message : String(caught)) })
      .finally(() => { setSaving(false) })
  }

  const copyTask = (task: MemoryTaskWire): void => {
    setNotice(null)
    void copy(task.id).then(async () => { setNotice(t('memoryTaskCopied')); await reload() }).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : String(caught))
    })
  }
  const installTask = (task: MemoryTaskWire): void => {
    if (install === undefined || busyId !== null) return
    setBusyId(task.id)
    setNotice(null)
    void install(task.id)
      .then(async () => { setNotice(t('memoryTaskInstalledNotice')); await reload() })
      .catch((caught: unknown) => { setError(caught instanceof Error ? caught.message : String(caught)) })
      .finally(() => { setBusyId(null) })
  }
  const removeTask = (task: MemoryTaskWire): void => {
    setNotice(null)
    void remove(task.id).then(async () => { await reload() }).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : String(caught))
    })
  }
  const toggleTask = (task: MemoryTaskWire, enabled: boolean): void => {
    if (busyId !== null) return
    setBusyId(task.id)
    setNotice(null)
    void update(task.id, { ...draftOf(task), enabled })
      .then(async () => { await reload() })
      .catch((caught: unknown) => { setError(caught instanceof Error ? caught.message : String(caught)) })
      .finally(() => { setBusyId(null) })
  }

  const tabRows: readonly { value: MemoryTaskTab; label: string; count: number }[] = [
    { value: 'builtin', label: t('memoryTasksTabBuiltin'), count: builtinTasks.length },
    { value: 'personal', label: t('memoryTasksTabPersonal'), count: localTasks.length },
    { value: 'market', label: t('memoryTasksTabMarket'), count: marketTasks.length },
  ]
  const hint = tab === 'builtin'
    ? t('memoryTaskBuiltinHint')
    : tab === 'personal'
      ? t('memoryTaskPersonalHint')
      : t('memoryTaskMarketHint')

  const editor = (
    <div className={css.form} data-memory-task-editor>
      <label className={css.field}>
        <span className={css.label}>{t('memoryTaskName')}</span>
        <Input
          value={form.name}
          placeholder={t('memoryTaskNamePlaceholder')}
          onChange={(event) => {
            const value = event.currentTarget.value
            setForm(prev => ({ ...prev, name: value }))
          }}
        />
      </label>
      <label className={css.field}>
        <span className={css.label}>{t('memoryTaskKind')}</span>
        <select
          className={css.select}
          aria-label={t('memoryTaskKind')}
          value={form.kind}
          onChange={(event) => { setForm(prev => ({ ...prev, kind: event.target.value as MemoryTaskKindWire })) }}
        >
          {KINDS.map(kind => <option key={kind} value={kind}>{t(MEMORY_TASK_KIND_LABEL[kind])}</option>)}
        </select>
      </label>
      {form.kind === 'perception' ? (
        <fieldset className={css.checks}>
          <legend className={css.label}>{t('memoryTaskDims')}</legend>
          {DIMS.map(dim => (
            <label key={dim} className={css.check}>
              <input
                type="checkbox"
                checked={form.dims.includes(dim)}
                onChange={() => { setForm(prev => ({ ...prev, dims: toggleNumber(prev.dims, dim) })) }}
              />
              <span>{String(dim)} · {t(MEMORY_TASK_DIM_LABEL[dim]!)}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <fieldset className={css.checks}>
          <legend className={css.label}>{t('memoryTaskTypes')}</legend>
          {MEMORY_TYPES.map(type => (
            <label key={type} className={css.check}>
              <input
                type="checkbox"
                checked={form.types.includes(type)}
                onChange={() => { setForm(prev => ({ ...prev, types: toggleString(prev.types, type) })) }}
              />
              <span>{t(MEMORY_TASK_TYPE_LABEL[type] ?? 'typeFact')}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label className={css.field}>
        <span className={css.label}>{t('memoryTaskPrompt')}</span>
        <textarea
          className={css.textarea}
          rows={4}
          aria-label={t('memoryTaskPrompt')}
          placeholder={t('memoryTaskPromptPlaceholder')}
          value={form.prompt}
          onChange={(event) => { setForm(prev => ({ ...prev, prompt: event.target.value })) }}
        />
      </label>
      <div className={css.triggerRow}>
        <label className={css.field}>
          <span className={css.label}>{t('memoryTaskTrigger')}</span>
          <select
            className={css.select}
            aria-label={t('memoryTaskTrigger')}
            value={form.triggerKind}
            onChange={(event) => { setForm(prev => ({ ...prev, triggerKind: event.target.value as FormState['triggerKind'] })) }}
          >
            {TRIGGERS.map(kind => <option key={kind} value={kind}>{t(MEMORY_TASK_TRIGGER_LABEL[kind])}</option>)}
          </select>
        </label>
        {form.triggerKind === 'weekly' && (
          <label className={css.field}>
            <span className={css.label}>{t('memoryTaskWeekday')}</span>
            <select
              className={css.select}
              aria-label={t('memoryTaskWeekday')}
              value={form.weekday}
              onChange={(event) => { setForm(prev => ({ ...prev, weekday: Number(event.target.value) })) }}
            >
              {WEEKDAYS.map(day => <option key={day} value={day}>{t(MEMORY_TASK_WEEKDAY_LABEL[day]!)}</option>)}
            </select>
          </label>
        )}
        {(form.triggerKind === 'daily' || form.triggerKind === 'weekly') && (
          <label className={css.field}>
            <span className={css.label}>{t('memoryTaskTime')}</span>
            <input
              className={css.input}
              type="time"
              aria-label={t('memoryTaskTime')}
              value={form.time}
              onChange={(event) => { setForm(prev => ({ ...prev, time: event.target.value })) }}
            />
          </label>
        )}
        {form.triggerKind === 'interval' && (
          <label className={css.field}>
            <span className={css.label}>{t('memoryTaskMinutes')}</span>
            <input
              className={css.input}
              type="number"
              min={1}
              aria-label={t('memoryTaskMinutes')}
              value={form.minutes}
              onChange={(event) => { setForm(prev => ({ ...prev, minutes: event.target.value })) }}
            />
          </label>
        )}
        {form.triggerKind === 'event' && (
          <label className={css.field}>
            <span className={css.label}>{t('memoryTaskEvent')}</span>
            <input
              className={css.input}
              aria-label={t('memoryTaskEvent')}
              value={form.event}
              onChange={(event) => { setForm(prev => ({ ...prev, event: event.target.value })) }}
            />
          </label>
        )}
      </div>
      <label className={css.check}>
        <input
          type="checkbox"
          checked={form.enabled}
          onChange={(event) => { setForm(prev => ({ ...prev, enabled: event.target.checked })) }}
        />
        <span>{t('memoryTaskEnabled')}</span>
      </label>
      {formError !== null && <p className={css.error} role="alert">{formError}</p>}
    </div>
  )

  const renderCard = (task: MemoryTaskWire, source: MemoryTaskTab): ReactNode => {
    const installedCopy = task.builtin ? installedBySource.get(task.id) : undefined
    const toggleTarget = task.builtin ? installedCopy : task
    const shownEnabled = toggleTarget?.enabled ?? task.enabled
    const toggleDisabled = toggleTarget === undefined || busyId !== null
    const menuOpen = openMenuId === task.id
    return (
      <li
        key={task.id}
        className={css.card}
        data-memory-task={task.id}
        data-memory-task-tab={source}
        data-memory-task-kind={task.kind}
      >
        <div className={css.cardMain}>
          <MemoryTaskIcon kind={task.kind} size={40} />
          <div className={css.cardBody}>
            <div className={css.cardTitleRow}>
              <span className={css.cardTitle}>{task.name}</span>
              {task.builtin && <span className={css.badge}>{t('memoryTaskBuiltin')}</span>}
              {!task.builtin && task.installedFrom !== undefined && (
                <span className={css.badgeInstalled} data-installed-task>{t('memoryTaskInstalled')}</span>
              )}
              {!shownEnabled && <span className={css.badgeOff}>{t('memoryTaskDisabled')}</span>}
            </div>
            <span className={css.cardMeta}>{memoryTaskMetaText(task, t)}</span>
          </div>
          <div className={css.cardEnd}>
            <button
              type="button"
              className={shownEnabled && toggleTarget !== undefined ? css.switch + ' ' + css.switchOn : css.switch}
              role="switch"
              aria-label={t('memoryTaskEnabled')}
              aria-checked={shownEnabled}
              aria-disabled={toggleDisabled}
              disabled={toggleDisabled}
              title={task.builtin && toggleTarget === undefined ? t('memoryTaskBuiltinReadonly') : t('memoryTaskEnabled')}
              onClick={() => { if (toggleTarget !== undefined) toggleTask(toggleTarget, !toggleTarget.enabled) }}
            />
            <Menu
              open={menuOpen}
              onClose={() => { setOpenMenuId(null) }}
              align="end"
              portal
              anchor={(
                <button
                  type="button"
                  className={css.iconButton}
                  aria-label={t('memoryTaskMore')}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => { setOpenMenuId(open => open === task.id ? null : task.id) }}
                >
                  <IconEllipsisOutlineRegular size={16} />
                </button>
              )}
            >
              {source === 'personal' ? (
                <>
                  <MenuItemButton
                    icon={<IconEditOutlineRegular size={14} />}
                    onSelect={() => { setOpenMenuId(null); openEdit(task) }}
                  >
                    {t('memoryTaskEdit')}
                  </MenuItemButton>
                  <MenuItemButton
                    icon={<IconCopyOutlineRegular size={14} />}
                    onSelect={() => { setOpenMenuId(null); copyTask(task) }}
                  >
                    {t('memoryTaskCopy')}
                  </MenuItemButton>
                  <MenuItemButton
                    danger
                    separatorBefore
                    icon={<IconTrashOutlineRegular size={14} />}
                    onSelect={() => { setOpenMenuId(null); removeTask(task) }}
                  >
                    {t('memoryTaskDelete')}
                  </MenuItemButton>
                </>
              ) : (
                <>
                  {task.builtin && (
                    <MenuItemButton
                      icon={<IconDownloadOutlineRegular size={14} />}
                      disabled={installedCopy !== undefined || busyId !== null || install === undefined}
                      onSelect={() => { setOpenMenuId(null); installTask(task) }}
                    >
                      {installedCopy === undefined ? t('memoryTaskInstall') : t('memoryTaskInstalled')}
                    </MenuItemButton>
                  )}
                  <MenuItemButton
                    icon={<IconCopyOutlineRegular size={14} />}
                    onSelect={() => { setOpenMenuId(null); copyTask(task) }}
                  >
                    {t('memoryTaskCopy')}
                  </MenuItemButton>
                </>
              )}
            </Menu>
          </div>
        </div>
        <p className={css.cardPrompt}>{task.prompt}</p>
        {source === 'market' && (
          <div className={css.cardFoot}>
            {installedCopy === undefined ? (
              <Button
                variant="primary"
                size="sm"
                disabled={busyId !== null || install === undefined}
                icon={busyId === task.id ? undefined : <IconDownloadOutlineRegular size={14} />}
                onClick={() => { installTask(task) }}
              >
                {busyId === task.id ? t('memoryTaskInstalling') : t('memoryTaskInstall')}
              </Button>
            ) : (
              <span className={css.installedTag} data-market-installed>
                {t('memoryTaskInstalled')}
              </span>
            )}
          </div>
        )}
      </li>
    )
  }

  return (
    <div className={css.root} data-memory-tasks>
      <div className={css.toolbar}>
        <div className={css.tabs} role="tablist" aria-label={t('memoryTaskTabsLabel')}>
          {tabRows.map(row => (
            <button
              key={row.value}
              type="button"
              role="tab"
              aria-selected={tab === row.value}
              className={tab === row.value ? css.tab + ' ' + css.tabActive : css.tab}
              data-memory-task-tab-button={row.value}
              onClick={() => { selectTab(row.value) }}
            >
              <span>{row.label}</span>
              <span className={css.tabCount}>{row.count}</span>
            </button>
          ))}
        </div>
        <div className={css.toolbarActions}>
          <button
            type="button"
            className={css.iconButton}
            aria-label={t('memoryTaskRefresh')}
            title={t('memoryTaskRefresh')}
            onClick={() => { void reload() }}
          >
            <IconRefreshOutlineRegular size={16} />
          </button>
          <Button variant="primary" size="sm" icon={<IconPlusOutlineRegular size={14} />} onClick={openNew}>
            {t('memoryTaskCreate')}
          </Button>
        </div>
      </div>
      <p className={css.hint}>{hint}</p>

      <div className={css.searchField}>
        <Input
          type="search"
          icon={<IconSearchOutlineRegular size={14} />}
          placeholder={t('memoryTaskSearchPlaceholder')}
          aria-label={t('memoryTaskSearchPlaceholder')}
          value={input}
          onChange={(event) => { setInput(event.currentTarget.value) }}
        />
        {input !== '' && (
          <Button
            size="sm"
            variant="ghost"
            className={css.searchClear}
            aria-label={t('memoryTaskSearchClear')}
            icon={<IconCloseOutlineRegular size={14} />}
            onClick={() => { setInput('') }}
          />
        )}
      </div>

      <div className={css.pills} role="group" aria-label={t('memoryTaskFilterLabel')}>
        <Pill active={kindFilter === 'all'} onClick={() => { setKindFilter('all') }}>
          {t('memoryTaskFilterAll')}
          <span className={css.pillCount}>{tabTasks.length}</span>
        </Pill>
        {KINDS.map(kind => {
          const count = kindCounts.get(kind) ?? 0
          return (
            <Pill key={kind} active={kindFilter === kind} onClick={() => { setKindFilter(kind) }}>
              {t(MEMORY_TASK_KIND_LABEL[kind])}
              <span className={css.pillCount}>{count}</span>
            </Pill>
          )
        })}
      </div>

      {notice !== null && <div className={css.notice} role="status">{notice}</div>}
      {error !== null && (
        <div className={css.errorBar} role="alert">
          <span>{error}</span>
          <Button size="sm" onClick={() => { void reload() }}>{t('retry')}</Button>
        </div>
      )}
      {status === 'loading' && <div className={css.state}>{t('loading')}</div>}
      {status === 'error' && error === null && (
        <div className={css.state}>
          <span>{t('error')}</span>
          <Button size="sm" onClick={() => { void reload() }}>{t('retry')}</Button>
        </div>
      )}
      {status === 'ready' && tabTasks.length === 0 && <div className={css.state}>{t('memoryTasksEmpty')}</div>}
      {status === 'ready' && tabTasks.length > 0 && visibleTasks.length === 0 && (
        <div className={css.state}>{t('memoryTaskNoMatches')}</div>
      )}
      {status === 'ready' && visibleTasks.length > 0 && (
        <ul className={css.grid}>
          {visibleTasks.map(task => renderCard(task, tab))}
        </ul>
      )}

      <Modal
        open={editing !== null}
        onClose={closeEditor}
        title={editing === 'new' || editing === null ? t('memoryTaskCreate') : t('memoryTaskEdit')}
        closeLabel={t('memoryTaskCancel')}
        className={css.dialog as string}
        footer={(
          <>
            <Button variant="outline" onClick={closeEditor}>{t('memoryTaskCancel')}</Button>
            <Button variant="primary" disabled={saving} onClick={submit}>{t('memoryTaskSave')}</Button>
          </>
        )}
      >
        {editor}
      </Modal>
    </div>
  )
}
