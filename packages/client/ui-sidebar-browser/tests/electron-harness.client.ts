/** Native webview events controlled by each test; presentation and navigation stay real. */
import { vi } from 'vitest'
import type { DesktopBrowserBridge, DesktopBrowserLeaseId, DesktopBrowserReservation } from '../src/types.ts'
import type { BrowserPageOptions } from '../src/client/browser/BrowserPage.ts'
import type { BrowserTabState } from '../src/client/browser/BrowserPersistence.ts'
import { createElectronPage } from '../src/client/electron/pages.ts'
import { ElectronWebviewPresentation } from '../src/client/electron/ElectronWebviewPresentation.ts'
import type { WebviewElement } from '../src/client/electron/ElectronWebviewPresentation.ts'

let sequence = 0

/** @returns one isolated, explicitly mounted page with native operations replaced by spies. */
export function electronFixture(initial?: BrowserTabState) {
  const opens = new Set<(url: string) => void>()
  const reservation: DesktopBrowserReservation = { lease: `lease-${++sequence}` as DesktopBrowserLeaseId, partition: 'partition' }
  const bridge = {
    acquire: vi.fn(async (_workspace: string) => reservation),
    release: vi.fn(async (_lease: DesktopBrowserLeaseId) => {}),
    onOpenRequested: vi.fn((_lease: DesktopBrowserLeaseId, listener: (url: string) => void) => {
      opens.add(listener)
      return () => { opens.delete(listener) }
    }),
  } satisfies DesktopBrowserBridge
  const workspace = vi.fn(async (_signal: AbortSignal) => 'cwd:/workspace')
<<<<<<< origin/master
  const persist = vi.fn<(state: BrowserTabState) => void>()
  const openRequested = vi.fn<(url: string) => void>()
=======
  const persist = vi.fn<BrowserPageOptions['persist']>()
  const openRequested = vi.fn<BrowserPageOptions['openRequested']>()
>>>>>>> dsh-v0.2.3-alpha.4
  const page = createElectronPage({ initial, persist, openRequested }, bridge, workspace)
  const presentation = page.presentation
  if (!(presentation instanceof ElectronWebviewPresentation)) throw new Error('expected the Electron presentation')
  const create = presentation.createElement.bind(presentation)
  const guests: ReturnType<typeof prepareGuest>[] = []
  function prepareGuest(approved: DesktopBrowserReservation) {
    const element = create(approved)
    const state = { url: 'about:blank', title: '', loading: true, back: false, forward: false }
    const methods = {
      loadURL: vi.fn(async (_url: string) => {}), getURL: vi.fn(() => state.url), getTitle: vi.fn(() => state.title),
<<<<<<< origin/master
      canGoBack: () => state.back, canGoForward: () => state.forward, clearHistory: vi.fn<() => void>(),
      goBack: vi.fn<() => void>(), goForward: vi.fn<() => void>(), reload: vi.fn<() => void>(), isLoading: () => state.loading,
=======
      canGoBack: () => state.back, canGoForward: () => state.forward, isLoading: () => state.loading,
      clearHistory: vi.fn<WebviewElement['clearHistory']>(), reload: vi.fn<WebviewElement['reload']>(),
      goBack: vi.fn<WebviewElement['goBack']>(), goForward: vi.fn<WebviewElement['goForward']>(),
>>>>>>> dsh-v0.2.3-alpha.4
    }
    Object.assign(element, methods)
    const emit = (type: string, fields: object = {}): void => { element.dispatchEvent(Object.assign(new Event(type), fields)) }
    return { element, state, emit, ...methods }
  }
  const createElement = vi.spyOn(presentation, 'createElement').mockImplementation((approved) => {
    const guest = prepareGuest(approved)
    guests.push(guest)
    return guest.element
  })
  const host = document.createElement('div')
  host.id = `electron-fixture-${sequence}`
  document.body.append(host)
  return {
    ...page, presentation, bridge, workspace, persist, openRequested, opens, guests, host, reservation,
    mount: () => presentation.mount(host.id),
    async guest() {
      await vi.waitFor(() => { expectGuest() })
      return guests.at(-1)!
    },
    async dispose() {
      await page.frame.dispose()
      createElement.mockRestore()
      host.remove()
    },
  }
  function expectGuest(): void {
    if (host.firstElementChild === null || guests.length === 0) throw new Error('guest has not attached')
  }
}
