import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type {
  DiagnosticArtifact,
  EgoPageLike,
  JourneyPhase,
  RuntimeErrorEvent,
  UiFlowSession,
  UiLocatorLike,
} from './types.ts'

/** An armed runtime-error source (see ego-runtime-capture.ts) merged into session drains. */
export interface EgoRuntimeErrorSource {
  drainRuntimeErrors(): readonly RuntimeErrorEvent[]
  flush?(): Promise<void>
}

export interface CreateCarrierSessionOptions {
  readonly baseUrl?: string | undefined
  readonly evidenceDir?: string | undefined
  readonly allowed5xxPatterns?: readonly (RegExp | string)[] | undefined
  /** Project-owned exemption for attributed third-party runtime noise (matched against message or url). */
  readonly allowedRuntimeErrorPatterns?: readonly (RegExp | string)[] | undefined
  /** Armed CDP runtime-error capture whose events merge into drainRuntimeErrors(). */
  readonly runtimeErrorSource?: EgoRuntimeErrorSource | undefined
}

const HAS_URL_SCHEME = /^[a-zA-Z][a-zA-Z\d+\-.]*:/

function resolveTargetUrl(url: string, baseUrl: string | undefined): string {
  if (HAS_URL_SCHEME.test(url) || !baseUrl) {
    return url
  }
  return new URL(url, baseUrl).toString()
}

function escapeCssAttribute(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
}

function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  return cleaned.length > 0 ? cleaned : 'screenshot'
}

function compilePatterns(patterns: readonly (RegExp | string)[] | undefined): readonly RegExp[] {
  if (!patterns || patterns.length === 0) return []
  return patterns.map((pattern) => {
    if (pattern instanceof RegExp) {
      return new RegExp(pattern.source, pattern.flags.replace('g', ''))
    }
    return new RegExp(pattern)
  })
}

function isAllowed5xx(
  status: number,
  method: string,
  url: string,
  allowedPatterns: readonly RegExp[],
): boolean {
  if (allowedPatterns.length === 0) return false
  const candidates = [url, `${String(status)} ${url}`, `${String(status)} ${method} ${url}`]
  return allowedPatterns.some((regex) => candidates.some((candidate) => regex.test(candidate)))
}

interface PageEventPayload {
  type?(): string
  text?(): string
  status?(): number
  url?(): string
  method?(): string
  request?(): { method?(): string; url?(): string }
  failure?(): { errorText?: string } | null
  message?: string
  stack?: string
}

function attachRuntimeListeners(
  page: { on?(event: string, listener: (...args: never[]) => void): unknown },
  events: RuntimeErrorEvent[],
  allowed5xx: readonly RegExp[],
): void {
  if (typeof page.on !== 'function') return

  const onPageError = (error: unknown): void => {
    const err = error as PageEventPayload | undefined
    const message =
      error instanceof Error
        ? error.message
        : typeof err?.message === 'string'
          ? err.message
          : String(error)
    const stack = error instanceof Error ? error.stack : typeof err?.stack === 'string' ? err.stack : undefined
    events.push({
      source: 'pageerror',
      message,
      timestamp: new Date().toISOString(),
      ...(stack !== undefined ? { stack } : {}),
    })
  }

  const onConsole = (messageObj: unknown): void => {
    const msg = messageObj as PageEventPayload | undefined
    const kind = typeof msg?.type === 'function' ? msg.type() : ''
    if (kind !== 'error') return
    const text = typeof msg?.text === 'function' ? msg.text() : String(messageObj)
    events.push({
      source: 'console.error',
      message: text,
      timestamp: new Date().toISOString(),
    })
  }

  const onResponse = (responseObj: unknown): void => {
    const res = responseObj as PageEventPayload | undefined
    const status = typeof res?.status === 'function' ? res.status() : 0
    if (status < 500) return
    const req = typeof res?.request === 'function' ? res.request() : undefined
    const method = typeof req?.method === 'function' ? req.method() : 'GET'
    const url =
      typeof res?.url === 'function'
        ? res.url()
        : typeof req?.url === 'function'
          ? req.url()
          : ''
    if (isAllowed5xx(status, method, url, allowed5xx)) return
    events.push({
      source: 'http-5xx',
      status,
      method,
      url,
      message: `HTTP ${String(status)} ${method} ${url}`.trim(),
      timestamp: new Date().toISOString(),
    })
  }

  const onRequestFailed = (requestObj: unknown): void => {
    const req = requestObj as PageEventPayload | undefined
    const method = typeof req?.method === 'function' ? req.method() : 'GET'
    const url = typeof req?.url === 'function' ? req.url() : ''
    const failureText = typeof req?.failure === 'function' ? (req.failure()?.errorText ?? 'requestfailed') : 'requestfailed'
    events.push({
      source: 'requestfailed',
      method,
      url,
      message: `${method} ${url} :: ${failureText}`.trim(),
      timestamp: new Date().toISOString(),
    })
  }

  page.on('pageerror', onPageError as (...args: never[]) => void)
  page.on('console', onConsole as (...args: never[]) => void)
  page.on('response', onResponse as (...args: never[]) => void)
  page.on('requestfailed', onRequestFailed as (...args: never[]) => void)
}

function stripEgoPrefix(selector: string): string {
  return selector.startsWith('loc=css:') ? selector.slice('loc=css:'.length) : selector
}

function createEgoLocator(
  egoPage: EgoPageLike,
  rawSelector: string,
  nthIndex?: number,
): UiLocatorLike {
  const cssSelector = stripEgoPrefix(rawSelector)

  const resolveIndexedCss = (): { selector: string; index: number | undefined } => ({
    selector: cssSelector,
    index: nthIndex,
  })

  const runDomAction = async <R>(
    action: 'textContent' | 'innerText' | 'count' | 'isVisible' | 'click' | 'fill',
    value?: string,
  ): Promise<R> => {
    const spec = resolveIndexedCss()
    return egoPage.evaluate(
      (payload: { selector: string; index: number | undefined; action: string; value: string | undefined }) => {
        const matches = Array.from(document.querySelectorAll(payload.selector))
        if (payload.action === 'count') {
          return matches.length
        }
        const target = payload.index !== undefined ? matches[payload.index] : matches[0]
        if (!target) {
          if (payload.action === 'isVisible') return false
          if (payload.action === 'textContent') return null
          if (payload.action === 'innerText') return ''
          throw new Error(`Element not found for selector: ${payload.selector}`)
        }
        if (payload.action === 'isVisible') {
          const rect = target.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0
        }
        if (payload.action === 'textContent') {
          return target.textContent
        }
        if (payload.action === 'innerText') {
          return (target as HTMLElement).innerText ?? target.textContent ?? ''
        }
        if (payload.action === 'click') {
          ;(target as HTMLElement).click()
          return undefined
        }
        if (payload.action === 'fill') {
          const input = target as HTMLInputElement | HTMLTextAreaElement
          input.focus()
          input.value = payload.value ?? ''
          input.dispatchEvent(new Event('input', { bubbles: true }))
          input.dispatchEvent(new Event('change', { bubbles: true }))
          return undefined
        }
        return undefined
      },
      { selector: spec.selector, index: spec.index, action, value },
    ) as Promise<R>
  }

  return {
    async click(options?: { timeout?: number }): Promise<void> {
      if (nthIndex === undefined && typeof egoPage.click === 'function') {
        await egoPage.click(rawSelector, options)
        return
      }
      await runDomAction<void>('click')
    },
    async fill(value: string, options?: { timeout?: number }): Promise<void> {
      if (nthIndex === undefined && typeof egoPage.fill === 'function') {
        await egoPage.fill(rawSelector, value, options)
        return
      }
      await runDomAction<void>('fill', value)
    },
    async press(key: string, options?: { timeout?: number }): Promise<void> {
      if (nthIndex === undefined && typeof egoPage.press === 'function') {
        await egoPage.press(rawSelector, key, options)
        return
      }
      await runDomAction<void>('click')
      if (egoPage.keyboard) {
        await egoPage.keyboard.press(key)
      }
    },
    async waitFor(options?: { state?: 'attached' | 'detached' | 'visible' | 'hidden'; timeout?: number }): Promise<void> {
      if (typeof egoPage.waitForSelector === 'function') {
        await egoPage.waitForSelector(rawSelector, options)
        return
      }
      const timeout = options?.timeout ?? 10000
      const deadline = Date.now() + timeout
      while (Date.now() < deadline) {
        const count = await runDomAction<number>('count')
        const wantDetached = options?.state === 'detached' || options?.state === 'hidden'
        if (wantDetached ? count === 0 : count > 0) return
        if (typeof egoPage.waitForTimeout === 'function') {
          await egoPage.waitForTimeout(50)
        } else {
          await new Promise((r) => setTimeout(r, 50))
        }
      }
      throw new Error(`Timed out waiting for selector: ${rawSelector}`)
    },
    async isVisible(): Promise<boolean> {
      return runDomAction<boolean>('isVisible')
    },
    async textContent(): Promise<string | null> {
      return runDomAction<string | null>('textContent')
    },
    async innerText(): Promise<string> {
      return runDomAction<string>('innerText')
    },
    async count(): Promise<number> {
      return runDomAction<number>('count')
    },
    first(): UiLocatorLike {
      return createEgoLocator(egoPage, rawSelector, 0)
    },
    nth(index: number): UiLocatorLike {
      return createEgoLocator(egoPage, rawSelector, index)
    },
    locator(selector: string): UiLocatorLike {
      const childCss = stripEgoPrefix(selector)
      return createEgoLocator(egoPage, `loc=css:${cssSelector} ${childCss}`)
    },
  }
}

async function clearStorageViaEvaluate(
  evaluateFn: <R, A = unknown>(pageFunction: ((arg: A) => R | Promise<R>) | string, arg?: A) => Promise<R>,
): Promise<void> {
  await evaluateFn(() => {
    try {
      window.localStorage?.clear?.()
    } catch {
      // Ignore security errors on non-origin pages.
    }
    try {
      window.sessionStorage?.clear?.()
    } catch {
      // Ignore security errors on non-origin pages.
    }
  })
}

async function captureCarrierScreenshot(
  evidenceDir: string | undefined,
  artifacts: DiagnosticArtifact[],
  screenshotFn: ((options?: { path?: string; fullPage?: boolean }) => Promise<unknown>) | undefined,
  name: string,
  options?: { fullPage?: boolean; phase?: JourneyPhase },
): Promise<DiagnosticArtifact> {
  if (typeof screenshotFn !== 'function') {
    throw new Error('ego carrier page does not support screenshot capture')
  }
  const targetDir = resolve(evidenceDir ?? join(process.cwd(), 'evidence'))
  mkdirSync(targetDir, { recursive: true })
  const filePath = join(targetDir, `${sanitizeFilename(name)}.png`)
  await screenshotFn({ path: filePath, fullPage: options?.fullPage ?? true })
  const artifact: DiagnosticArtifact = {
    kind: 'screenshot',
    name,
    path: filePath,
    contentType: 'image/png',
    ...(options?.phase !== undefined ? { phase: options.phase } : {}),
  }
  artifacts.push(artifact)
  return artifact
}

export function createEgoSession(
  egoPage: EgoPageLike,
  options: CreateCarrierSessionOptions = {},
): UiFlowSession {
  const events: RuntimeErrorEvent[] = []
  const artifacts: DiagnosticArtifact[] = []
  const allowed5xx = compilePatterns(options.allowed5xxPatterns)
  const allowedRuntimeNoise = compilePatterns(options.allowedRuntimeErrorPatterns)
  attachRuntimeListeners(egoPage, events, allowed5xx)

  return {
    carrier: 'ego',
    egoPage,
    async url(): Promise<string> {
      if (typeof egoPage.url === 'function') {
        return await egoPage.url()
      }
      return egoPage.evaluate(() => window.location.href)
    },
    async goto(url: string, gotoOpts): Promise<void> {
      await egoPage.goto(resolveTargetUrl(url, options.baseUrl), gotoOpts)
    },
    async reload(reloadOpts): Promise<void> {
      if (typeof egoPage.reload === 'function') {
        await egoPage.reload(reloadOpts)
        return
      }
      await egoPage.evaluate(() => window.location.reload())
    },
    async clearOriginStorage(): Promise<void> {
      await clearStorageViaEvaluate((fn, arg) => (arg === undefined ? egoPage.evaluate(fn) : egoPage.evaluate(fn, arg)))
    },
    async setViewportSize(size: { width: number; height: number }): Promise<void> {
      if (typeof egoPage.setViewportSize === 'function') {
        await egoPage.setViewportSize(size)
        return
      }
      if (typeof egoPage.cdp === 'function') {
        await egoPage.cdp('Emulation.setDeviceMetricsOverride', {
          width: size.width,
          height: size.height,
          deviceScaleFactor: 1,
          mobile: false,
        })
        return
      }
      throw new Error('ego carrier page supports neither setViewportSize nor cdp viewport override')
    },
    byTestId(testId: string): UiLocatorLike {
      const selector = `loc=css:[data-testid="${escapeCssAttribute(testId)}"]`
      if (typeof egoPage.locator === 'function') {
        return egoPage.locator(selector)
      }
      return createEgoLocator(egoPage, selector)
    },
    locator(selector: string): UiLocatorLike {
      if (typeof egoPage.locator === 'function') {
        return egoPage.locator(selector)
      }
      return createEgoLocator(egoPage, selector)
    },
    async waitForSelector(selector: string, waitOpts): Promise<void> {
      if (typeof egoPage.waitForSelector === 'function') {
        await egoPage.waitForSelector(selector, waitOpts)
        return
      }
      await createEgoLocator(egoPage, selector).waitFor?.(waitOpts)
    },
    async waitForTimeout(ms: number): Promise<void> {
      if (typeof egoPage.waitForTimeout === 'function') {
        await egoPage.waitForTimeout(ms)
        return
      }
      await new Promise((r) => setTimeout(r, ms))
    },
    async evaluate<R, A = unknown>(pageFunction: ((arg: A) => R | Promise<R>) | string, arg?: A): Promise<R> {
      // ego rejects an explicit undefined argument; omit it when absent.
      return arg === undefined ? egoPage.evaluate(pageFunction) : egoPage.evaluate(pageFunction, arg)
    },
    async keyboardInsertText(text: string): Promise<void> {
      if (egoPage.keyboard?.insertText) {
        await egoPage.keyboard.insertText(text)
        return
      }
      if (egoPage.keyboard?.type) {
        await egoPage.keyboard.type(text)
        return
      }
      await egoPage.evaluate((inserted: string) => {
        const active = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null
        if (!active) return
        if ('value' in active) {
          active.value += inserted
          active.dispatchEvent(new Event('input', { bubbles: true }))
        }
      }, text)
    },
    async keyboardPress(key: string): Promise<void> {
      if (egoPage.keyboard?.press) {
        await egoPage.keyboard.press(key)
        return
      }
      await egoPage.evaluate((pressedKey: string) => {
        const target = document.activeElement ?? document.body
        target?.dispatchEvent(new KeyboardEvent('keydown', { key: pressedKey, bubbles: true }))
        target?.dispatchEvent(new KeyboardEvent('keyup', { key: pressedKey, bubbles: true }))
      }, key)
    },
    async snapshotText(snapshotOpts): Promise<string> {
      if (typeof egoPage.snapshot === 'function') {
        return String(
          await egoPage.snapshot({
            scope: snapshotOpts?.fullPage === false ? 'viewport' : 'full_page',
          }),
        )
      }
      return egoPage.evaluate(() => document.body?.innerText ?? document.documentElement?.innerText ?? '')
    },
    async captureScreenshot(name: string, shotOpts): Promise<DiagnosticArtifact> {
      return captureCarrierScreenshot(
        options.evidenceDir,
        artifacts,
        egoPage.screenshot ? (opts) => egoPage.screenshot!(opts) : undefined,
        name,
        shotOpts,
      )
    },
    drainRuntimeErrors(): RuntimeErrorEvent[] {
      const drained = events.splice(0, events.length)
      const mergeNative = (nativeEvents: readonly RuntimeErrorEvent[]): void => {
        for (const event of nativeEvents) {
          if (
            event.source === 'http-5xx'
            && event.status !== undefined
            && isAllowed5xx(event.status, event.method ?? 'GET', event.url ?? '', allowed5xx)
          ) {
            continue
          }
          if (
            allowedRuntimeNoise.length > 0
            && allowedRuntimeNoise.some((regex) => regex.test(event.message) || (event.url !== undefined && regex.test(event.url)))
          ) {
            continue
          }
          drained.push(event)
        }
      }
      if (typeof egoPage.drainRuntimeErrors === 'function') {
        mergeNative(egoPage.drainRuntimeErrors())
      }
      if (options.runtimeErrorSource) {
        mergeNative(options.runtimeErrorSource.drainRuntimeErrors())
      }
      return drained
    },
    ...(options.runtimeErrorSource?.flush
      ? { flushRuntimeErrors: () => options.runtimeErrorSource!.flush!() }
      : {}),
    getCapturedArtifacts(): readonly DiagnosticArtifact[] {
      return [...artifacts]
    },
  }
}
