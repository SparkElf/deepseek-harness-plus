import { mkdtempSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createEgoSession } from '../core/carrier-session.ts'
import type { EgoPageLike, RuntimeErrorEvent, UiLocatorLike } from '../core/types.ts'

class MockEventEmitter {
  private readonly handlers = new Map<string, Array<(...args: unknown[]) => void>>()

  on(event: string, listener: (...args: never[]) => void): void {
    const list = this.handlers.get(event) ?? []
    list.push(listener as (...args: unknown[]) => void)
    this.handlers.set(event, list)
  }

  emit(event: string, payload: unknown): void {
    for (const handler of this.handlers.get(event) ?? []) {
      handler(payload)
    }
  }
}

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeStubLocator(selector: string, calls: string[]): UiLocatorLike {
  return {
    async click() { calls.push(`click:${selector}`) },
    async fill(value: string) { calls.push(`fill:${selector}=${value}`) },
    async press(key: string) { calls.push(`press:${selector}:${key}`) },
    async waitFor() { calls.push(`waitFor:${selector}`) },
    async isVisible() { return true },
    async textContent() { return 'ok' },
    async innerText() { return 'ok' },
    async count() { return 1 },
    first() { return makeStubLocator(`${selector}>>first`, calls) },
    nth(idx: number) { return makeStubLocator(`${selector}>>nth(${String(idx)})`, calls) },
    locator(child: string) { return makeStubLocator(`${selector} ${child}`, calls) },
  }
}

describe('carrier-session (ego-only)', () => {
  it('wraps an ego page with loc=css translation, CDP viewport fallback, and native error draining', async () => {
    const calls: string[] = []
    const dir = mkdtempSync(join(tmpdir(), 'atk-ego-'))
    tempDirs.push(dir)

    const egoPage: EgoPageLike = {
      goto: async (url) => { calls.push(`goto:${url}`) },
      cdp: async (method, params) => { calls.push(`cdp:${method}:${JSON.stringify(params)}`) },
      click: async (sel) => { calls.push(`egoClick:${sel}`) },
      fill: async (sel, val) => { calls.push(`egoFill:${sel}=${val}`) },
      waitForSelector: async (sel) => { calls.push(`egoWait:${sel}`) },
      waitForTimeout: async () => {},
      evaluate: async (_fn, arg) => {
        calls.push(`egoEval:${JSON.stringify(arg ?? null)}`)
        return 'http://ego.local/current' as never
      },
      snapshot: async (opts) => `SNAP(${opts?.scope ?? 'default'})`,
      screenshot: async (opts) => {
        if (opts?.path) writeFileSync(opts.path, 'ego-png')
      },
      drainRuntimeErrors: () => [
        { source: 'http-5xx', status: 503, method: 'GET', url: 'http://ego.local/ok-503', message: '503', timestamp: '2026-01-01T00:00:00Z' },
        { source: 'console.error', message: 'Ego runtime error', timestamp: '2026-01-01T00:00:00Z' },
      ],
    }

    const session = createEgoSession(egoPage, {
      baseUrl: 'http://ego.local',
      evidenceDir: dir,
      allowed5xxPatterns: ['ok-503'],
    })

    expect(session.carrier).toBe('ego')
    expect(session.egoPage).toBe(egoPage)
    expect(await session.url()).toBe('http://ego.local/current')

    await session.byTestId('chat-input').fill('hi')
    await session.byTestId('send-btn').click()
    await session.setViewportSize({ width: 390, height: 844 })
    expect(await session.snapshotText({ fullPage: true })).toBe('SNAP(full_page)')

    expect(calls).toContain('egoFill:loc=css:[data-testid="chat-input"]=hi')
    expect(calls).toContain('egoClick:loc=css:[data-testid="send-btn"]')
    expect(calls.some((c) => c.startsWith('cdp:Emulation.setDeviceMetricsOverride:'))).toBe(true)

    const errors = session.drainRuntimeErrors()
    expect(errors).toHaveLength(1)
    expect(errors[0]?.message).toBe('Ego runtime error')
  })

  it('captures emitter-style runtime errors with 5xx allowlisting and drains them once', async () => {
    const emitter = new MockEventEmitter()
    const dir = mkdtempSync(join(tmpdir(), 'atk-ego-emitter-'))
    tempDirs.push(dir)

    const egoPage: EgoPageLike = {
      goto: async () => {},
      evaluate: async () => 'http://app.local/home' as never,
      screenshot: async (opts) => {
        if (opts?.path) writeFileSync(opts.path, 'png-bytes')
      },
      on: (event, listener) => emitter.on(event, listener),
    }

    const session = createEgoSession(egoPage, {
      baseUrl: 'http://app.local',
      evidenceDir: dir,
      allowed5xxPatterns: [/\/api\/allowed-500/g],
    })

    await session.goto('/settings')
    const shot = await session.captureScreenshot('settings page!')
    expect(existsSync(shot.path)).toBe(true)
    expect(shot.kind).toBe('screenshot')

    emitter.emit('pageerror', new Error('Uncaught boom'))
    emitter.emit('console', { type: () => 'log', text: () => 'ignored info' })
    emitter.emit('console', { type: () => 'error', text: () => 'Console failed' })
    emitter.emit('response', { status: () => 404, url: () => 'http://app.local/missing', request: () => ({ method: () => 'GET' }) })
    emitter.emit('response', { status: () => 502, url: () => 'http://app.local/api/allowed-500', request: () => ({ method: () => 'GET' }) })
    emitter.emit('response', { status: () => 500, url: () => 'http://app.local/api/crash', request: () => ({ method: () => 'POST' }) })
    emitter.emit('requestfailed', { url: () => 'http://app.local/api/timeout', method: () => 'GET', failure: () => ({ errorText: 'net::ERR_TIMED_OUT' }) })

    const errors = session.drainRuntimeErrors()
    expect(errors).toHaveLength(4)
    expect(errors.map((e) => e.source)).toEqual(['pageerror', 'console.error', 'http-5xx', 'requestfailed'])
    expect(session.drainRuntimeErrors()).toEqual([])
  })

  it('merges an armed runtimeErrorSource, filters its 5xx events, and delegates flushRuntimeErrors', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atk-ego-source-'))
    tempDirs.push(dir)
    const staged: RuntimeErrorEvent[] = [
      { source: 'http-5xx', status: 503, method: 'GET', url: 'http://ego.local/ok-503', message: '503 allowed', timestamp: '2026-01-01T00:00:00Z' },
    ]
    const drained: RuntimeErrorEvent[] = []
    let flushCalls = 0

    const egoPage: EgoPageLike = {
      goto: async () => {},
      evaluate: async () => 'http://ego.local/' as never,
    }
    const session = createEgoSession(egoPage, {
      baseUrl: 'http://ego.local',
      evidenceDir: dir,
      allowed5xxPatterns: ['ok-503'],
      runtimeErrorSource: {
        drainRuntimeErrors: () => staged.splice(0, staged.length),
        flush: async () => {
          flushCalls += 1
          staged.push({ source: 'pageerror', message: 'flushed exception', timestamp: '2026-01-01T00:00:00Z' })
        },
      },
    })

    expect(typeof session.flushRuntimeErrors).toBe('function')
    await session.flushRuntimeErrors!()
    expect(flushCalls).toBe(1)

    drained.push(...session.drainRuntimeErrors())
    expect(drained).toHaveLength(1)
    expect(drained[0]?.source).toBe('pageerror')
    expect(drained[0]?.message).toBe('flushed exception')
    expect(session.drainRuntimeErrors()).toEqual([])
  })

  it('resolves relative goto against baseUrl and keeps locator chaining on the ego selector surface', async () => {
    const calls: string[] = []
    const dir = mkdtempSync(join(tmpdir(), 'atk-ego-chain-'))
    tempDirs.push(dir)
    const egoPage: EgoPageLike = {
      goto: async (url) => { calls.push(`goto:${url}`) },
      evaluate: async () => undefined as never,
      locator: (sel) => makeStubLocator(sel, calls),
    }
    const session = createEgoSession(egoPage, { baseUrl: 'http://ego.local', evidenceDir: dir })
    await session.goto('/deep/link')
    expect(calls).toContain('goto:http://ego.local/deep/link')
    const row = session.locator('loc=css:.row').nth(2)
    await row.click()
    expect(calls.some((c) => c.includes('nth(2)'))).toBe(true)
  })

  it('never passes an explicit undefined argument to ego evaluate (ego rejects it)', async () => {
    const evaluateArities: number[] = []
    const dir = mkdtempSync(join(tmpdir(), 'atk-ego-eval-'))
    tempDirs.push(dir)
    const egoPage: EgoPageLike = {
      goto: async () => {},
      evaluate: async (...args: unknown[]) => {
        evaluateArities.push(args.length)
        return undefined as never
      },
    }
    const session = createEgoSession(egoPage, { baseUrl: 'http://ego.local', evidenceDir: dir })
    await session.clearOriginStorage()
    await session.evaluate(() => 1)
    await session.evaluate((v: number) => v, 2)
    expect(evaluateArities).toEqual([1, 1, 2])
  })

  it('filters attributed third-party runtime noise via allowedRuntimeErrorPatterns while keeping app errors', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atk-ego-noise-'))
    tempDirs.push(dir)
    const staged: RuntimeErrorEvent[] = [
      { source: 'pageerror', message: 'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received', timestamp: '2026-01-01T00:00:00Z' },
      { source: 'pageerror', message: 'ReferenceError: appBug is not defined', timestamp: '2026-01-01T00:00:00Z' },
      { source: 'console.error', message: 'extension noise', url: 'chrome-extension://abc/content.js', timestamp: '2026-01-01T00:00:00Z' },
    ]
    const egoPage: EgoPageLike = {
      goto: async () => {},
      evaluate: async () => 'http://ego.local/' as never,
    }
    const session = createEgoSession(egoPage, {
      baseUrl: 'http://ego.local',
      evidenceDir: dir,
      allowedRuntimeErrorPatterns: [/message channel closed before a response was received/u, /chrome-extension:\/\//u],
      runtimeErrorSource: { drainRuntimeErrors: () => staged.splice(0, staged.length) },
    })
    const errors = session.drainRuntimeErrors()
    expect(errors).toHaveLength(1)
    expect(errors[0]?.message).toBe('ReferenceError: appBug is not defined')
  })
})
