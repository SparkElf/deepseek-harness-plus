import { describe, expect, it } from 'vitest'
import { applyGuardianSubagentLimit } from '../src/guardianSubagentLimit.ts'

// The commit symbol the old global-volatile hack used; the per-tree API must never touch it.
const WRITE = Symbol.for('cosmokit.volatile.write')

/** A stand-in for the subagent service exposing only the per-tree capacity API. */
function service() {
  const calls: Array<[string, number | undefined]> = []
  return {
    calls,
    setTreeCapacity(rootSessionId: string, limit: number | undefined) { calls.push([rootSessionId, limit]) },
  }
}

describe('applyGuardianSubagentLimit', () => {
  it('bounds only the guardian tree through the per-tree API', () => {
    const subagents = service()
    expect(applyGuardianSubagentLimit(subagents, 'guardian-session', 4)).toBe(true)
    expect(subagents.calls).toEqual([['guardian-session', 4]])
  })

  it('accepts the boundary values 1 and 8', () => {
    const subagents = service()
    expect(applyGuardianSubagentLimit(subagents, 'guardian-session', 1)).toBe(true)
    expect(applyGuardianSubagentLimit(subagents, 'guardian-session', 8)).toBe(true)
    expect(subagents.calls).toEqual([['guardian-session', 1], ['guardian-session', 8]])
  })

  it('re-applying the same limit stays in effect', () => {
    const subagents = service()
    expect(applyGuardianSubagentLimit(subagents, 'guardian-session', 4)).toBe(true)
    expect(applyGuardianSubagentLimit(subagents, 'guardian-session', 4)).toBe(true)
    expect(subagents.calls).toEqual([['guardian-session', 4], ['guardian-session', 4]])
  })

  it('never applies an invalid limit', () => {
    const subagents = service()
    for (const value of [0, -1, 4.5, Number.NaN]) {
      expect(applyGuardianSubagentLimit(subagents, 'guardian-session', value)).toBe(false)
    }
    expect(subagents.calls).toEqual([])
  })

  it('never writes the global volatile config', () => {
    let globalLimit = 8
    let globalWrites = 0
    const subagents = {
      ...service(),
      config: {
        maxActiveSubagents: Object.freeze({
          get: () => globalLimit,
          [WRITE]: (value: number) => { globalWrites += 1; globalLimit = value },
        }),
      },
    }
    expect(applyGuardianSubagentLimit(subagents, 'guardian-session', 4)).toBe(true)
    expect(globalWrites).toBe(0)
    expect(globalLimit).toBe(8)
    expect(subagents.calls).toEqual([['guardian-session', 4]])
  })

  it('returns false without throwing when the service is absent or differently shaped', () => {
    expect(applyGuardianSubagentLimit(undefined, 'guardian-session', 4)).toBe(false)
    expect(applyGuardianSubagentLimit(null, 'guardian-session', 4)).toBe(false)
    expect(applyGuardianSubagentLimit({}, 'guardian-session', 4)).toBe(false)
    expect(applyGuardianSubagentLimit({ setTreeCapacity: 42 }, 'guardian-session', 4)).toBe(false)
    // An older base exposing only the global volatile config cannot be bounded per tree.
    expect(applyGuardianSubagentLimit({ config: { maxActiveSubagents: { get: () => 8 } } }, 'guardian-session', 4)).toBe(false)
  })

  it('returns false without throwing when the service rejects the call', () => {
    const subagents = {
      setTreeCapacity() { throw new Error('continuable subagents require the agents service') },
    }
    expect(applyGuardianSubagentLimit(subagents, 'guardian-session', 4)).toBe(false)
  })
})
