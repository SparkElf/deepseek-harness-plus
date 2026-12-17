/**
 * Bot detail form: name, avatar, the four persona fields, and the retrieval
 * summary. The parent keys this component by bot id, so the draft seeds from the
 * bot on mount and a selection change remounts a fresh form.
 *
 * @module @sparkelf/dsh-bot-agent/client/BotDetail
 */
import { useState, type ReactNode } from 'react'
import { BackLink, Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  DEFAULT_MEMORY_POLICY_TASK_IDS,
  type BotDraftWire, type BotKbScopeWire, type BotPolicyWire, type BotSelfProfileWire, type BotWire,
  type MemoryTaskKindWire, type MemoryTaskWire,
} from '../api.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { BotAvatarPicker } from './BotAvatarPicker.tsx'
import { BotScopeSection } from './BotScopeSection.tsx'
import type { BotLocaleKey } from './locales.ts'
import css from './BotDetail.module.css'

/** The empty profile a fresh form seeds from. */
const EMPTY_PROFILE: BotSelfProfileWire = { address: '', replyStyle: '', verbosity: '', taboos: '', habits: '', notes: '' }

/** Self-profile fields in display order, each with its copy key. */
const PROFILE_FIELDS = [
  ['address', 'selfProfileAddress'],
  ['replyStyle', 'selfProfileReplyStyle'],
  ['verbosity', 'selfProfileVerbosity'],
  ['taboos', 'selfProfileTaboos'],
  ['habits', 'selfProfileHabits'],
  ['notes', 'selfProfileNotes'],
] as const satisfies ReadonlyArray<readonly [keyof BotSelfProfileWire, BotLocaleKey]>

/** Kind label keys shown beside each bindable memory task. */
const TASK_KIND_LABEL: Record<MemoryTaskKindWire, BotLocaleKey> = {
  perception: 'memoryTaskKindPerception',
  extract: 'memoryTaskKindExtract',
  organize: 'memoryTaskKindOrganize',
}

/** Props of the detail form. */
export interface BotDetailProps {
  /** The bot being edited, or null for a new one. */
  bot: BotWire | null
  t: (key: BotLocaleKey) => string
  saving: boolean
  onSave: (draft: BotDraftWire) => void
  onDelete: () => void
  onStartSession: () => void
  onBack: () => void
  /** Memory tasks offered by the memory-policy binder. */
  memoryTasks?: MemoryTaskWire[]
}

/** One labelled textarea field. */
function Field({ label, placeholder, value, onChange, rows }: {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  rows?: number
}): ReactNode {
  return (
    <label className={css.field}>
      <span className={css.label}>{label}</span>
      <textarea
        className={css.textarea}
        rows={rows ?? 2}
        placeholder={placeholder}
        value={value}
        onChange={(event) => { onChange(event.target.value) }}
      />
    </label>
  )
}

/**
 * Render the detail form.
 * @param props - the bot, copy resolver, and action callbacks.
 * @returns the detail form.
 */
export function BotDetail({ bot, t, saving, onSave, onDelete, onStartSession, onBack, memoryTasks = [] }: BotDetailProps): ReactNode {
  const [name, setName] = useState(bot?.name ?? '')
  const [avatar, setAvatar] = useState(bot?.avatar ?? 'super')
  const [identity, setIdentity] = useState(bot?.preset.identity ?? '')
  const [duties, setDuties] = useState(bot?.preset.duties ?? '')
  const [workStyle, setWorkStyle] = useState(bot?.preset.workStyle ?? '')
  const [replyStyle, setReplyStyle] = useState(bot?.preset.replyStyle ?? '')
  const [summary, setSummary] = useState(bot?.summary ?? '')
  const [selfProfile, setSelfProfile] = useState<BotSelfProfileWire>(bot?.selfProfile ?? EMPTY_PROFILE)
  const [profileEditing, setProfileEditing] = useState(false)
  const [kbScope, setKbScope] = useState<BotKbScopeWire>(bot?.kbScope ?? { mode: 'all', paths: [] })
  const [skillPolicy, setSkillPolicy] = useState<BotPolicyWire>(bot?.skillPolicy ?? { mode: 'all', list: [] })
  const [toolPolicy, setToolPolicy] = useState<BotPolicyWire>(bot?.toolPolicy ?? { mode: 'all', list: [] })
  const [proactive, setProactive] = useState<boolean>(bot?.memoryPolicy?.proactive ?? true)
  const [taskIds, setTaskIds] = useState<string[]>(
    bot?.memoryPolicy?.taskIds ?? [...DEFAULT_MEMORY_POLICY_TASK_IDS],
  )
  const [error, setError] = useState<string | null>(null)

  const toggleTask = (id: string): void => {
    setTaskIds(ids => ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id])
  }

  const submit = (): void => {
    if (name.trim() === '') { setError(t('nameRequired')); return }
    setError(null)
    onSave({
      name: name.trim(), avatar, summary,
      preset: { identity, duties, workStyle, replyStyle },
      selfProfile,
      kbScope, skillPolicy, toolPolicy,
      memoryPolicy: { proactive, taskIds },
    })
  }

  return (
    <div className={css.detail} data-bot-detail>
      <BackLink label={t('back')} onClick={onBack} />
      <div className={css.header}>
        <BotAvatar avatar={avatar} size={48} fill />
        <div className={css.heading}>
          <span className={css.title}>{name === '' ? t('create') : name}</span>
          {bot?.builtin === true && <span className={css.badge}>{t('builtin')}</span>}
        </div>
        {bot !== null && <Button variant="primary" size="sm" onClick={onStartSession}>{t('startSession')}</Button>}
      </div>

      <label className={css.field}>
        <span className={css.label}>{t('fieldName')}</span>
        <input
          className={css.input}
          value={name}
          placeholder={t('fieldName')}
          onChange={(event) => { setName(event.target.value) }}
        />
      </label>

      <div className={css.field}>
        <span className={css.label}>{t('fieldAvatar')}</span>
        <BotAvatarPicker value={avatar} onChange={setAvatar} t={t} />
      </div>

      <Field label={t('fieldSummary')} placeholder={t('summaryPlaceholder')} value={summary} onChange={setSummary} rows={2} />

      <div className={css.section}>{t('presetSection')}</div>
      <Field label={t('fieldIdentity')} placeholder={t('identityPlaceholder')} value={identity} onChange={setIdentity} />
      <Field label={t('fieldDuties')} placeholder={t('dutiesPlaceholder')} value={duties} onChange={setDuties} />
      <Field label={t('fieldWorkStyle')} placeholder={t('workStylePlaceholder')} value={workStyle} onChange={setWorkStyle} />
      <Field label={t('fieldReplyStyle')} placeholder={t('replyStylePlaceholder')} value={replyStyle} onChange={setReplyStyle} />

      <div className={css.section}>{t('proactiveSection')}</div>
      <label className={css.toggleRow}>
        <input
          type="checkbox"
          role="switch"
          aria-label={t('proactiveToggle')}
          checked={proactive}
          onChange={(event) => { setProactive(event.target.checked) }}
        />
        <span>{t('proactiveToggle')}</span>
      </label>
      <p className={css.note}>{t('proactiveHint')}</p>

      <div className={css.section}>{t('taskPolicySection')}</div>
      <p className={css.note}>{t('taskPolicyHint')}</p>
      {memoryTasks.length === 0
        ? <p className={css.note}>{t('taskPolicyEmpty')}</p>
        : (
          <div className={css.taskGrid} data-task-policy>
            {memoryTasks.map(task => (
              <label key={task.id} className={css.taskOption}>
                <input
                  type="checkbox"
                  checked={taskIds.includes(task.id)}
                  onChange={() => { toggleTask(task.id) }}
                />
                <span>{task.name}</span>
                {task.builtin && <span className={css.badge}>{t('memoryTaskBuiltin')}</span>}
                <span className={css.taskMeta}>{t(TASK_KIND_LABEL[task.kind])}</span>
              </label>
            ))}
          </div>
        )}

      {bot !== null && (
        <>
          <div className={css.profileHeader}>
            <span className={css.section}>{t('selfProfileSection')}</span>
            <Button size="sm" onClick={() => { setProfileEditing(editing => !editing) }}>
              {profileEditing ? t('selfProfileDone') : t('selfProfileEdit')}
            </Button>
          </div>
          {profileEditing ? (
            PROFILE_FIELDS.map(([field, key]) => (
              <Field
                key={field}
                label={t(key)}
                placeholder={t(key)}
                value={selfProfile[field]}
                onChange={(value) => { setSelfProfile(profile => ({ ...profile, [field]: value })) }}
              />
            ))
          ) : (
            <div className={css.profileCard} data-self-profile>
              {PROFILE_FIELDS.every(([field]) => selfProfile[field].trim() === '') ? (
                <span className={css.profileEmpty}>{t('selfProfileEmpty')}</span>
              ) : (
                PROFILE_FIELDS.map(([field, key]) => selfProfile[field].trim() !== '' && (
                  <div key={field} className={css.profileRow}>
                    <span className={css.profileLabel}>{t(key)}</span>
                    <span className={css.profileValue}>{selfProfile[field]}</span>
                  </div>
                ))
              )}
            </div>
          )}
          <p className={css.note}>{t('selfProfileNote')}</p>
        </>
      )}

      <p className={css.note}>{t('readonlyPolicy')}</p>

      <BotScopeSection
        kbScope={kbScope}
        skillPolicy={skillPolicy}
        toolPolicy={toolPolicy}
        onKbScope={setKbScope}
        onSkillPolicy={setSkillPolicy}
        onToolPolicy={setToolPolicy}
        t={t}
      />

      {error !== null && <p className={css.error} role="alert">{error}</p>}
      <div className={css.actions}>
        <Button variant="primary" disabled={saving} onClick={submit}>{saving ? t('saving') : t('save')}</Button>
        <Button onClick={onBack}>{t('cancel')}</Button>
        {bot !== null && bot.builtin !== true && <Button variant="outline" className={css.danger} onClick={onDelete}>{t('delete')}</Button>}
      </div>
    </div>
  )
}
