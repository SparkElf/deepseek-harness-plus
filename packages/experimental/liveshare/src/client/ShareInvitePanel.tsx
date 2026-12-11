/**
 * The stored share's per-member invitation status, with revoke and re-invite actions.
 *
 * Reads the share's invitations and its confirmed member ACL through the host Remote, shows each
 * member's latest invitation state, and lets the owner revoke an admitted member (removing it from the
 * ACL) or re-invite one whose latest invitation ended. The host owns every side effect; this panel only
 * calls the Remote and re-reads the result.
 * @module @deepseek-ai/dsh-experimental-liveshare/src/client/ShareInvitePanel
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ShareInviteView } from '../share-api-types.ts'
import type { NS } from './locales.ts'
import type { OwnerShares } from './owner-shares.ts'
import css from './ShareDialog.module.css'

/** Props the edit panel supplies to the member invitation section. */
export interface ShareInvitePanelProps extends PropsLocale<typeof NS> {
  /** Owner share management the panel reads invitations and the ACL through. */
  readonly shares: OwnerShares
  /** Share whose invitations this panel shows; nothing renders until one exists. */
  readonly shareId: string | undefined
}

/** Invitation states that still admit the member, so the owner may revoke them. */
const ACTIVE_STATUSES: ReadonlySet<ShareInviteView['status']> = new Set(['pending', 'accepted_remote', 'forked'])

/** Status ink: admitted members read as success, a waiting one as secondary, an ended one as tertiary. */
const STATUS_CLASS: Record<ShareInviteView['status'], string | undefined> = {
  pending: css.invitePending,
  accepted_remote: css.inviteActive,
  forked: css.inviteActive,
  rejected: css.inviteEnded,
  expired: css.inviteEnded,
  revoked: css.inviteEnded,
}

/** Locale key for one invitation status. */
function statusKey(status: ShareInviteView['status']): `dialog.invites.status.${ShareInviteView['status']}` {
  return `dialog.invites.status.${status}`
}

/** One invitation row: its action names its own member subject. */
function InviteRow({ invite, statusLabel, actionLabel, busy, onAction }: {
  readonly invite: ShareInviteView
  readonly statusLabel: string
  readonly actionLabel: string
  readonly busy: boolean
  readonly onAction: (subjectId: string) => void
}): ReactNode {
  const act = useCallback((): void => { onAction(invite.subjectId) }, [onAction, invite.subjectId])
  return (
    <div className={css.inviteRow}>
      <span className={css.identityName}>{invite.displayName}</span>
      <span className={STATUS_CLASS[invite.status]}>{statusLabel}</span>
      <Button variant="ghost" size="sm" disabled={busy} onClick={act}>{actionLabel}</Button>
    </div>
  )
}

/**
 * Read the confirmed member subjects out of one share's raw access payload.
 * @param access - Raw `access` field the host listed for the share.
 * @returns The selected member subjects, empty when the share carries no selected ACL.
 */
function readAclSubjects(access: unknown): readonly string[] {
  if (typeof access !== 'object' || access === null) return []
  const selected = (access as { readonly selected?: unknown }).selected
  if (!Array.isArray(selected)) return []
  return selected.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return []
    const subjectId = (entry as { readonly subjectId?: unknown }).subjectId
    return typeof subjectId === 'string' && subjectId !== '' ? [subjectId] : []
  })
}

/**
 * Keep each member's latest invitation, so a re-invite replaces the ended record it supersedes.
 * @param invites - Every invitation the host listed for the share.
 * @returns One invitation per member, the highest version, in first-seen order.
 */
function latestPerMember(invites: readonly ShareInviteView[]): readonly ShareInviteView[] {
  const bySubject = new Map<string, ShareInviteView>()
  for (const invite of invites) {
    const current = bySubject.get(invite.subjectId)
    if (current === undefined || invite.version > current.version) bySubject.set(invite.subjectId, invite)
  }
  return [...bySubject.values()]
}

/**
 * Render the share's member invitations with revoke and re-invite actions.
 * @param props - Owner shares, the share id, and localized copy.
 * @returns The invitation section, or nothing while no share exists.
 */
export function ShareInvitePanel({ shares, shareId, t }: ShareInvitePanelProps): ReactNode {
  const [invites, setInvites] = useState<readonly ShareInviteView[]>([])
  const [subjects, setSubjects] = useState<readonly string[]>([])
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState('')

  useEffect(() => {
    if (shareId === undefined) return
    let active = true
    const load = async (): Promise<void> => {
      try {
        const [listed, invited] = await Promise.all([shares.list(), shares.invites({ shareId })])
        if (!active) return
        if (listed.ok) {
          const share = listed.value.shares.find(candidate => candidate.shareId === shareId)
          setSubjects(readAclSubjects(share?.access))
        }
        if (invited.ok) setInvites(latestPerMember(invited.value.invites))
      } catch (_pollFailed) {
        // The panel keeps the last known invitations when a poll fails.
      }
    }
    void load()
    const timer = setInterval(() => { void load() }, 3000)
    return () => { active = false; clearInterval(timer) }
  }, [shareId, shares])

  const revoke = useCallback(async (subjectId: string): Promise<void> => {
    if (shareId === undefined) return
    setBusy(subjectId)
    setError('')
    try {
      const next = subjects.filter(subject => subject !== subjectId)
      const result = await shares.updateAccess({ shareId, accessMode: 'selected', allowedSubjectIds: next })
      if (!result.ok) throw new Error('revoke rejected')
      setSubjects(next)
    } catch {
      setError(t('dialog.invites.revokeFailed'))
    } finally {
      setBusy(undefined)
    }
  }, [subjects, shares, shareId, t])

  const reinvite = useCallback(async (subjectId: string): Promise<void> => {
    if (shareId === undefined) return
    setBusy(subjectId)
    setError('')
    try {
      const result = await shares.reinvite({ shareId, subjectId })
      if (!result.ok) throw new Error('reinvite rejected')
      const invited = await shares.invites({ shareId })
      if (invited.ok) setInvites(latestPerMember(invited.value.invites))
    } catch {
      setError(t('dialog.invites.reinviteFailed'))
    } finally {
      setBusy(undefined)
    }
  }, [shares, shareId, t])

  const onRevoke = useCallback((subjectId: string): void => { void revoke(subjectId) }, [revoke])
  const onReinvite = useCallback((subjectId: string): void => { void reinvite(subjectId) }, [reinvite])

  if (shareId === undefined) return null

  return (
    <div className={css.permissionBlock}>
      <div className={css.row}>
        <span className={css.rowLabel}>{t('dialog.invites')}</span>
      </div>
      {invites.length === 0
        ? <p className={css.hint}>{t('dialog.invitesEmpty')}</p>
        : (
          <div className={css.memberList}>
            {invites.map(invite => (
              <InviteRow
                key={invite.subjectId}
                invite={invite}
                statusLabel={t(statusKey(invite.status))}
                actionLabel={t(ACTIVE_STATUSES.has(invite.status) ? 'dialog.invites.revoke' : 'dialog.invites.reinvite')}
                busy={busy !== undefined}
                onAction={ACTIVE_STATUSES.has(invite.status) ? onRevoke : onReinvite}
              />
            ))}
          </div>
        )}
      {error === '' ? null : <span className={css.testFail} role="alert">{error}</span>}
    </div>
  )
}
