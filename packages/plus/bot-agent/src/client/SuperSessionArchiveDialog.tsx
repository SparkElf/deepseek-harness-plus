/**
 * The archive-protection dialog for the built-in super assistant's dedicated
 * session: the Host refuses every direct archive, and this `shell.overlay`
 * entry offers the sanctioned reinitialization instead of a silent failure.
 *
 * @module @sparkelf/dsh-bot-agent/client/SuperSessionArchiveDialog
 */
import { useCallback, useState, type ReactNode } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, PropsHooks, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import css from './SuperSessionArchiveDialog.module.css'

/** The overlay share: the pending protected session, its settlement, and the reinitialization hop. */
export interface SuperSessionArchiveInjected {
  hooks: {
    /** The protected session whose archive was refused, until the dialog consumes or cancels it. */
    archiveGuardRequest: HostObservable<SessionId | null>
  }
  /** Consume or cancel the pending request. */
  settleArchiveGuard: () => void
  /** Archive the protected session and create a fresh greeted one; opens the new session on success. */
  reinitSuperSession: () => Promise<void>
}

/** Props of the protection dialog's `shell.overlay` entry. */
export type SuperSessionArchiveDialogProps =
  PropsRuntime<'shell.overlay'>
  & PropsLocale<'botAgent'>
  & Omit<SuperSessionArchiveInjected, 'hooks'>
  & PropsHooks<SuperSessionArchiveInjected['hooks']>

/**
 * The `shell.overlay` entry: nothing while no request is pending, otherwise one
 * dialog per protected session. Confirming reinitializes; cancelling leaves the
 * session untouched.
 * @param props - the request hook, its settlement, the reinitialization hop, and the locale seat.
 * @returns the open dialog, or null.
 */
export function SuperSessionArchiveDialog({
  useArchiveGuardRequest, settleArchiveGuard, reinitSuperSession, t,
}: SuperSessionArchiveDialogProps): ReactNode {
  const request = useArchiveGuardRequest(pending => pending)
  if (request === null) return null
  return <ArchiveGuardForm key={request} settle={settleArchiveGuard} reinit={reinitSuperSession} t={t} />
}

/** One request's dialog: in-flight and error state die with it. */
function ArchiveGuardForm({ settle, reinit, t }: {
  settle: () => void
  reinit: () => Promise<void>
  t: SuperSessionArchiveDialogProps['t']
}): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = useCallback((): void => {
    if (busy) return
    settle()
  }, [busy, settle])
  const confirm = useCallback((): void => {
    setBusy(true)
    setError(null)
    reinit().then(() => {
      setBusy(false)
      settle()
    }).catch((reason: unknown) => {
      setBusy(false)
      setError(reason instanceof Error ? reason.message : String(reason))
    })
  }, [reinit, settle])
  return (
    <Modal
      open
      onClose={close}
      closeLabel={t('close')}
      title={t('archiveGuardTitle')}
      description={t('archiveGuardDesc')}
      footer={(
        <>
          <Button variant="outline" disabled={busy} onClick={close}>{t('cancel')}</Button>
          <Button variant="primary" disabled={busy} onClick={confirm}>{t('archiveGuardReinit')}</Button>
        </>
      )}
    >
      {busy && <p className={css.status} role="status">{t('archiveGuardPending')}</p>}
      {error !== null && <p className={css.error} role="alert">{error}</p>}
    </Modal>
  )
}
