/**
 * The share dialog's member picker: a searchable multi-select over the deployment member directory,
 * with manual entry for deployments whose directory is unavailable or empty.
 *
 * Reads the deployment member directory through the host Remote, repeating the read when the address
 * in force changes. With members present, the owner searches them under the client search rule and
 * picks invitees from the filtered list; picked members
 * stay visible as removable chips and the selection survives every query. Without a directory — a
 * personal deployment with no organization backend — the owner types member subjects and presses Enter
 * to add them as chips instead. A non-empty selection makes the share `selected` (only those members
 * admitted); an empty selection keeps link sharing. Each picked member becomes a pending invitation the
 * Relay derives.
 * @module @deepseek-ai/dsh-experimental-liveshare/src/client/ShareMemberPicker
 */

import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react'
import {
  Checkbox, IconCloseOutlineRegular, IconSearchOutlineRegular, Input,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { TextSearchIndex, type SearchKeys } from '@deepseek-ai/dsh-util-text-search'
import type { MemberDirectoryEntry } from '../share-api-types.ts'
import type { NS } from './locales.ts'
import type { OwnerShares } from './owner-shares.ts'
import css from './ShareDialog.module.css'

/** Props the create form supplies to the member picker. */
export interface ShareMemberPickerProps extends PropsLocale<typeof NS> {
  /** Owner share management the picker reads the member directory through. */
  readonly shares: OwnerShares
  /** Address in force; the directory read repeats when it changes, because the Relay resolves members per address. */
  readonly relayAddress: string
  /** Member subjects the owner has picked. */
  readonly selected: readonly string[]
  /** Whether the control is unavailable. */
  readonly disabled: boolean
  /** Record a new selection. */
  readonly onChange: (subjects: readonly string[]) => void
}

/** What the directory read has settled: still reading, answered, or failed. */
type DirectoryPhase = 'loading' | 'ready' | 'unavailable'

/** The fields a member query matches: names and the readable username fuzzy, the opaque subject id literal. */
function memberKeys(member: MemberDirectoryEntry): SearchKeys {
  return {
    fuzzy: [member.displayName, member.username, ...(member.department === null ? [] : [member.department])],
    substring: [member.id],
  }
}

/** One directory row: its checkbox reports the member subject, not the row's own closure. */
function MemberRow({ member, label, checked, disabled, onToggle }: {
  readonly member: MemberDirectoryEntry
  readonly label: string
  readonly checked: boolean
  readonly disabled: boolean
  readonly onToggle: (id: string, checked: boolean) => void
}): ReactNode {
  const change = useCallback((next: boolean): void => { onToggle(member.id, next) }, [onToggle, member.id])
  return <Checkbox checked={checked} disabled={disabled} label={label} onChange={change} />
}

/** One picked member: a chip whose remove action names its own subject. */
function MemberChip({ subject, name, disabled, removeLabel, onRemove }: {
  readonly subject: string
  readonly name: string
  readonly disabled: boolean
  readonly removeLabel: string
  readonly onRemove: (subject: string) => void
}): ReactNode {
  const remove = useCallback((): void => { onRemove(subject) }, [onRemove, subject])
  return (
    <span className={css.memberChip}>
      <span className={css.memberChipName}>{name}</span>
      <button type="button" className={css.memberChipRemove} disabled={disabled} aria-label={removeLabel} onClick={remove}>
        <IconCloseOutlineRegular size={10} />
      </button>
    </span>
  )
}

/**
 * Render the deployment member multi-select with search, chips, and the manual-entry fallback.
 * @param props - Owner shares, current selection, and localized copy.
 * @returns The member picker field.
 */
export function ShareMemberPicker({ shares, relayAddress, selected, disabled, onChange, t }: ShareMemberPickerProps): ReactNode {
  const [members, setMembers] = useState<readonly MemberDirectoryEntry[]>([])
  const [phase, setPhase] = useState<DirectoryPhase>('loading')
  /** The search query in directory mode; the subject being typed in manual mode. */
  const [query, setQuery] = useState('')
  useEffect(() => {
    let active = true
    setPhase('loading')
    void shares.members().then((result) => {
      if (!active) return
      if (result.ok) {
        setMembers(result.value.members)
        setPhase('ready')
      } else {
        setPhase('unavailable')
      }
    }).catch(() => { if (active) setPhase('unavailable') })
    return () => { active = false }
  }, [shares, relayAddress])

  const index = useMemo(() => new TextSearchIndex(members, memberKeys), [members])
  const directoryMode = members.length > 0
  const shown = directoryMode ? index.search(query) : []
  const nameOf = (subject: string): string =>
    members.find(member => member.id === subject)?.displayName ?? subject

  const toggle = useCallback((id: string, checked: boolean): void => {
    onChange(checked ? [...selected, id] : selected.filter(subject => subject !== id))
  }, [onChange, selected])

  const remove = useCallback((subject: string): void => {
    onChange(selected.filter(candidate => candidate !== subject))
  }, [onChange, selected])

  /** Add the typed subject as a chip; a duplicate or blank entry only clears the field. */
  const addTyped = useCallback((): void => {
    const subject = query.trim()
    if (subject !== '' && !selected.includes(subject)) onChange([...selected, subject])
    setQuery('')
  }, [query, selected, onChange])

  const onQueryChange = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setQuery(event.target.value)
  }, [])

  const onManualKey = useCallback((event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault()
      addTyped()
    }
  }, [addTyped])

  const chips = selected.length === 0 ? null : (
    <div className={css.memberChips}>
      {selected.map(subject => (
        <MemberChip
          key={subject}
          subject={subject}
          name={nameOf(subject)}
          disabled={disabled}
          removeLabel={t('dialog.membersRemove', { name: nameOf(subject) })}
          onRemove={remove}
        />
      ))}
    </div>
  )

  return (
    <div className={css.permissionBlock}>
      <div className={css.row}>
        <span className={css.rowLabel}>{t('dialog.members')}</span>
        {selected.length > 0
          ? <span className={css.description}>{t('dialog.membersSelected', { count: selected.length })}</span>
          : null}
      </div>
      {phase === 'loading'
        ? (
          <div className={css.memberList} aria-busy="true">
            <span className={css.memberSkeleton} />
            <span className={css.memberSkeleton} />
            <span className={css.memberSkeleton} />
            <span className={css.hint} role="status">{t('dialog.membersLoading')}</span>
          </div>
        )
        : directoryMode
          ? (
            <>
              <p className={css.hint}>{t('dialog.membersHint')}</p>
              {chips}
              <Input
                icon={<IconSearchOutlineRegular size={14} />}
                value={query}
                disabled={disabled}
                aria-label={t('dialog.membersSearch')}
                placeholder={t('dialog.membersSearch')}
                onChange={onQueryChange}
              />
              {shown.length === 0
                ? <p className={css.hint}>{t('dialog.membersSearchEmpty')}</p>
                : (
                  <div className={css.memberList}>
                    {shown.map(member => (
                      <MemberRow
                        key={member.id}
                        member={member}
                        checked={selected.includes(member.id)}
                        disabled={disabled}
                        label={member.department === null
                          ? member.displayName
                          : t('dialog.memberWithDepartment', { name: member.displayName, department: member.department })}
                        onToggle={toggle}
                      />
                    ))}
                  </div>
                )}
            </>
          )
          : (
            <>
              <p className={css.hint}>{t('dialog.membersManualHint')}</p>
              {chips}
              <Input
                value={query}
                disabled={disabled}
                aria-label={t('dialog.membersManual')}
                placeholder={t('dialog.membersManualPlaceholder')}
                onChange={onQueryChange}
                onKeyDown={onManualKey}
              />
            </>
          )}
    </div>
  )
}
