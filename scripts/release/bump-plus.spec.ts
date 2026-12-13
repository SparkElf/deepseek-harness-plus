/**
 * Regression coverage for the plus-family bump: the reviewed deployment pins on plus-family
 * members must move with the family version, while downstream plugins on their own version
 * lines stay untouched. A stale concrete pin names a release the registry may not carry.
 */
import { describe, expect, it } from 'vitest'
import { syncProfileMemberPins } from './bump-plus.mjs'

const members = new Set(['@sparkelf/dsh-plus', '@sparkelf/dsh-bot-agent', '@sparkelf/dsh-web-runtime-compat'])

/** The consistency contract a registry install relies on: every member pin spells the family version. */
function staleMemberPins(profileDependencies: Record<string, string>, version: string): string[] {
  return Object.keys(profileDependencies).filter(name => members.has(name) && profileDependencies[name] !== version)
}

describe('syncProfileMemberPins', () => {
  it('moves every plus-family member pin to the family version', () => {
    const deps: Record<string, string> = {
      '@sparkelf/dsh-bot-agent': '0.2.9-alpha.272',
      '@sparkelf/dsh-web-runtime-compat': '0.2.9-alpha.272',
      '@sparkelf/dsh-knowledge-base': '0.6.81',
      '@sparkelf/dsh-mineru': '0.1.4',
    }
    const changed = syncProfileMemberPins(deps, members, '0.2.9-alpha.274')
    expect(changed).toBe(2)
    expect(deps['@sparkelf/dsh-bot-agent']).toBe('0.2.9-alpha.274')
    expect(deps['@sparkelf/dsh-web-runtime-compat']).toBe('0.2.9-alpha.274')
    expect(staleMemberPins(deps, '0.2.9-alpha.274')).toEqual([])
  })
  it('leaves downstream plugins on their own version lines untouched', () => {
    const deps: Record<string, string> = { '@sparkelf/dsh-knowledge-base': '0.6.81', '@sparkelf/dsh-mineru': '0.1.4' }
    const changed = syncProfileMemberPins(deps, members, '0.2.9-alpha.274')
    expect(changed).toBe(0)
    expect(deps['@sparkelf/dsh-knowledge-base']).toBe('0.6.81')
    expect(deps['@sparkelf/dsh-mineru']).toBe('0.1.4')
  })
  it('negative control: a bump that leaves a stale member pin fails the consistency contract', () => {
    // The pre-fix bump moved member ranges but not the concrete profile pins; the stale pin
    // names a version the public registry does not carry, so the consistency contract reds.
    const deps: Record<string, string> = { '@sparkelf/dsh-bot-agent': '0.2.9-alpha.272' }
    expect(staleMemberPins(deps, '0.2.9-alpha.274')).toEqual(['@sparkelf/dsh-bot-agent'])
    syncProfileMemberPins(deps, members, '0.2.9-alpha.274')
    expect(staleMemberPins(deps, '0.2.9-alpha.274')).toEqual([])
  })
})