import { describe, expect, it } from 'vitest'
import { armEgoRuntimeCapture } from '../core/ego-runtime-capture.ts'
import type { EgoPageLike } from '../core/types.ts'

interface MockCdpPage {
  readonly page: EgoPageLike
  readonly cdpCalls: string[]
  readonly buffer: unknown[]
}

function makeMockCdpPage(): MockCdpPage {
  const cdpCalls: string[] = []
  const buffer: unknown[] = []
  const page: EgoPageLike = {
    goto: async () => {},
    evaluate: async () => undefined as never,
    cdp: async (method, params) => {
      cdpCalls.push(`${method}:${JSON.stringify(params ?? {})}`)
      return {}
    },
    events: async () => buffer.splice(0, buffer.length),
  }
  return { page, cdpCalls, buffer }
}

async function waitForDrain(
  capture: { drainRuntimeErrors(): unknown[] },
  count: number,
  timeoutMs = 2000,
): Promise<unknown[]> {
  const deadline = Date.now() + timeoutMs
  const collected: unknown[] = []
  while (Date.now() < deadline) {
    collected.push(...capture.drainRuntimeErrors())
    if (collected.length >= count) return collected
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return collected
}

describe('ego-runtime-capture', () => {
  it('arms egoAutomated.disable + Runtime/Log/Network domains and maps buffered CDP events', async () => {
    const { page, cdpCalls, buffer } = makeMockCdpPage()
    const capture = await armEgoRuntimeCapture(page, { pollMs: 5 })
    try {
      expect(capture.armed).toBe(true)
      expect(cdpCalls.some((c) => c.startsWith('egoAutomated.disable'))).toBe(true)
      expect(cdpCalls.some((c) => c.startsWith('Runtime.enable'))).toBe(true)
      expect(cdpCalls.some((c) => c.startsWith('Log.enable'))).toBe(true)
      expect(cdpCalls.some((c) => c.startsWith('Network.enable'))).toBe(true)

      buffer.push(
        {
          method: 'Runtime.exceptionThrown',
          params: {
            exceptionDetails: {
              text: 'Uncaught ReferenceError',
              url: 'http://app.test/main.js',
              exception: { description: 'ReferenceError: boom\n    at main.js:1' },
            },
          },
        },
        { method: 'Runtime.consoleAPICalled', params: { type: 'log', args: [{ value: 'ignored info' }] } },
        { method: 'Runtime.consoleAPICalled', params: { type: 'error', args: [{ value: 'Console' }, { value: 'failed' }] } },
        { method: 'Log.entryAdded', params: { entry: { level: 'error', source: 'javascript', text: 'js log error', url: 'http://app.test/' } } },
        { method: 'Log.entryAdded', params: { entry: { level: 'error', source: 'network', text: 'Failed to load resource' } } },
        { method: 'Network.requestWillBeSent', params: { requestId: 'r1', request: { method: 'POST', url: 'http://app.test/api/save' } } },
        { method: 'Network.responseReceived', params: { requestId: 'r1', response: { status: 503, url: 'http://app.test/api/save' } } },
        { method: 'Network.responseReceived', params: { requestId: 'r2', response: { status: 404, url: 'http://app.test/missing' } } },
        { method: 'Network.loadingFailed', params: { requestId: 'r3', errorText: 'net::ERR_TIMED_OUT' } },
        { method: 'Network.loadingFailed', params: { requestId: 'r4', errorText: 'net::ERR_ABORTED', canceled: true } },
      )

      await capture.flush()
      const errors = capture.drainRuntimeErrors()
      expect(errors.map((e) => e.source)).toEqual(['pageerror', 'console.error', 'console.error', 'http-5xx', 'requestfailed'])
      expect(errors[0]?.message).toContain('ReferenceError: boom')
      expect(errors[0]?.url).toBe('http://app.test/main.js')
      expect(errors[1]?.message).toBe('Console failed')
      expect(errors[2]?.message).toBe('[javascript] js log error')
      expect(errors[3]?.status).toBe(503)
      expect(errors[3]?.method).toBe('POST')
      expect(errors[3]?.url).toBe('http://app.test/api/save')
      expect(errors[4]?.message).toContain('net::ERR_TIMED_OUT')
      expect(capture.drainRuntimeErrors()).toEqual([])
    } finally {
      await capture.dispose()
    }
  })

  it('polls the buffer on the interval without an explicit flush', async () => {
    const { page, buffer } = makeMockCdpPage()
    const capture = await armEgoRuntimeCapture(page, { pollMs: 5 })
    try {
      buffer.push({
        method: 'Runtime.consoleAPICalled',
        params: { type: 'error', args: [{ value: 'polled error' }] },
      })
      const errors = await waitForDrain(capture, 1)
      expect(errors).toHaveLength(1)
      expect((errors[0] as { message: string }).message).toBe('polled error')
    } finally {
      await capture.dispose()
    }
  })

  it('returns a passive capture for pages without cdp/events', async () => {
    const capture = await armEgoRuntimeCapture({
      goto: async () => {},
      evaluate: async () => undefined as never,
    })
    expect(capture.armed).toBe(false)
    await capture.flush()
    expect(capture.drainRuntimeErrors()).toEqual([])
    await capture.dispose()
  })

  it('dispose stops the pump and is idempotent', async () => {
    const { page, buffer } = makeMockCdpPage()
    const capture = await armEgoRuntimeCapture(page, { pollMs: 5 })
    await capture.dispose()
    await capture.dispose()
    buffer.push({
      method: 'Runtime.consoleAPICalled',
      params: { type: 'error', args: [{ value: 'after dispose' }] },
    })
    await capture.flush()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(capture.drainRuntimeErrors()).toEqual([])
  })

  it('defaults method to GET when responseReceived has no tracked request and skips finished requests', async () => {
    const { page, buffer } = makeMockCdpPage()
    const capture = await armEgoRuntimeCapture(page, { pollMs: 5 })
    try {
      buffer.push(
        { method: 'Network.requestWillBeSent', params: { requestId: 'done', request: { method: 'GET', url: 'http://app.test/ok' } } },
        { method: 'Network.loadingFinished', params: { requestId: 'done' } },
        { method: 'Network.responseReceived', params: { requestId: 'untracked', response: { status: 500, url: 'http://app.test/api/crash' } } },
      )
      await capture.flush()
      const errors = capture.drainRuntimeErrors()
      expect(errors).toHaveLength(1)
      expect(errors[0]?.source).toBe('http-5xx')
      expect(errors[0]?.method).toBe('GET')
      expect(errors[0]?.message).toBe('HTTP 500 GET http://app.test/api/crash')
    } finally {
      await capture.dispose()
    }
  })
})