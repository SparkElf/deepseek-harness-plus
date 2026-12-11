/**
 * Boot-reload race: the inject fiber can deactivate while `sync()` is awaiting a
 * catalog read (a market hot-mount reloads the boot). The continuation must then
 * abandon silently instead of registering a prompt section on the dead fiber,
 * which throws INACTIVE_EFFECT as a fatal unhandled rejection, and a remounted
 * fiber must not end up with a duplicate section from the stale continuation.
 */

import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.ts'

/** One section registration attempt, flagged with the fiber state at call time. */
interface Attempt {
  inactive: boolean
}

/** Resolver for one held catalog read. */
type ReadResolver = (skills: Array<{ name: string }>) => void

/**
 * A Host double whose fiber can deactivate mid-read, mirroring cordis teardown:
 * effect disposers run, and `section()` on the inactive fiber throws the same
 * INACTIVE_EFFECT error the real effect scope raises.
 */
function raceContext() {
  let active = true
  let listCalls = 0
  const attempts: Attempt[] = []
  const sections: Array<{ name: string; text: string; disposed: boolean }> = []
  const listeners = new Set<() => void>()
  const disposers: Array<() => void> = []
  const readResolvers: ReadResolver[] = []
  const context = {
    skills: {
      registerProvider: () => () => undefined,
      list: () => {
        listCalls += 1
        return new Promise<Array<{ name: string }>>(resolve => { readResolvers.push(resolve) })
      },
    },
    inject: (deps: readonly string[], run: (scoped: unknown) => void) => {
      if (!deps.includes('systemPrompt')) return
      run({
        systemPrompt: {
          section: (section: { name: string; order: number; text: string }) => {
            attempts.push({ inactive: !active })
            if (!active) {
              throw Object.assign(new Error('cannot create effect on inactive scope'), { code: 'INACTIVE_EFFECT' })
            }
            const record = { name: section.name, text: section.text, disposed: false }
            sections.push(record)
            return () => { record.disposed = true }
          },
        },
        effect: (run: () => () => void) => { disposers.push(run()) },
      })
    },
    on: (event: string, listener: () => void) => {
      if (event !== 'skills/change') throw new Error('unexpected event: ' + event)
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  return {
    context,
    sections,
    attempts,
    listCalls: () => listCalls,
    emitChange: () => { for (const listener of [...listeners]) listener() },
    /** Resolve every in-flight catalog read as the personal form (query absent). */
    resolveReads: () => { for (const resolve of readResolvers.splice(0)) resolve([]) },
    /** Deactivate the fiber: effect disposers run, later section() calls throw. */
    deactivate: () => {
      active = false
      for (const disposer of disposers.splice(0)) disposer()
    },
    liveSections: () => sections.filter(section => !section.disposed),
    inactiveAttempts: () => attempts.filter(attempt => attempt.inactive).length,
  }
}

/** Drain microtasks and macrotasks so awaited continuations run to completion. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 4; turn += 1) {
    await new Promise(resolve => setImmediate(resolve))
  }
}

describe('form sync boot-reload race', () => {
  it('abandons the in-flight sync silently when the fiber deactivates mid-read', async () => {
    const host = raceContext()
    apply(host.context as never)
    expect(host.listCalls()).toBe(1)
    host.deactivate()
    host.resolveReads()
    await flush()
    expect(host.inactiveAttempts()).toBe(0)
    expect(host.liveSections()).toHaveLength(0)
  })

  it('drops a pending coalesced change when teardown wins the race', async () => {
    const host = raceContext()
    apply(host.context as never)
    host.emitChange()
    host.deactivate()
    host.resolveReads()
    await flush()
    expect(host.inactiveAttempts()).toBe(0)
    expect(host.listCalls()).toBe(1)
    expect(host.liveSections()).toHaveLength(0)
  })

  it('does not duplicate the section when a reload remounts before the stale read lands', async () => {
    const stale = raceContext()
    apply(stale.context as never)
    stale.deactivate()
    const fresh = raceContext()
    apply(fresh.context as never)
    fresh.resolveReads()
    await flush()
    expect(fresh.liveSections()).toHaveLength(1)
    stale.resolveReads()
    await flush()
    expect(stale.inactiveAttempts()).toBe(0)
    expect(stale.liveSections()).toHaveLength(0)
    expect(fresh.liveSections()).toHaveLength(1)
  })
})
