/**
 * Cross-source ordering for the public-market listing. The host merges each
 * source's rows in read order; the plaza head's ordering control re-orders the
 * merged rows as one list, so a ClawHub row and a LobeHub row compete on the
 * same field. Rows whose source does not serve the active field sort last and
 * the section discloses their count.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/market-sort
 */

import type { MarketSkill } from './api.ts'
import type { SkillCenterLocaleKey } from './locales.ts'

/** The orderings the market head offers. */
export type MarketSort = 'installs' | 'name' | 'updated'

/** Most installed first: LobeHub's `sort=installCount` and ClawHub's `sort=downloads`. */
export const DEFAULT_MARKET_SORT: MarketSort = 'installs'

/** The orderings in menu order. */
export const MARKET_SORTS: readonly MarketSort[] = ['installs', 'name', 'updated']

/** The menu label key of one ordering. */
export const MARKET_SORT_LABEL_KEY: Record<MarketSort, SkillCenterLocaleKey> = {
  'installs': 'market.sort.installs',
  'name': 'market.sort.name',
  'updated': 'market.sort.updated',
}

/**
 * Whether one row carries the active ordering's field. skills.sh serves no
 * updatedAt, and any source may omit installs on a row; those rows sort last.
 * @param skill - the merged market row.
 * @param sort - the active ordering.
 * @returns true when the row can participate in the ordering's comparison.
 */
export function hasSortField(skill: MarketSkill, sort: MarketSort): boolean {
  if (sort === 'installs') return skill.installs !== undefined
  if (sort === 'updated') return skill.updatedAt !== undefined && Number.isFinite(Date.parse(skill.updatedAt))
  return true
}

/** The name a row sorts and displays by. */
const nameOf = (skill: MarketSkill): string => skill.displayName ?? skill.name

/**
 * Compare two merged rows under one ordering: rows missing the field last,
 * then the field descending (installs, updatedAt) or the name ascending, with
 * the name as the tie-break so equal fields keep a deterministic order.
 * @param a - the first row.
 * @param b - the second row.
 * @param sort - the active ordering.
 * @returns a negative number when a sorts first, positive when b sorts first.
 */
export function compareMarketSkills(a: MarketSkill, b: MarketSkill, sort: MarketSort): number {
  const aHas = hasSortField(a, sort)
  const bHas = hasSortField(b, sort)
  if (aHas !== bHas) return aHas ? -1 : 1
  if (aHas && sort === 'installs') return (b.installs ?? 0) - (a.installs ?? 0) || nameOf(a).localeCompare(nameOf(b))
  if (aHas && sort === 'updated') return Date.parse(b.updatedAt ?? '') - Date.parse(a.updatedAt ?? '') || nameOf(a).localeCompare(nameOf(b))
  return nameOf(a).localeCompare(nameOf(b))
}

/**
 * Order the merged listing without mutating it.
 * @param skills - the merged rows in host read order.
 * @param sort - the active ordering.
 * @returns a new array in the ordering's sequence.
 */
export function sortMarketSkills(skills: readonly MarketSkill[], sort: MarketSort): MarketSkill[] {
  return [...skills].sort((a, b) => compareMarketSkills(a, b, sort))
}
