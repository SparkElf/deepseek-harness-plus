/** Browser API polyfills for the test environment. */
import { setLocale } from '../src/client/i18n/index.ts'

// Locale pin: jsdom reports an English navigator, so the renderer would
// default to `en`. The suite's existing expectations were written against the
// Chinese chrome that shipped before the i18n extraction, so pinning `zh`
// keeps every one of them meaningful — they now assert that the zh dictionary
// still reproduces the pre-extraction wording verbatim. English rendering and
// locale switching are covered explicitly in tests/i18n.spec.ts.
setLocale('zh')

// jsdom lacks rAF: the reveal animation uses it per item; manual tick below.
if (typeof globalThis.requestAnimationFrame !== 'function') {
  // @ts-expect-error test-only stub
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number
  // @ts-expect-error test-only stub
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id)
}

// jsdom lacks AnimationEvent: React 19 feature-detects it before attaching the
// delegated `animationend` listener, so without it the reveal entrance handler
// (GenuiBlock onAnimationEnd) never fires. A minimal Event subclass carries the
// animationName/elapsedTime/pseudoElement fields the synthetic event reads.
if (typeof window.AnimationEvent === 'undefined') {
  class AnimationEventPolyfill extends Event {
    readonly animationName: string
    readonly elapsedTime: number
    readonly pseudoElement: string
    constructor(type: string, params: AnimationEventInit = {}) {
      super(type, params)
      this.animationName = params.animationName ?? ''
      this.elapsedTime = params.elapsedTime ?? 0
      this.pseudoElement = params.pseudoElement ?? ''
    }
  }
  // @ts-expect-error test-only polyfill
  window.AnimationEvent = AnimationEventPolyfill
  // @ts-expect-error test-only polyfill
  globalThis.AnimationEvent = AnimationEventPolyfill
}

// jsdom lacks PointerEvent: the panel resize drag and pointer interactions
// in general rely on it. A MouseEvent subclass carries pointerId/pointerType
// so fireEvent.pointerDown/pointerMove/pointerUp behave like the browser.
if (typeof window.PointerEvent === 'undefined') {
  class PointerEventPolyfill extends MouseEvent {
    readonly pointerId: number
    readonly pointerType: string
    constructor(type: string, params: PointerEventInit = {}) {
      super(type, params)
      this.pointerId = params.pointerId ?? 1
      this.pointerType = params.pointerType ?? 'mouse'
    }
  }
  // @ts-expect-error test-only polyfill
  window.PointerEvent = PointerEventPolyfill
  // @ts-expect-error test-only polyfill
  globalThis.PointerEvent = PointerEventPolyfill
}

// jsdom's AbortSignal predates AbortSignal.any, which the DSH 0.4 AgentLoop
// uses to fuse caller and owner lifetimes.
if (typeof AbortSignal !== 'undefined' && typeof (AbortSignal as { any?: unknown }).any !== 'function') {
  const abortSignalAny = (signals: Iterable<AbortSignal>): AbortSignal => {
    const controller = new AbortController()
    const list = [...signals]
    const cleanup = (): void => {
      for (const signal of list) signal.removeEventListener('abort', onAbort)
    }
    const onAbort = (): void => {
      cleanup()
      controller.abort(list.find(signal => signal.aborted)?.reason)
    }
    for (const signal of list) {
      if (signal.aborted) {
        controller.abort(signal.reason)
        return controller.signal
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    return controller.signal
  }
  // @ts-expect-error test-only polyfill
  AbortSignal.any = abortSignalAny
}
