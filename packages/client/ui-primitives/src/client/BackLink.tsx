/**
 * The detail page's back row: one full-width line, arrow and label left-aligned,
 * a hairline below separating the return action from the detail content. The
 * row is the page's first line; content opens beneath it.
 *
 * @module @deepseek-ai/dsh-client-ui-primitives/client/BackLink
 */
import type { ReactNode } from 'react'
import { IconChevronLeftOutlineRegular } from './icons/index.tsx'
import css from './BackLink.module.css'

/**
 * Render the back row.
 * @param props.label - localized return text shown beside the arrow.
 * @param props.onClick - returns to the owning list.
 * @returns the full-width back row.
 */
export function BackLink({ label, onClick }: { label: string; onClick: () => void }): ReactNode {
  return (
    <button type="button" className={css.backRow} onClick={onClick}>
      <IconChevronLeftOutlineRegular size={16} aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}
