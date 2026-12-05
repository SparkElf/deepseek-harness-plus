/**
 * The shared view-relative path semantics: prefix coverage and the selection
 * edits the scope tree performs, which the host guard compares against.
 */
import { describe, expect, it } from 'vitest'
import { addSelection, coveredBy, normalizePath, removeSelection, underPrefix } from '../src/paths.ts'

describe('path prefix semantics', () => {
  it('normalizes trimming, leading ./ and trailing slashes', () => {
    expect(normalizePath('  ./personal/local/演示/  ')).toBe('personal/local/演示')
  })

  it('covers the prefix itself and descendants, not siblings', () => {
    expect(underPrefix('personal/local/演示', 'personal/local/演示')).toBe(true)
    expect(underPrefix('personal/local/演示/a.md', 'personal/local/演示')).toBe(true)
    expect(underPrefix('personal/local/演示2/a.md', 'personal/local/演示')).toBe(false)
    expect(underPrefix('global/制度', 'personal/local')).toBe(false)
  })

  it('reports coverage only through a different selected prefix', () => {
    expect(coveredBy('personal/local/演示/a.md', ['personal/local/演示'])).toBe(true)
    expect(coveredBy('personal/local/演示', ['personal/local/演示'])).toBe(false)
    expect(coveredBy('personal/local/笔记.md', ['personal/local/演示'])).toBe(false)
  })
})

describe('selection edits', () => {
  it('appends a new selection and drops entries it covers', () => {
    expect(addSelection(['personal/local/演示/a.md', 'global/制度'], 'personal/local/演示'))
      .toEqual(['global/制度', 'personal/local/演示'])
    expect(addSelection(['personal/local/演示'], 'personal/local/演示')).toEqual(['personal/local/演示'])
  })

  it('removes one exact path and keeps the rest', () => {
    expect(removeSelection(['personal/local/演示', 'global/制度'], 'personal/local/演示')).toEqual(['global/制度'])
  })
})
