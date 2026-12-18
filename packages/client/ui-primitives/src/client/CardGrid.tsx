/**
 * Responsive card grid for catalog lists: an unstyled list whose track fills the
 * column with as many cards as fit at a readable width. Shared by the skill
 * center and the memory task library so both card lists keep one geometry.
 *
 * @module @deepseek-ai/dsh-client-ui-primitives/client/CardGrid
 */
import type { ReactNode, Ref } from 'react'
import css from './CardGrid.module.css'

/** Props of the card grid. */
export interface CardGridProps {
  /** The card rows. */
  children: ReactNode
  /** Ref to the list element, for pagers that scroll back to the top. */
  listRef?: Ref<HTMLUListElement> | undefined
  /** Data attributes forwarded onto the list (tests, style hooks). */
  dataAttributes?: Readonly<Record<`data-${string}`, string | undefined>> | undefined
}

/**
 * Render one responsive card grid list.
 * @param props - the rows and optional list hooks.
 * @returns the list element.
 */
export function CardGrid({ children, listRef, dataAttributes }: CardGridProps): ReactNode {
  return (
    <ul className={css.cards} ref={listRef} data-card-grid="" {...dataAttributes}>
      {children}
    </ul>
  )
}
