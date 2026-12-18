/**
 * Searchable multi-select tag picker for the agent memory policy. Selected
 * tasks render as removable chips; typing filters the local candidate list
 * (installed copies and user-created tasks only, since built-in market tasks
 * must be installed locally before an agent can reference them); clicking an
 * option toggles it without closing the list.
 *
 * @module @sparkelf/dsh-bot-agent/client/MemoryTaskPicker
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { IconCloseOutlineRegular, IconSearchOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { MemoryTaskWire } from '../api.ts'
import type { BotLocaleKey } from './locales.ts'
import { MEMORY_TASK_KIND_LABEL, memoryTaskMetaText, memoryTaskSummary } from './memoryTaskView.ts'
import css from './MemoryTaskPicker.module.css'

/** Props of the searchable memory task picker. */
export interface MemoryTaskPickerProps {
  t: (key: BotLocaleKey) => string
  /** Every memory task; the picker offers only local (`!builtin`) tasks as candidates. */
  tasks: MemoryTaskWire[]
  /** Selected task ids (including legacy built-in ids that remain removable). */
  value: string[]
  /** Report the next complete selected id list. */
  onChange: (taskIds: string[]) => void
}

/**
 * Render the searchable memory task multi-select.
 * @param props - translator, all tasks, selected ids, and change handler.
 * @returns the chip row, search field, and candidate dropdown.
 */
export function MemoryTaskPicker({ t, tasks, value, onChange }: MemoryTaskPickerProps): ReactNode {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  const candidates = useMemo(() => tasks.filter(task => !task.builtin), [tasks])
  const byId = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (needle === '') return candidates
    return candidates.filter(task => {
      const haystack = [task.name, task.description, task.prompt, t(MEMORY_TASK_KIND_LABEL[task.kind]), memoryTaskMetaText(task, t)].join(' ').toLowerCase()
      return needle.split(/\s+/u).filter(Boolean).every(term => haystack.includes(term))
    })
  }, [candidates, query, t])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent): void => {
      const root = rootRef.current
      if (root !== null && event.target instanceof Node && !root.contains(event.target)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const remove = (id: string): void => { onChange(value.filter(item => item !== id)) }
  const toggle = (id: string): void => {
    onChange(value.includes(id) ? value.filter(item => item !== id) : [...value, id])
  }

  return (
    <div className={css.root} ref={rootRef} data-memory-task-picker>
      {value.length > 0 && (
        <div className={css.tags} data-selected-tasks>
          {value.map(id => {
            const name = byId.get(id)?.name ?? id
            return (
              <span key={id} className={css.tag} data-selected-task={id}>
                <span className={css.tagName}>{name}</span>
                <button
                  type="button"
                  className={css.tagRemove}
                  aria-label={`${t('taskPolicyRemove')} ${name}`}
                  onClick={() => { remove(id) }}
                >
                  <IconCloseOutlineRegular size={12} />
                </button>
              </span>
            )
          })}
        </div>
      )}
      <div className={css.searchRow}>
        <div className={css.searchField}>
          <Input
            type="search"
            icon={<IconSearchOutlineRegular size={14} />}
            placeholder={t('taskPolicySearchPlaceholder')}
            aria-label={t('taskPolicySearchPlaceholder')}
            value={query}
            onFocus={() => { setOpen(true) }}
            onClick={() => { setOpen(true) }}
            onChange={(event) => { setQuery(event.currentTarget.value); setOpen(true) }}
          />
        </div>
        <span className={css.count} data-selected-count>{t('taskPolicySelectedCount').replace('{n}', String(value.length))}</span>
      </div>
      {candidates.length === 0 && (
        <p className={css.emptyHint}>{t('taskPolicyEmptyInstall')}</p>
      )}
      {open && (
        <div className={css.menu} role="listbox" aria-multiselectable="true" data-task-picker-options>
          {candidates.length === 0 ? (
            <div className={css.empty}>{t('taskPolicyEmptyInstall')}</div>
          ) : filtered.length === 0 ? (
            <div className={css.empty}>{t('taskPolicyNoMatches')}</div>
          ) : filtered.map(task => {
            const selected = value.includes(task.id)
            return (
              <button
                key={task.id}
                type="button"
                role="option"
                aria-selected={selected}
                className={selected ? css.option + ' ' + css.optionSelected : css.option}
                data-task-option={task.id}
                onClick={() => { toggle(task.id) }}
              >
                <span className={css.check} aria-hidden="true">{selected ? '✓' : ''}</span>
                <span className={css.optionBody}>
                  <span className={css.optionName}>{task.name}</span>
                  <span className={css.optionMeta}>{memoryTaskSummary(task, t)}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}