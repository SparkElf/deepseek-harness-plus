import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createEgoSession } from '../core/carrier-session.ts'
import {
  defineJourney,
  JourneyContractError,
  JourneyExecutionError,
  runJourney,
} from '../core/journey.ts'
import type { EgoPageLike, RuntimeErrorEvent, TestKitConfig, UiFlowSession } from '../core/types.ts'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

function createMockEgoSessionAndEmitter(evidenceDir: string) {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>()
  let currentUrl = 'http://app.test/'

  const egoPage: EgoPageLike = {
    url: () => currentUrl,
    goto: async (u) => { currentUrl = u },
    reload: async () => {},
    evaluate: async () => undefined as never,
    screenshot: async (opts) => {
      if (opts?.path) writeFileSync(opts.path, 'png')
    },
    on: (event, fn) => {
      const list = handlers.get(event) ?? []
      list.push(fn as (...args: unknown[]) => void)
      handlers.set(event, list)
    },
  }

  return {
    ui: createEgoSession(egoPage, { baseUrl: 'http://app.test', evidenceDir }),
    emit(event: string, payload: unknown) {
      for (const h of handlers.get(event) ?? []) h(payload)
    },
  }
}

describe('journey contract and closed-loop runner', () => {
  it('rejects missing persistenceCheck and invalid mutatesState:false contracts at definition time', () => {
    expect(() =>
      defineJourney({
        id: 'missing.persistence',
        domain: 'auth',
        title: 'Missing persistence',
        tier: 'both',
        async setup() {},
        async act() {},
        async assertLive() {},
        async cleanup() {},
      }),
    ).toThrowError(JourneyContractError)

    expect(() =>
      defineJourney({
        id: 'missing.reason',
        domain: 'auth',
        title: 'Missing nonMutationReason',
        tier: 'both',
        mutatesState: false,
        async setup() {},
        async act() {},
        async assertLive() {},
        async cleanup() {},
      }),
    ).toThrowError(/nonMutationReason/)

    expect(() =>
      defineJourney({
        id: 'short.reason',
        domain: 'auth',
        title: 'Short nonMutationReason',
        tier: 'both',
        mutatesState: false,
        nonMutationReason: 'short',
        async setup() {},
        async act() {},
        async assertLive() {},
        async cleanup() {},
      }),
    ).toThrowError(/at least 8/)

    const validNonMutating = defineJourney({
      id: 'read.only',
      domain: 'auth',
      title: 'Read-only status check',
      tier: 'both',
      mutatesState: false,
      nonMutationReason: 'Only inspects read-only header badge without writing state',
      async setup() {},
      async act() {},
      async assertLive() {},
      async cleanup() {},
    })
    expect(validNonMutating.id).toBe('read.only')
  })

  it('rejects legacy headless/ego tiers at definition time (single ego carrier, ci-ego/real-carrier/both lanes)', () => {
    for (const tier of ['headless', 'ego', 'playwright'] as const) {
      expect(() =>
        defineJourney({
          id: `legacy.${tier}`,
          domain: 'auth',
          title: 'Legacy tier rejection',
          tier: tier as never,
          mutatesState: false,
          nonMutationReason: 'Legacy tier contract rejection check',
          async setup() {},
          async act() {},
          async assertLive() {},
          async cleanup() {},
        }),
      ).toThrowError(/invalid tier/)
    }
    for (const tier of ['ci-ego', 'real-carrier', 'both'] as const) {
      const def = defineJourney({
        id: `lane.${tier}`,
        domain: 'auth',
        title: 'Lane tier acceptance',
        tier,
        mutatesState: false,
        nonMutationReason: 'Lane tier contract acceptance check',
        async setup() {},
        async act() {},
        async assertLive() {},
        async cleanup() {},
      })
      expect(def.tier).toBe(tier)
    }
  })

  it('executes all phases in exact order, isolates act(ui), and strips write handles from ReadVerifyContext', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atk-journey-ok-'))
    tempDirs.push(dir)
    const { ui } = createMockEgoSessionAndEmitter(dir)

    const trace: string[] = []
    const db = new Map<string, string>()

    const config: TestKitConfig<{ prefix: string }> = {
      baseUrl: 'http://app.test',
      evidenceDir: dir,
      tiers: {},
      adapter: {
        resolveEnv: () => ({ prefix: 'rec' }),
        authenticate: async (_ui, role) => { trace.push(`auth:${role}`) },
        seedState: async () => { trace.push('seed') },
        cleanupState: async () => { trace.push('cleanupState') },
        restartApp: async () => { trace.push('restartApp') },
        waitForReady: async () => { trace.push('waitForReady') },
        readBackendState: async <T>(query: string) => db.get(query) as T,
      },
    }

    const journey = defineJourney<{ key: string }, { prefix: string }>({
      id: 'settings.restart',
      domain: 'settings',
      title: 'Settings persist across carrier restart',
      tier: 'both',
      async setup(ctx) {
        trace.push('setup')
        await ctx.adapter.seedState?.(ctx.env)
        return { key: `${ctx.env.prefix}:theme` }
      },
      async act(actUi, state) {
        trace.push('act')
        expect('adapter' in actUi).toBe(false)
        expect('seedState' in actUi).toBe(false)
        expect('cleanupState' in actUi).toBe(false)
        expect('restartApp' in actUi).toBe(false)
        expect('readBackendState' in actUi).toBe(false)
        expect('env' in actUi).toBe(false)
        // Simulate app persisting through UI action
        db.set(state.key, 'dark')
      },
      async assertLive(ctx, state) {
        trace.push('assertLive')
        expect(Object.keys(ctx).sort()).toEqual(['readBackendState', 'ui'])
        expect('seedState' in ctx).toBe(false)
        expect('cleanupState' in ctx).toBe(false)
        expect('restartApp' in ctx).toBe(false)
        expect(await ctx.readBackendState<string>(state.key)).toBe('dark')
      },
      persistenceCheck: {
        mode: 'restart-carrier',
        async assertAfterRecovery(ctx, state) {
          trace.push('assertAfterRecovery')
          expect(Object.keys(ctx).sort()).toEqual(['readBackendState', 'ui'])
          expect(await ctx.readBackendState<string>(state.key)).toBe('dark')
        },
      },
      async negativeOrRecovery() {
        trace.push('negativeOrRecovery')
      },
      async cleanup(ctx) {
        trace.push('cleanup')
        await ctx.adapter.cleanupState?.(ctx.env)
      },
    })

    const res = await runJourney(journey, { ui, config, role: 'admin' })
    expect(res.passed).toBe(true)
    expect(trace).toEqual([
      'auth:admin',
      'setup',
      'seed',
      'act',
      'assertLive',
      'restartApp',
      'waitForReady',
      'assertAfterRecovery',
      'negativeOrRecovery',
      'cleanup',
      'cleanupState',
    ])
  })

  it('catches persistenceCheck failure with structured FAILED PHASE + waitForTimeout warning and still runs cleanup', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atk-journey-fail-'))
    tempDirs.push(dir)
    const { ui } = createMockEgoSessionAndEmitter(dir)

    let cleaned = false
    let backendPersisted = false

    const config: TestKitConfig = {
      baseUrl: 'http://app.test',
      evidenceDir: dir,
      tiers: {},
      adapter: {
        async readBackendState<T>() {
          return backendPersisted as T
        },
      },
    }

    const journey = defineJourney({
      id: 'chat.persistence-bug',
      domain: 'chat',
      title: 'Detect fake UI success not saved to backend',
      tier: 'both',
      async setup() {
        backendPersisted = true
      },
      async act() {
        // UI looked ok, backend dropped state on reload
        backendPersisted = false
      },
      async assertLive() {
        // Live UI only checked optimistic UI state
      },
      persistenceCheck: {
        mode: 'reload',
        async assertAfterRecovery(ctx) {
          const saved = await ctx.readBackendState<boolean>('message')
          if (!saved) throw new Error('Message missing from backend after reload')
        },
      },
      async cleanup() {
        cleaned = true
      },
    })

    let caught: unknown
    try {
      await runJourney(journey, { ui, config })
    } catch (err) {
      caught = err
    }

    expect(cleaned).toBe(true)
    expect(caught).toBeInstanceOf(JourneyExecutionError)
    const execErr = caught as JourneyExecutionError
    expect(execErr.phase).toBe('persistenceCheck')
    expect(execErr.message).toContain('FAILED PHASE: persistenceCheck')
    expect(execErr.message).toContain('DIAGNOSTICS: [chat.persistence-bug] Message missing from backend after reload')
    expect(execErr.message).toContain('ARTIFACTS: screenshot:')
    expect(execErr.message).toContain('NEXT HINT:')
    expect(execErr.message).toContain('waitForTimeout')
  })

  it('fails on runtime pageerror/console.error/5xx and always runs cleanup', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atk-journey-runtime-'))
    tempDirs.push(dir)
    const { ui, emit } = createMockEgoSessionAndEmitter(dir)
    let cleaned = false

    const config: TestKitConfig = {
      baseUrl: 'http://app.test',
      evidenceDir: dir,
      tiers: {},
      adapter: {
        async readBackendState<T>() { return true as T },
      },
    }

    const journey = defineJourney({
      id: 'runtime.errors',
      domain: 'core',
      title: 'Fails on runtime 5xx and pageerror',
      tier: 'both',
      async setup() {},
      async act() {
        emit('pageerror', new Error('ReferenceError: boom'))
        emit('response', { status: () => 500, url: () => 'http://app.test/api/fail', request: () => ({ method: () => 'GET' }) })
      },
      async assertLive() {},
      persistenceCheck: {
        mode: 'reload',
        async assertAfterRecovery() {},
      },
      async cleanup() {
        cleaned = true
      },
    })

    let caught: unknown
    try {
      await runJourney(journey, { ui, config })
    } catch (err) {
      caught = err
    }

    expect(cleaned).toBe(true)
    expect(caught).toBeInstanceOf(JourneyExecutionError)
    const execErr = caught as JourneyExecutionError
    expect(execErr.phase).toBe('assertLive')
    expect(execErr.runtimeErrors).toHaveLength(2)
    expect(execErr.message).toContain('[pageerror] ReferenceError: boom')
    expect(execErr.message).toContain('[http-5xx] HTTP 500 GET http://app.test/api/fail')
  })

  it('awaits flushRuntimeErrors before draining so CDP-buffered errors surface at the phase boundary', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atk-journey-flush-'))
    tempDirs.push(dir)
    const staged: RuntimeErrorEvent[] = []
    const egoPage: EgoPageLike = {
      url: () => 'http://app.test/',
      goto: async () => {},
      reload: async () => {},
      evaluate: async () => undefined as never,
      screenshot: async (opts) => {
        if (opts?.path) writeFileSync(opts.path, 'png')
      },
    }
    const ui = createEgoSession(egoPage, {
      baseUrl: 'http://app.test',
      evidenceDir: dir,
      runtimeErrorSource: {
        drainRuntimeErrors: () => staged.splice(0, staged.length),
        flush: async () => {
          // The pump publishes buffered CDP errors only when flushed.
          staged.push({ source: 'pageerror', message: 'buffered exception', timestamp: '2026-01-01T00:00:00Z' })
        },
      },
    })

    const config: TestKitConfig = {
      baseUrl: 'http://app.test',
      evidenceDir: dir,
      tiers: {},
      adapter: { async readBackendState<T>() { return true as T } },
    }
    const journey = defineJourney({
      id: 'runtime.flush',
      domain: 'core',
      title: 'Flush before drain',
      tier: 'ci-ego',
      mutatesState: false,
      nonMutationReason: 'Read-only flush-hook verification journey',
      async setup() {},
      async act() {},
      async assertLive() {},
      async cleanup() {},
    })

    await expect(runJourney(journey, { ui, config })).rejects.toThrowError(/buffered exception/)
  })

  it('enforces the single ego carrier at setup phase for non-ego sessions', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atk-journey-ego-'))
    tempDirs.push(dir)
    const { ui: egoUi } = createMockEgoSessionAndEmitter(dir)

    const config: TestKitConfig = {
      baseUrl: 'http://app.test',
      evidenceDir: dir,
      enforceCarrier: 'ego',
      disablePlaywright: true,
      tiers: {},
      adapter: {
        async readBackendState<T>() { return true as T },
      },
    }

    let setupRan = false
    let cleanupRan = false

    const egoJourney = defineJourney({
      id: 'ego.valid',
      domain: 'core',
      title: 'Valid ego journey',
      tier: 'ci-ego',
      mutatesState: false,
      nonMutationReason: 'Read-only smoke verifying ego carrier execution',
      async setup() { setupRan = true },
      async act() {},
      async assertLive() {},
      async cleanup() { cleanupRan = true },
    })

    const res = await runJourney(egoJourney, { ui: egoUi, config })
    expect(res.passed).toBe(true)
    expect(setupRan).toBe(true)
    expect(cleanupRan).toBe(true)

    // A non-ego session (hostile or legacy driver) fails on phase 'setup' before any lifecycle runs.
    setupRan = false
    cleanupRan = false
    const nonEgoUi = { ...egoUi, carrier: 'playwright' } as unknown as UiFlowSession
    let carrierErr: unknown
    try {
      await runJourney(egoJourney, { ui: nonEgoUi, config })
    } catch (err) {
      carrierErr = err
    }
    expect(carrierErr).toBeInstanceOf(JourneyExecutionError)
    const carrierExecErr = carrierErr as JourneyExecutionError
    expect(carrierExecErr.phase).toBe('setup')
    expect(carrierExecErr.diagnostics).toContain('ego-lite')
    expect(setupRan).toBe(false)
    expect(cleanupRan).toBe(false)
  })
})