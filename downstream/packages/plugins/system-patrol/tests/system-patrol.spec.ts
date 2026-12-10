import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, selectionOf, sameRoute, type Config } from '../src/index.ts'

interface Listener { (session: { id?: unknown }, event: { type?: unknown; data?: unknown }): void }

function makeHost(options: {
  guardianIds?: string[]
  catalog?: Record<string, string[]>
  defaultSelection?: { provider: string; model: string }
}) {
  const selectModel = vi.fn(async () => ({}))
  const catalog = options.catalog ?? { deepseek: ['chat', 'reasoner'] }
  let listener: Listener | undefined
  const disposers: Array<() => void> = []
  const ctx = {
    get(name: string): unknown {
      switch (name) {
        case 'memoryGuardianSessions':
          return { listSessionIds: async () => options.guardianIds ?? ['g1'] }
        case 'sessionController':
          return { selectModel }
        case 'llm':
          return {
            isModelInCatalog: async (provider: string, model: string) => (catalog[provider] ?? []).includes(model),
            listProviders: () => Object.keys(catalog).map(id => ({ id })),
            listModels: async (provider: string) => (catalog[provider] ?? []).map(id => ({ id })),
          }
        case 'agentDefaultModel':
          return { currentSelection: () => options.defaultSelection ?? { provider: 'deepseek', model: 'reasoner' } }
        default:
          return undefined
      }
    },
    on(_name: string, fn: Listener) {
      listener = fn
      return () => { listener = undefined }
    },
    effect(setup: () => () => void) {
      disposers.push(setup())
    },
    logger: { info: () => {}, warn: () => {} },
  }
  const fire = (type: string, sessionId = 'g1', data?: unknown) => listener?.({ id: sessionId }, { type, data })
  const dispose = () => { for (const d of disposers) d() }
  return { ctx, selectModel, fire, dispose }
}

const config: Config = { enabled: true, intervalMs: 60_000, failureThreshold: 3, fallbackModels: [] }

describe('selectionOf', () => {
  it('reads a well-formed model/selection', () => {
    expect(selectionOf({ type: 'model/selection', data: { provider: 'deepseek', model: 'chat' } }))
      .toEqual({ provider: 'deepseek', model: 'chat' })
  })
  it('ignores other events and malformed payloads', () => {
    expect(selectionOf({ type: 'turn/end' })).toBeUndefined()
    expect(selectionOf({ type: 'model/selection', data: { provider: '' } })).toBeUndefined()
    expect(selectionOf({ type: 'model/selection', data: null })).toBeUndefined()
  })
})

describe('sameRoute', () => {
  it('compares provider and model, not effort', () => {
    expect(sameRoute({ provider: 'a', model: 'm' }, { provider: 'a', model: 'm', reasoningEffort: 'high' })).toBe(true)
    expect(sameRoute({ provider: 'a', model: 'm' }, { provider: 'a', model: 'n' })).toBe(false)
  })
})

describe('patrol failover', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('switches after the failure threshold of failed attempts', async () => {
    const host = makeHost({})
    apply(host.ctx as never, config)
    await vi.advanceTimersByTimeAsync(300) // initial probe: model available, no switch
    expect(host.selectModel).not.toHaveBeenCalled()
    host.fire('assistant/attempt'); host.fire('assistant/attempt'); host.fire('assistant/attempt')
    await vi.advanceTimersByTimeAsync(400)
    expect(host.selectModel).toHaveBeenCalledWith({ sessionId: 'g1', provider: 'deepseek', model: 'chat' })
    host.dispose()
  })

  it('a success resets the failure run', async () => {
    const host = makeHost({})
    apply(host.ctx as never, config)
    await vi.advanceTimersByTimeAsync(300)
    host.fire('assistant/attempt'); host.fire('assistant/attempt')
    host.fire('assistant/message')
    host.fire('assistant/attempt'); host.fire('assistant/attempt')
    await vi.advanceTimersByTimeAsync(400)
    expect(host.selectModel).not.toHaveBeenCalled()
    host.dispose()
  })

  it('switches when the current model is unavailable', async () => {
    const host = makeHost({ catalog: { deepseek: ['chat'] } }) // reasoner not in catalog
    apply(host.ctx as never, config)
    await vi.advanceTimersByTimeAsync(300)
    expect(host.selectModel).toHaveBeenCalledWith({ sessionId: 'g1', provider: 'deepseek', model: 'chat' })
    host.dispose()
  })

  it('ignores non-guardian sessions', async () => {
    const host = makeHost({ guardianIds: ['g1'] })
    apply(host.ctx as never, config)
    await vi.advanceTimersByTimeAsync(300)
    host.fire('assistant/attempt', 'other'); host.fire('assistant/attempt', 'other'); host.fire('assistant/attempt', 'other')
    await vi.advanceTimersByTimeAsync(400)
    expect(host.selectModel).not.toHaveBeenCalled()
    host.dispose()
  })
})
