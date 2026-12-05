/**
 * The share dialog's member picker: multi-select deployment members to invite定向.
 *
 * Reads the deployment member directory through the host Remote once, then lets the owner pick
 * invitees. A non-empty selection makes the share `selected` (only those members admitted); an empty
 * selection keeps link sharing. Each picked member becomes a pending invitation the Relay derives.
 * @module @deepseek-ai/dsh-experimental-liveshare/src/client/ShareMemberPicker
 */

import { useEffect, useState, type ReactNode } from 'react'
import { Checkbox } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { MemberDirectoryEntry } from '../share-api-types.ts'
import type { NS } from './locales.ts'
import type { OwnerShares } from './owner-shares.ts'
import css from './ShareDialog.module.css'

/** Props the create form supplies to the member picker. */
export interface ShareMemberPickerProps extends PropsLocale<typeof NS> {
  /** Owner share management the picker reads the member directory through. */
  readonly shares: OwnerShares
  /** Member subjects the owner has picked. */
  readonly selected: readonly string[]
  /** Whether the control is unavailable. */
  readonly disabled: boolean
  /** Record a new selection. */
  readonly onChange: (subjects: readonly string[]) => void
}

/**
 * Render the deployment member multi-select.
 * @param props - Owner shares, current selection, and localized copy.
 * @returns The member picker field.
 */
export function ShareMemberPicker({ shares, selected, disabled, onChange, t }: ShareMemberPickerProps): ReactNode {
  const [members, setMembers] = useState<readonly MemberDirectoryEntry[]>([])
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let active = true
    void shares.members().then((result) => {
      if (!active) return
      if (result.ok) setMembers(result.value.members)
      setLoaded(true)
    }).catch(() => { if (active) setLoaded(true) })
    return () => { active = false }
  }, [shares])

  const toggle = (id: string, checked: boolean) => {
    onChange(checked ? [...selected, id] : selected.filter(subject => subject !== id))
  }

  return (
    <div className={css.permissionBlock}>
      <div className={css.row}>
        <span className={css.rowLabel}>{t('dialog.members')}</span>
        {selected.length > 0
          ? <span className={css.description}>{t('dialog.membersSelected', { count: selected.length })}</span>
          : null}
      </div>
      <p className={css.hint}>{t('dialog.membersHint')}</p>
      {loaded && members.length === 0
        ? <p className={css.hint}>{t('dialog.membersEmpty')}</p>
        : (
          <div className={css.memberList}>
            {members.map(member => (
              <Checkbox
                key={member.id}
                checked={selected.includes(member.id)}
                disabled={disabled}
                label={member.department ? `${member.displayName}（${member.department}）` : member.displayName}
                onChange={(checked) => { toggle(member.id, checked) }}
              />
            ))}
          </div>
        )}
    </div>
  )
}
