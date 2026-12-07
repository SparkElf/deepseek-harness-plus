/**
 * Transient failure notice for skill deletions.
 *
 * The panel reports a failed deletion into one source, and one `shell.overlay`
 * entry renders it as the app-wide banner, so the notice outlives the panel the
 * deletion started in. A successful deletion raises no banner: the refreshed
 * list without the row is its own confirmation.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/DeleteNotice
 */
import type { ReactNode } from 'react'
import { IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, PropsHooks, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'

/** One reported failure; `seq` keys the banner so a re-show restarts its cycle. */
export interface DeleteNoticeState {
  readonly seq: number
  readonly message: string
}

/** The notice source the panel reports into and the overlay entry reads. */
export interface DeleteNoticeSource {
  readonly hooks: {
    /** Current notice for the overlay entry, or null while none shows. */
    readonly notice: HostObservable<DeleteNoticeState | null>
  }
  /** Show the notice of one failed deletion. */
  readonly report: (message: string) => void
  /** Clear the shown notice. */
  readonly dismiss: () => void
}

/**
 * Create the one deletion-failure source the overlay entry shows.
 * @returns the observable notice with its report and dismiss actions.
 */
export function createDeleteNoticeSource(): DeleteNoticeSource {
  let state: DeleteNoticeState | null = null
  let seq = 0
  const listeners = new Set<() => void>()
  const publish = (next: DeleteNoticeState | null): void => {
    state = next
    for (const listener of listeners) listener()
  }
  return {
    hooks: {
      notice: {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      },
    },
    report: (message) => { publish({ seq: ++seq, message }) },
    dismiss: () => { publish(null) },
  }
}

/** Props of the `shell.overlay` entry: the notice hook, its dismissal, and the locale seat. */
export type SkillDeleteNoticeProps =
  PropsRuntime<'shell.overlay'>
  & PropsLocale<'skillCenter'>
  & Omit<DeleteNoticeSource, 'hooks' | 'report'>
  & PropsHooks<DeleteNoticeSource['hooks']>

/**
 * Render the current deletion-failure notice as the app-wide warning banner.
 * @param props - the notice hook, its dismissal, and the locale seat.
 * @returns the banner on display, or null.
 */
export function SkillDeleteNotice({ useNotice, dismiss, t }: SkillDeleteNoticeProps): ReactNode {
  const notice = useNotice(current => current)
  if (notice === null) return null
  return (
    <Toast
      key={notice.seq}
      text={t('delete.failed') + ': ' + notice.message}
      icon={<IconWarningOutlineRegular />}
      onDone={dismiss}
    />
  )
}