/**
 * One catalog card row: a leading icon, the title with optional badges, a
 * one-line summary, and trailing controls (switch, actions, overflow menu). The
 * shell owns the shared row geometry and hover/focus states; each page supplies
 * its own icon, badges, summary, and controls. When `onOpen` is set the body is
 * a button that opens the row's detail view.
 *
 * @module @deepseek-ai/dsh-client-ui-primitives/client/CardRow
 */
import type { ReactNode } from 'react'
import css from './CardRow.module.css'

/** Props of one card row. */
export interface CardRowProps {
  /** Leading icon slot. */
  icon: ReactNode
  /** Row title. */
  title: ReactNode
  /** Badges shown beside the title. */
  badges?: ReactNode | undefined
  /** One-line summary under the title. */
  summary: ReactNode
  /** Extra lines under the summary (for example a review note). */
  detail?: ReactNode | undefined
  /** Controls aligned at the row's right edge. */
  trailing?: ReactNode | undefined
  /** Opens the row's detail view; the body becomes a button when set. */
  onOpen?: (() => void) | undefined
  /** Dims a row that is present but not the subject of the current view. */
  dimmed?: boolean | undefined
  /** Hover tooltip on the row element. */
  tooltip?: string | undefined
  /** Row-level data attributes for tests and style hooks. */
  dataAttributes?: Readonly<Record<`data-${string}`, string | undefined>> | undefined
}

/**
 * Render one catalog card row.
 * @param props - icon, copy, badges, trailing controls, and row hooks.
 * @returns the row list item.
 */
export function CardRow({
  icon, title, badges, summary, detail, trailing, onOpen, dimmed, tooltip, dataAttributes,
}: CardRowProps): ReactNode {
  const body = (
    <>
      {icon}
      <span className={css.rowBody}>
        <span className={css.rowTitleRow}>
          <span className={css.rowTitle} data-card-title="">{title}</span>
          {badges}
        </span>
        <span className={css.rowSummary} data-card-summary="">{summary}</span>
        {detail}
      </span>
    </>
  )
  const rowClass = dimmed === true ? css.row + ' ' + css.rowDimmed : css.row
  return (
    <li className={rowClass} title={tooltip} data-card-row="" {...dataAttributes}>
      {onOpen === undefined
        ? <div className={css.rowMain} data-card-body="">{body}</div>
        : <button type="button" className={css.rowMain + ' ' + css.rowMainButton} data-card-body="" onClick={onOpen}>{body}</button>}
      {trailing === undefined ? null : <div className={css.rowEnd} data-card-end="">{trailing}</div>}
    </li>
  )
}
