/**
 * Memory task library: list built-in and user memory tasks, copy a built-in or
 * user task into an editable task, and create/edit/delete user tasks. Built-in
 * tasks are read-only and only offer Copy.
 *
 * @module @sparkelf/dsh-bot-agent/client/MemoryTasksPanel
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  MemoryTaskDraftWire,
  MemoryTaskKindWire,
  MemoryTaskTriggerWire,
  MemoryTaskWire,
} from '../api.ts'
import type { BotLocaleKey } from './locales.ts'
import css from './MemoryTasksPanel.module.css'

/** Props of the memory task library. */
export interface MemoryTasksPanelProps {
  t: (key: BotLocaleKey) => string
  list: () => Promise<MemoryTaskWire[]>
  create: (draft: MemoryTaskDraftWire) => Promise<MemoryTaskWire>
  update: (id: string, draft: MemoryTaskDraftWire) => Promise<MemoryTaskWire>
  remove: (id: string) => Promise<void>
  copy: (id: string) => Promise<MemoryTaskWire>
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

const KINDS: readonly MemoryTaskKindWire[] = ['perception', 'extract', 'organize']
const KINDS_LABEL: Record<MemoryTaskKindWire, BotLocaleKey> = {
  perception: 'memoryTaskKindPerception',
  extract: 'memoryTaskKindExtract',
  organize: 'memoryTaskKindOrganize',
}
const TRIGGERS: readonly MemoryTaskTriggerWire['kind'][] = ['daily', 'weekly', 'interval', 'event']
const TRIGGER_LABEL: Record<MemoryTaskTriggerWire['kind'], BotLocaleKey> = {
  daily: 'memoryTaskTriggerDaily',
  weekly: 'memoryTaskTriggerWeekly',
  interval: 'memoryTaskTriggerInterval',
  event: 'memoryTaskTriggerEvent',
}
const DIMS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const
const DIM_LABEL: Record<number, BotLocaleKey> = {
  1: 'dim1', 2: 'dim2', 3: 'dim3', 4: 'dim4', 5: 'dim5', 6: 'dim6', 7: 'dim7', 8: 'dim8', 9: 'dim9',
}
const MEMORY_TYPES = ['preference', 'lesson', 'fact', 'episodic', 'sop'] as const
const TYPE_LABEL: Record<string, BotLocaleKey> = {
  preference: 'typePreference', lesson: 'typeLesson', fact: 'typeFact', episodic: 'typeEpisodic', sop: 'typeSop',
}
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const
const WEEKDAY_LABEL: Record<number, BotLocaleKey> = {
  1: 'weekday1', 2: 'weekday2', 3: 'weekday3', 4: 'weekday4', 5: 'weekday5', 6: 'weekday6', 7: 'weekday7',
}

/** Fresh editor state for a new task. */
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

/** Human summary of a task trigger. */
function triggerText(trigger: MemoryTaskTriggerWire, t: (key: BotLocaleKey) => string): string {
  switch (trigger.kind) {
    case 'daily': return `${t('memoryTaskTriggerDaily')} ${trigger.time}`
    case 'weekly': return `${t('memoryTaskTriggerWeekly')} ${t(WEEKDAY_LABEL[trigger.weekday] ?? 'weekday1')} ${trigger.time}`
    case 'interval': return `${t('memoryTaskTriggerInterval')} ${String(trigger.minutes)} ${t('memoryTaskMinutesUnit')}`
    case 'event': return `${t('memoryTaskTriggerEvent')} ${trigger.event}`
  }
}

/**
 * Render the memory task library.
 * @param props - copy resolver and memory task CRUD callbacks.
 * @returns the list and inline editor.
 */
export function MemoryTasksPanel({ t, list, create, update, remove, copy }: MemoryTasksPanelProps): ReactNode {
  const [tasks, setTasks] = useState<MemoryTaskWire[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<MemoryTaskWire | 'new' | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const reload = async (): Promise<void> => {
    try {
      setTasks(await list())
      setStatus('ready')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      setStatus('error')
    }
  }
  useEffect(() => { void reload() }, [])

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
    void copy(task.id).then(async () => { await reload() }).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : String(caught))
    })
  }
  const removeTask = (task: MemoryTaskWire): void => {
    void remove(task.id).then(async () => { await reload() }).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : String(caught))
    })
  }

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
          {KINDS.map(kind => <option key={kind} value={kind}>{t(KINDS_LABEL[kind])}</option>)}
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
              <span>{String(dim)} · {t(DIM_LABEL[dim]!)}</span>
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
              <span>{t(TYPE_LABEL[type] ?? 'typeFact')}</span>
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
            {TRIGGERS.map(kind => <option key={kind} value={kind}>{t(TRIGGER_LABEL[kind])}</option>)}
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
              {WEEKDAYS.map(day => <option key={day} value={day}>{t(WEEKDAY_LABEL[day]!)}</option>)}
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
      <div className={css.actions}>
        <Button variant="primary" size="sm" disabled={saving} onClick={submit}>{t('memoryTaskSave')}</Button>
        <Button size="sm" onClick={closeEditor}>{t('memoryTaskCancel')}</Button>
      </div>
    </div>
  )

  return (
    <div className={css.root} data-memory-tasks>
      <div className={css.toolbar}>
        <p className={css.hint}>{t('memoryTaskBuiltinReadonly')}</p>
        <Button variant="primary" size="sm" onClick={openNew}>{t('memoryTaskCreate')}</Button>
      </div>
      {editing === 'new' && editor}
      {status === 'error' && (
        <div className={css.state}>
          <span>{error ?? t('error')}</span>
          <Button size="sm" onClick={() => { void reload() }}>{t('retry')}</Button>
        </div>
      )}
      {status === 'ready' && tasks.length === 0 && <div className={css.state}>{t('memoryTasksEmpty')}</div>}
      {status === 'ready' && tasks.length > 0 && (
        <div className={css.list}>
          {tasks.map(task => (
            <div key={task.id} className={css.row} data-memory-task={task.id}>
              {editing !== null && editing !== 'new' && editing.id === task.id
                ? editor
                : (
                  <>
                    <div className={css.main}>
                      <span className={css.name}>
                        {task.name}
                        {task.builtin && <span className={css.badge}>{t('memoryTaskBuiltin')}</span>}
                      </span>
                      <span className={css.meta}>
                        {t(KINDS_LABEL[task.kind])}
                        {' · '}
                        {task.kind === 'perception'
                          ? `${t('memoryTaskDims')} ${task.dims.join(', ')}`
                          : `${t('memoryTaskTypes')} ${task.types.map(type => t(TYPE_LABEL[type] ?? 'typeFact')).join(' / ')}`}
                        {' · '}
                        {triggerText(task.trigger, t)}
                        {!task.enabled && ` · ${t('memoryTaskEnabled')} ✕`}
                      </span>
                    </div>
                    <div className={css.actions}>
                      <Button size="sm" onClick={() => { copyTask(task) }}>{t('memoryTaskCopy')}</Button>
                      {!task.builtin && (
                        <>
                          <Button size="sm" onClick={() => { openEdit(task) }}>{t('memoryTaskEdit')}</Button>
                          <Button size="sm" variant="outline" onClick={() => { removeTask(task) }}>{t('memoryTaskDelete')}</Button>
                        </>
                      )}
                    </div>
                  </>
                )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
