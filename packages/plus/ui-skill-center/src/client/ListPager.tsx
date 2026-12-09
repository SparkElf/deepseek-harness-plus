/**
 * The page-number pager shared by the built-in, personal, and public-market
 * lists: previous/next icon buttons around numbered page pills, right-aligned
 * under the list. Patterned on LobeHub's skill-market pagination — prev/next
 * with numbered pages and a marked current page — rendered with the shared
 * Pill atom and the panel's icon button; no LobeHub application code is copied.
 * A page change scrolls the list back to its top so the new page reads from
 * its first row.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/ListPager
 */
import { useCallback, type ReactNode, type RefObject } from 'react'
import { IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, Pill } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SkillCenterLocaleKey } from './locales.ts'
import css from './SkillCenterPage.module.css'

/** Rows per page across the skill center's complete lists. */
export const PAGE_SIZE = 24

/** The pager's render inputs. */
export interface ListPagerProps {
  /** The 1-based page currently shown. */
  page: number
  /** Total pages; the pager renders nothing at one page or fewer. */
  pageCount: number
  /** Translate one skill-center message key. */
  t: (key: SkillCenterLocaleKey, params?: Record<string, unknown>) => string
  /** Report the newly selected page. */
  onPageChange: (page: number) => void
  /** The list element a page change scrolls back to the top. */
  listRef: RefObject<HTMLElement | null>
}

/**
 * The numbered window: first and last page always, the current page with one
 * neighbour each side, and an ellipsis wherever pages are skipped. Near an
 * edge the window grows to three numbers on that side.
 * @param page - the 1-based current page.
 * @param pageCount - total pages, at least 1.
 * @returns page numbers and `gap` markers in render order.
 */
export function pagerItems(page: number, pageCount: number): readonly (number | 'gap')[] {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, index) => index + 1)
  const start = Math.max(2, Math.min(page - 1, pageCount - 3))
  const end = Math.min(pageCount - 1, Math.max(page + 1, 4))
  const items: (number | 'gap')[] = [1]
  if (start > 2) items.push('gap')
  for (let number = start; number <= end; number += 1) items.push(number)
  if (end < pageCount - 1) items.push('gap')
  items.push(pageCount)
  return items
}

/**
 * Render the shared list pager.
 * @param props - the current page, page count, translator, change handler, and list ref.
 * @returns the pager navigation, or null when the list fits one page.
 */
export function ListPager({ page, pageCount, t, onPageChange, listRef }: ListPagerProps): ReactNode {
  const go = useCallback((next: number): void => {
    if (next < 1 || next > pageCount || next === page) return
    onPageChange(next)
    const list = listRef.current
    // jsdom does not implement scrollIntoView; the guard keeps the page change
    // testable there while browsers scroll the new page's first row into view.
    if (list !== null && typeof list.scrollIntoView === 'function') list.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [listRef, onPageChange, page, pageCount])
  if (pageCount <= 1) return null
  return (
    <nav className={css.pager} aria-label={t('pager.label')} data-pager>
      <button
        type="button"
        className={css.iconButton}
        data-pager-prev
        aria-label={t('pager.prev')}
        title={t('pager.prev')}
        disabled={page <= 1}
        onClick={() => { go(page - 1) }}
      >
        <span className={css.iconWrap} aria-hidden="true"><IconChevronLeftOutlineRegular size={14} /></span>
      </button>
      {pagerItems(page, pageCount).map((item, index) => item === 'gap'
        ? <span key={'gap-' + String(index)} className={css.pagerGap} aria-hidden="true">…</span>
        : (
          <Pill
            key={item}
            active={item === page}
            data-pager-page={item}
            aria-label={t('pager.page', { n: item })}
            aria-current={item === page ? 'page' : undefined}
            onClick={() => { go(item) }}
          >
            {item}
          </Pill>
        ))}
      <button
        type="button"
        className={css.iconButton}
        data-pager-next
        aria-label={t('pager.next')}
        title={t('pager.next')}
        disabled={page >= pageCount}
        onClick={() => { go(page + 1) }}
      >
        <span className={css.iconWrap} aria-hidden="true"><IconChevronRightOutlineRegular size={14} /></span>
      </button>
    </nav>
  )
}
