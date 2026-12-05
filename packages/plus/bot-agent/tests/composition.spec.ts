import { describe, expect, it } from 'vitest'
import { policyView } from '../src/composition.ts'

const universe = ['bash', 'read', 'skill', 'kb_search']

describe('policyView', () => {
  it('admits the whole universe under all', () => {
    expect(policyView({ mode: 'all', list: [] }, universe)).toEqual({ mode: 'all', enabled: universe, excluded: [] })
  })

  it('intersects a whitelist with the universe and excludes the rest', () => {
    expect(policyView({ mode: 'allow', list: ['bash', 'unknown'] }, universe)).toEqual({
      mode: 'allow', enabled: ['bash'], excluded: ['read', 'skill', 'kb_search'],
    })
  })

  it('removes a blacklist from the universe and reports it as excluded', () => {
    expect(policyView({ mode: 'deny', list: ['skill'] }, universe)).toEqual({
      mode: 'deny', enabled: ['bash', 'read', 'kb_search'], excluded: ['skill'],
    })
  })

  it('deduplicates the universe', () => {
    expect(policyView({ mode: 'all', list: [] }, ['bash', 'bash']).enabled).toEqual(['bash'])
  })
})
