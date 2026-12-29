import type { Root } from 'react-dom/client'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { act } from 'react-dom/test-utils'
/**
 * HtmlPreviewFrame tests: a sandboxed preview (web or desktop) and an
 * unsandboxed web preview fetch the document and its local assets from the top
 * frame and frame an inlined blob; the sandboxed blob carries the exact opaque
 * sandbox tokens (no allow-same-origin), the unsandboxed web blob carries no
 * sandbox attribute. Only the unsandboxed desktop shell keeps the route-src
 * iframe. A failed document fetch falls back to the route src.
 */
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HtmlPreviewFrame } from '../../src/client/editor/html-preview-frame.tsx'
import { HTML_IFRAME_SANDBOX } from '../../src/client/editor/html-preview.ts'
import { setupReactAct } from '../test-utils.ts'

setupReactAct()

const SRC = 'dsh-app://app/sidebar/html/s1/p/docs/index.html'
const ORIGIN = 'dsh-app://app/'
const WEB_SRC = '/sidebar/html/s1/p/a/index.html'
const WEB_ORIGIN = 'http://localhost/'

/** Resolve after the effect's fetch chain has had a turn. */
async function flush(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 0))
}

/** Install a fetch that serves one HTML document plus one image. */
function stubFetch(options: { htmlOk?: boolean } = {}): { calls: string[], restore: () => void } {
  const calls: string[] = []
  const original = globalThis.fetch
  const fetchMock = async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url
    calls.push(url)
    if (url.endsWith('/index.html')) {
      const ok = options.htmlOk !== false
      return {
        ok,
        status: ok ? 200 : 403,
        text: async () => '<!doctype html><img src="./pic.png">',
        headers: new Headers(),
      } as unknown as Response
    }
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer,
      headers: new Headers({ 'content-type': 'image/png' }),
    } as unknown as Response
  }
  vi.stubGlobal('fetch', fetchMock)
  return {
    calls,
    restore: () => { globalThis.fetch = original },
  }
}

/** Mount one frame client-side so the inlining effect runs, with a blob factory. */
async function mountFrame(props: { src: string; sandboxed: boolean; baseUrl: string }): Promise<{ container: HTMLDivElement; iframe: HTMLIFrameElement; created: Blob[]; calls: string[] }> {
  const { calls } = stubFetch()
  const created: Blob[] = []
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: (blob: Blob) => { created.push(blob); return 'blob:mock-1' },
  })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  const container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(HtmlPreviewFrame, { title: 'index.html', className: 'frame', ...props }))
    await flush()
  })
  const iframe = container.querySelector('iframe') as HTMLIFrameElement
  return { container, iframe, created, calls }
}

let root: Root | undefined

afterEach(() => {
  if (root !== undefined) {
    act(() => root?.unmount())
    root = undefined
  }
  vi.unstubAllGlobals()
  delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL
  delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL
})

describe('HtmlPreviewFrame', () => {
  it('inlines the document and local assets into an opaque sandboxed blob on a normal web page', async () => {
    const { container, iframe, created, calls } = await mountFrame({ src: WEB_SRC, sandboxed: true, baseUrl: WEB_ORIGIN })
    expect(iframe, 'the preview must render one iframe').not.toBeNull()
    expect(iframe.getAttribute('src')).toBe('blob:mock-1')
    expect(iframe.getAttribute('sandbox')).toBe(HTML_IFRAME_SANDBOX)
    // The sandboxed web preview is opaque: a previewed page must not reach the GUI origin.
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-top-navigation')
    expect(calls[0]).toBe('http://localhost/sidebar/html/s1/p/a/index.html')
    expect(calls).toContain('http://localhost/sidebar/html/s1/p/a/pic.png')
    expect(created).toHaveLength(1)
    expect(await created[0]!.text()).toContain('data:image/png;base64,AQID')
    container.remove()
  })

  it('inlines an unsandboxed web preview into a blob with no sandbox attribute (full-privilege escape hatch)', async () => {
    const { container, iframe } = await mountFrame({ src: WEB_SRC, sandboxed: false, baseUrl: WEB_ORIGIN })
    expect(iframe).not.toBeNull()
    expect(iframe.getAttribute('src')).toBe('blob:mock-1')
    expect(iframe.hasAttribute('sandbox')).toBe(false)
    container.remove()
  })

  it('keeps the route-src iframe when the desktop sandbox is explicitly off', () => {
    const html = renderToString(createElement(HtmlPreviewFrame, {
      src: SRC,
      title: 'index.html',
      className: 'frame',
      sandboxed: false,
      baseUrl: ORIGIN,
    }))
    const iframe = /<iframe[^>]*>/.exec(html)?.[0]
    expect(iframe).toBeDefined()
    expect(iframe).toContain(`src="${SRC}"`)
    expect(iframe).not.toContain('sandbox=')
  })

  it('inlines the document and local assets into a sandboxed blob in the desktop shell', async () => {
    const { container, iframe, created, calls } = await mountFrame({ src: SRC, sandboxed: true, baseUrl: ORIGIN })
    expect(iframe, 'the preview must render one iframe').not.toBeNull()
    expect(iframe.getAttribute('src')).toBe('blob:mock-1')
    expect(iframe.getAttribute('sandbox')).toBe(HTML_IFRAME_SANDBOX)
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(calls[0]).toBe(SRC)
    expect(calls).toContain('dsh-app://app/sidebar/html/s1/p/docs/pic.png')
    expect(created).toHaveLength(1)
    expect(await created[0]!.text()).toContain('data:image/png;base64,AQID')
    container.remove()
  })

  it('falls back to the route src when the document fetch fails', async () => {
    stubFetch({ htmlOk: false })
    const container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(createElement(HtmlPreviewFrame, {
        src: SRC,
        title: 'index.html',
        className: 'frame',
        sandboxed: true,
        baseUrl: ORIGIN,
      }))
      await flush()
    })
    const iframe = container.querySelector('iframe')
    expect(iframe?.getAttribute('src')).toBe(SRC)
    expect(iframe?.getAttribute('sandbox')).toBe(HTML_IFRAME_SANDBOX)
    container.remove()
  })
})
