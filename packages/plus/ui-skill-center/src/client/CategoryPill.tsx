/**
 * One category filter pill shared by the built-in, personal, and public-market
 * lists: the shared Pill atom plus the count span. Module-level so its click
 * handler stays stable per value.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/CategoryPill
 */
import { useCallback, type ReactNode } from 'react'
import { Pill } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SkillCategory } from './categories.ts'
import css from './SkillCenterPage.module.css'

/** The pill's render inputs. */
export interface CategoryPillProps {
  value: SkillCategory
  active: boolean
  count: number
  label: string
  onSelect: (value: SkillCategory) => void
}

/**
 * Render one category filter pill.
 * @param props - the category value, active state, count, label, and select handler.
 * @returns the pill.
 */
export function CategoryPill({ value, active, count, label, onSelect }: CategoryPillProps): ReactNode {
  const click = useCallback(() => { onSelect(value) }, [onSelect, value])
  return (
    <Pill active={active} onClick={click}>
      {label}
      <span className={css.pillCount}>{count}</span>
    </Pill>
  )
}