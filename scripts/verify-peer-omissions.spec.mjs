/**
 * Negative-control coverage for the workspace image peer sweep's intentional-omission allowlist.
 * The team image omits the computer-use capability, so the cua driver packages' hard peer on it
 * is tolerated; a MISSING peer outside the allowlist must still fail the gate.
 */
import { describe, expect, it } from 'vitest'
import { INTENTIONAL_PEER_OMISSIONS, isIntentionalPeerOmission } from '../images/workspace/acceptance/peer-omissions.mjs'

const CUA = '@deepseek-ai/dsh-cua-macos'
const COMPUTER_USE = '@deepseek-ai/dsh-computer-use'

describe('isIntentionalPeerOmission', () => {
  it('tolerates the omitted computer-use peer declared by an allowed cua package', () => {
    for (const declarer of INTENTIONAL_PEER_OMISSIONS[0].declaredBy) {
      expect(isIntentionalPeerOmission(COMPUTER_USE, declarer)).toBe(true)
    }
  })
  it('negative control: the same omitted peer declared by a non-allowlisted package still fails', () => {
    expect(isIntentionalPeerOmission(COMPUTER_USE, '@deepseek-ai/dsh-some-other-plugin')).toBe(false)
  })
  it('negative control: a different missing peer declared by an allowlisted package still fails', () => {
    expect(isIntentionalPeerOmission('@deepseek-ai/dsh-fs', CUA)).toBe(false)
  })
  it('negative control: an empty allowlist tolerates nothing', () => {
    expect(isIntentionalPeerOmission(COMPUTER_USE, CUA, [])).toBe(false)
  })
  it('the allowlist records the three cua declarers and a reason', () => {
    const entry = INTENTIONAL_PEER_OMISSIONS.find(e => e.peer === COMPUTER_USE)
    expect(entry?.declaredBy).toEqual([
      '@deepseek-ai/dsh-cua-macos',
      '@deepseek-ai/dsh-cua-windows',
      '@deepseek-ai/dsh-experimental-computer-use-cua-driver-native',
    ])
    expect(entry?.reason).toMatch(/computer-use/u)
  })
})