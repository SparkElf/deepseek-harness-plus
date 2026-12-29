import type { FileViewerProps } from '../../src/client/service.ts'
import type { Context } from '../../src/shared/context-types.ts'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
/**
 * Sandbox-contract tests for the two built-in web surfaces (HTML preview
 * iframe and the browser tab iframe). The iframe sandbox — no top-navigation
 * and no `allow-same-origin` — is the PRIMARY security boundary of both
 * features: a sandboxed preview is an opaque inlined blob, so a previewed page
 * cannot reach the GUI's session APIs. These tests pin the exact attribute so a
 * refactor cannot silently widen it. The HTML preview asks before its first
 * load; the side-card setting can drop the sandbox per feature without asking.
 */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react-dom/test-utils'
import { renderRoot, setupReactAct } from '../test-utils.ts'
import { DiffPane, HtmlRenderPreview } from '../../src/client/changes/diff-pane.tsx'
import { HTML_IFRAME_SANDBOX } from '../../src/client/editor/html-preview.ts'
import { TextEditor } from '../../src/client/editor/text-editor.tsx'
import { createSidebarStore } from '../../src/client/shell/state.ts'
import '../browser-globals.ts'

setupReactAct()

const CTX = {} as Context

// The copy assertions below pin the zh strings: force the zh locale (the
// test environment's navigator may be the real Node one with an en locale).
beforeEach(() => {
  Object.defineProperty(globalThis.navigator, 'language', { value: 'zh-CN', configurable: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Resolve after the inlining effect's fetch chain has had a turn. */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Serve the preview document plus one asset, and stub the blob factory. */
function stubPreviewFetch(): string[] {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push(url)
    if (url.endsWith('/index.html')) {
      return { ok: true, status: 200, text: async () => '<!doctype html><h1>hi</h1>', headers: new Headers() } as unknown as Response
    }
    return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from([1]).buffer, headers: new Headers({ 'content-type': 'image/png' }) } as unknown as Response
  })
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:mock-1' })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  return calls
}

function viewerProps(store: ReturnType<typeof createSidebarStore>, overrides: Partial<FileViewerProps> = {}): FileViewerProps {
  return {
    ctx: CTX,
    store,
    scope: { sessionId: 's1', cwd: '/p' },
    path: '/p/a/index.html',
    title: 'index.html',
    viewerId: 'html',
    content: '<h1>hi</h1>',
    ...overrides,
  }
}

describe('HTML preview iframe sandbox', () => {
  // The preview asks before the FIRST load: the page must never run
  // sandboxed and then be unlocked after its scripts already ran.
  function mountEditor(store: ReturnType<typeof createSidebarStore>, overrides: Partial<FileViewerProps> = {}) {
    return renderRoot(createElement(TextEditor, viewerProps(store, overrides)))
  }

  function dialogButton(label: string): HTMLButtonElement {
    const button = [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find(candidate => candidate.textContent?.trim() === label)
    if (button === undefined) throw new Error(`dialog button not found: ${label}`)
    return button
  }

  it('asks before the first load, then frames an opaque inlined blob with the exact sandbox tokens', async () => {
    const calls = stubPreviewFetch()
    const store = createSidebarStore()
    const mounted = mountEditor(store)
    try {
      // Nothing is framed while the question is open.
      expect(mounted.container.querySelector('iframe')).toBeNull()
      expect(document.body.textContent).toContain('是否启用沙箱限制？')
      await act(async () => { dialogButton('启用沙箱').click(); await flush() })
      const iframe = mounted.container.querySelector('iframe')
      expect(iframe).not.toBeNull()
      // The sandbox tokens are exactly the exported constant...
      expect(iframe?.getAttribute('sandbox')).toBe(HTML_IFRAME_SANDBOX)
      // ...which must never contain the tokens that let a previewed page HIJACK the GUI or read its origin.
      expect(HTML_IFRAME_SANDBOX).not.toContain('allow-top-navigation')
      // Opaque by construction: the top frame fetches the bytes same-origin and frames an
      // inlined blob, so the previewed page never runs in the GUI origin (upstream #1317/#1217).
      expect(HTML_IFRAME_SANDBOX).not.toContain('allow-same-origin')
      // The web preview is an inlined blob, never srcdoc and never a cookie-authenticated route-src frame.
      expect(iframe?.getAttribute('src')).toBe('blob:mock-1')
      expect(mounted.container.innerHTML).not.toContain('srcdoc=')
      expect(calls[0]).toContain('/sidebar/html/s1/p/a/index.html')
      // Referrer + permissions policy stay locked even when sandboxed.
      expect(iframe?.getAttribute('referrerpolicy')).toBe('no-referrer')
      expect(iframe?.getAttribute('allow')).toBe('')
    } finally {
      mounted.unmount()
    }
  })

  it('declining the prompt frames the unsandboxed preview (and offers no restore here)', async () => {
    stubPreviewFetch()
    const store = createSidebarStore()
    const mounted = mountEditor(store)
    try {
      await act(async () => { dialogButton('不启用').click(); await flush() })
      const iframe = mounted.container.querySelector('iframe')
      expect(iframe).not.toBeNull()
      expect(iframe?.hasAttribute('sandbox')).toBe(false)
      expect(document.body.textContent).not.toContain('是否启用沙箱限制？')
    } finally {
      mounted.unmount()
    }
  })

  it('drops the sandbox attribute without asking when the global setting is on', async () => {
    stubPreviewFetch()
    const store = createSidebarStore()
    store.setPrefs({ ...store.getPrefs(), htmlViewerNoSandbox: true })
    const mounted = mountEditor(store)
    try {
      expect(document.body.textContent).not.toContain('是否启用沙箱限制？')
      await act(async () => { await flush() })
      const iframe = mounted.container.querySelector('iframe')
      expect(iframe).not.toBeNull()
      expect(iframe?.hasAttribute('sandbox')).toBe(false)
    } finally {
      mounted.unmount()
    }
  })

  it('markdown preview keeps rendering markdown, not an iframe', () => {
    const store = createSidebarStore()
    const mounted = mountEditor(store, {
      viewerId: 'markdown',
      path: '/p/readme.md',
      content: '# hi',
    })
    try {
      expect(mounted.container.querySelector('iframe')).toBeNull()
      expect(mounted.container.innerHTML).not.toContain('/sidebar/html/')
      // The markdown is rendered into markup, not framed.
      expect(mounted.container.innerHTML).toContain('<h1')
    } finally {
      mounted.unmount()
    }
  })
})

describe('changes tab HTML render preview sandbox', () => {
  function opProps(path: string) {
    return {
      target: {
        kind: 'op' as const,
        path,
        op: {
          callId: 'c1',
          kind: 'read' as const,
          path,
          time: 0,
          running: false,
          isError: false,
          read: '<content>1: <html><body>hi</body></html></content>',
        },
      },
      scope: { sessionId: 's1', cwd: '/p' },
      ctx: CTX,
      height: 300,
      onHeightCommit: () => {},
      onClose: () => {},
      onExpand: () => {},
    }
  }

  it('render iframe is ALWAYS sandboxed (no escape hatch), an opaque inlined blob, never srcdoc', async () => {
    stubPreviewFetch()
    const mounted = renderRoot(createElement(HtmlRenderPreview, { src: '/sidebar/html/s1/p/a/index.html', title: '/p/a/index.html' }))
    try {
      await act(async () => { await flush() })
      const iframe = mounted.container.querySelector('iframe')
      expect(iframe).not.toBeNull()
      // The sandbox tokens are exactly the shared constant — and unlike the
      // editor viewer this surface has NO no-sandbox escape hatch.
      expect(iframe?.getAttribute('sandbox')).toBe(HTML_IFRAME_SANDBOX)
      expect(HTML_IFRAME_SANDBOX).not.toContain('allow-top-navigation')
      expect(HTML_IFRAME_SANDBOX).not.toContain('allow-same-origin')
      expect(iframe?.getAttribute('src')).toBe('blob:mock-1')
      expect(mounted.container.innerHTML).not.toContain('srcdoc=')
      expect(iframe?.getAttribute('referrerpolicy')).toBe('no-referrer')
      expect(iframe?.getAttribute('allow')).toBe('')
    } finally {
      mounted.unmount()
    }
  })

  it('html op targets show the render toggle (off by default, no iframe); non-html and error targets show none', () => {
    const htmlOpHtml = renderToString(createElement(DiffPane, opProps('/p/a/index.html')))
    expect(htmlOpHtml).toContain('渲染')
    expect(htmlOpHtml).not.toContain('<iframe')
    const md = renderToString(createElement(DiffPane, opProps('/p/a/readme.md')))
    expect(md).not.toContain('渲染')
    const errorProps = opProps('/p/a/index.html')
    const html = renderToString(createElement(DiffPane, {
      ...errorProps,
      target: {
        ...errorProps.target,
        op: { ...errorProps.target.op, isError: true, errorText: 'boom' },
      },
    }))
    expect(html).not.toContain('渲染')
  })
})
