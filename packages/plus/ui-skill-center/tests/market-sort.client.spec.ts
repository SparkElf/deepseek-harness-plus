/**
 * Cross-source market ordering: installs/updatedAt descending with missing
 * fields last, name ascending, deterministic tie-breaks, and no mutation of
 * the host's merged read order.
 */
import { describe, expect, it } from 'vitest'
import type { MarketSkill, MarketSourceId } from '../src/client/api.ts'
import { DEFAULT_MARKET_SORT, hasSortField, sortMarketSkills } from '../src/client/market-sort.ts'

const row = (name: string, source: MarketSourceId, extra: Partial<MarketSkill> = {}): MarketSkill =>
  ({ source, id: source + ':' + name, name, tags: [], ...extra })

describe('market ordering', () => {
  it('defaults to most installed and interleaves the sources on one field', () => {
    expect(DEFAULT_MARKET_SORT).toBe('installs')
    const merged = [
      row('claw-mid', 'clawhub', { installs: 300 }),
      row('lobe-top', 'lobehub', { installs: 500 }),
      row('claw-low', 'clawhub', { installs: 100 }),
    ]
    expect(sortMarketSkills(merged, 'installs').map(skill => skill.name)).toEqual(['lobe-top', 'claw-mid', 'claw-low'])
  })

  it('sorts rows missing installs last and breaks install ties by name', () => {
    const merged = [
      row('no-installs', 'lobehub'),
      row('beta', 'clawhub', { installs: 10 }),
      row('alpha', 'lobehub', { installs: 10 }),
    ]
    expect(sortMarketSkills(merged, 'installs').map(skill => skill.name)).toEqual(['alpha', 'beta', 'no-installs'])
  })

  it('orders names A-Z by the displayed name', () => {
    const merged = [
      row('zeta', 'clawhub', { displayName: 'Zeta' }),
      row('alpha', 'lobehub'),
      row('mid', 'clawhub', { displayName: 'Mid' }),
    ]
    expect(sortMarketSkills(merged, 'name').map(skill => skill.name)).toEqual(['alpha', 'mid', 'zeta'])
  })

  it('orders recently updated first and keeps undated rows last', () => {
    const merged = [
      row('old', 'clawhub', { updatedAt: '2026-12-01T00:00:00.000Z' }),
      row('undated', 'skills-sh'),
      row('new', 'lobehub', { updatedAt: '2026-12-09T00:00:00.000Z' }),
      row('bad-date', 'clawhub', { updatedAt: 'not-a-date' }),
    ]
    expect(sortMarketSkills(merged, 'updated').map(skill => skill.name)).toEqual(['new', 'old', 'bad-date', 'undated'])
    expect(hasSortField(merged[3]!, 'updated')).toBe(false)
    expect(hasSortField(merged[1]!, 'updated')).toBe(false)
    expect(hasSortField(merged[0]!, 'installs')).toBe(false)
  })

  it('does not mutate the merged read order', () => {
    const merged = [row('b', 'clawhub', { installs: 1 }), row('a', 'lobehub', { installs: 2 })]
    const before = merged.map(skill => skill.name)
    sortMarketSkills(merged, 'installs')
    expect(merged.map(skill => skill.name)).toEqual(before)
  })
})