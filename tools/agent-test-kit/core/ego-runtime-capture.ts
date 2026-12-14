import type { EgoPageLike, RuntimeErrorEvent } from './types.ts'

/** Options for arming CDP runtime-error capture on an ego Page. */
export interface EgoRuntimeCaptureOptions {
  /** Event-buffer poll interval in milliseconds; defaults to 200. */
  readonly pollMs?: number | undefined
}

/** Armed capture handle: drain mapped runtime errors, flush the buffer, and dispose the pump. */
export interface EgoRuntimeCapture {
  /** True when the page exposed `cdp` + `events` and the CDP domains were enabled. */
  readonly armed: boolean
  /** Read and clear the runtime errors mapped since the last drain. */
  drainRuntimeErrors(): RuntimeErrorEvent[]
  /** Await one immediate event-buffer drain so phase-boundary assertions see fresh errors. */
  flush(): Promise<void>
  /** Stop the poll pump and drain once more; idempotent. */
  dispose(): Promise<void>
}

interface CdpEventRecord {
  readonly method?: string | undefined
  readonly params?: Record<string, unknown> | undefined
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined
}

function consoleArgText(arg: unknown): string {
  const record = asRecord(arg)
  if (!record) return String(arg)
  return asString(record.value) ?? asString(record.description) ?? asString(record.unserializableValue) ?? ''
}

/**
 * Arm CDP runtime-error capture on an ego Page.
 *
 * ego Pages expose no Playwright-style event emitter; they buffer CDP events that
 * `page.events()` reads and clears. This arms `Runtime`, `Log`, and `Network` domains
 * (after `egoAutomated.disable`, which unhides console events per the ego guide),
 * polls the buffer, and maps `Runtime.exceptionThrown` to `pageerror`,
 * `Runtime.consoleAPICalled(error)` and non-network `Log.entryAdded(error)` to
 * `console.error`, `Network.responseReceived` >= 500 to `http-5xx`, and
 * non-canceled `Network.loadingFailed` to `requestfailed`. Network-source Log
 * entries are skipped because the Network domain already owns request failures.
 * Pages without `cdp`/`events` yield a passive capture (`armed: false`).
 * @param page - ego Page handle (structural `EgoPageLike`).
 * @param options - `{pollMs?}` poll interval.
 * @returns capture handle to pass as `createEgoSession` `runtimeErrorSource`.
 */
export async function armEgoRuntimeCapture(
  page: EgoPageLike,
  options: EgoRuntimeCaptureOptions = {},
): Promise<EgoRuntimeCapture> {
  if (typeof page.cdp !== 'function' || typeof page.events !== 'function') {
    return {
      armed: false,
      drainRuntimeErrors: () => [],
      flush: async () => undefined,
      dispose: async () => undefined,
    }
  }
  const cdp = page.cdp.bind(page)
  const readEvents = page.events.bind(page)

  const queue: RuntimeErrorEvent[] = []
  const requestMethods = new Map<string, { method: string; url: string }>()
  let polling = false
  let disposed = false

  const push = (event: RuntimeErrorEvent): void => {
    queue.push(event)
  }
  const now = (): string => new Date().toISOString()

  const mapEvent = (raw: unknown): void => {
    const event = asRecord(raw) as CdpEventRecord | undefined
    const method = event?.method
    const params = event?.params ?? {}
    if (method === 'Runtime.exceptionThrown') {
      const details = asRecord(params.exceptionDetails)
      const exception = asRecord(details?.exception)
      const description = asString(exception?.description)
      const message = description ?? asString(details?.text) ?? 'Uncaught exception'
      const url = asString(details?.url)
      push({
        source: 'pageerror',
        message,
        timestamp: now(),
        ...(url !== undefined ? { url } : {}),
        ...(description !== undefined ? { stack: description } : {}),
      })
      return
    }
    if (method === 'Runtime.consoleAPICalled') {
      if (params.type !== 'error') return
      const args = Array.isArray(params.args) ? params.args : []
      push({
        source: 'console.error',
        message: args.map(consoleArgText).join(' ') || 'console.error',
        timestamp: now(),
      })
      return
    }
    if (method === 'Log.entryAdded') {
      const entry = asRecord(params.entry)
      if (asString(entry?.level) !== 'error') return
      const source = asString(entry?.source) ?? 'log'
      if (source === 'network') return
      const url = asString(entry?.url)
      push({
        source: 'console.error',
        message: `[${source}] ${asString(entry?.text) ?? 'log error'}`,
        timestamp: now(),
        ...(url !== undefined ? { url } : {}),
      })
      return
    }
    if (method === 'Network.requestWillBeSent') {
      const requestId = asString(params.requestId)
      const request = asRecord(params.request)
      if (requestId !== undefined && request) {
        if (requestMethods.size >= 512) {
          const oldest = requestMethods.keys().next().value
          if (oldest !== undefined) requestMethods.delete(oldest)
        }
        requestMethods.set(requestId, {
          method: asString(request.method) ?? 'GET',
          url: asString(request.url) ?? '',
        })
      }
      return
    }
    if (method === 'Network.responseReceived') {
      const response = asRecord(params.response)
      const status = asNumber(response?.status)
      if (status === undefined || status < 500) return
      const requestId = asString(params.requestId)
      const tracked = requestId !== undefined ? requestMethods.get(requestId) : undefined
      const url = asString(response?.url) ?? tracked?.url ?? ''
      const httpMethod = tracked?.method ?? 'GET'
      push({
        source: 'http-5xx',
        status,
        method: httpMethod,
        url,
        message: `HTTP ${String(status)} ${httpMethod} ${url}`.trim(),
        timestamp: now(),
      })
      return
    }
    if (method === 'Network.loadingFailed') {
      const requestId = asString(params.requestId)
      const tracked = requestId !== undefined ? requestMethods.get(requestId) : undefined
      if (requestId !== undefined) requestMethods.delete(requestId)
      if (params.canceled === true) return
      const errorText = asString(params.errorText) ?? 'requestfailed'
      const blockedReason = asString(params.blockedReason)
      const httpMethod = tracked?.method ?? 'GET'
      const url = tracked?.url ?? ''
      push({
        source: 'requestfailed',
        method: httpMethod,
        url,
        message: `${httpMethod} ${url} :: ${errorText}${blockedReason !== undefined ? ` (${blockedReason})` : ''}`.trim(),
        timestamp: now(),
      })
      return
    }
    if (method === 'Network.loadingFinished') {
      const requestId = asString(params.requestId)
      if (requestId !== undefined) requestMethods.delete(requestId)
    }
  }

  const poll = async (): Promise<void> => {
    if (polling || disposed) return
    polling = true
    try {
      const events = await readEvents()
      if (Array.isArray(events)) {
        for (const event of events) mapEvent(event)
      }
    } catch {
      // The page may be navigating or closed; keep the queue and retry on the next poll.
    } finally {
      polling = false
    }
  }

  // Console events are hidden from CDP by the ego page session until automation hiding is disabled.
  try {
    await cdp('egoAutomated.disable')
  } catch {
    // Older ego builds may not expose the command; Runtime/Log/Network still arm below.
  }
  await cdp('Runtime.enable')
  await cdp('Log.enable')
  await cdp('Network.enable')

  const timer = setInterval(() => {
    void poll()
  }, options.pollMs ?? 200)
  if (typeof timer.unref === 'function') timer.unref()

  return {
    armed: true,
    drainRuntimeErrors(): RuntimeErrorEvent[] {
      return queue.splice(0, queue.length)
    },
    async flush(): Promise<void> {
      await poll()
    },
    async dispose(): Promise<void> {
      if (disposed) return
      clearInterval(timer)
      await poll()
      disposed = true
    },
  }
}