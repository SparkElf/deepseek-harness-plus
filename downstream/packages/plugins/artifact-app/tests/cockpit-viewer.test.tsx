// @vitest-environment jsdom
/**
 * Viewer theme hand-off: the config payload must carry the iframe document's
 * declared theme, defaulting to dark for undeclared documents.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CockpitViewer } from '../src/client/CockpitViewer.tsx'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

interface ConfigMessage { payload: { theme: string; token: string; artifactId: string } }

/** jsdom 的 iframe 初始文档没有 documentElement；写入一份完整文档再断言主题下发。 */
const writeFrameDocument = (frame: HTMLIFrameElement, head: string): void => {
  const doc = frame.contentDocument!
  doc.open()
  doc.write('<!doctype html><html><head>' + head + '</head><body></body></html>')
  doc.close()
}

const installFetch = (): void => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    const json = (value: unknown): Response => ({ ok: true, status: 200, json: async () => value } as Response)
    if (url.pathname === '/dsh-artifact-app/config') {
      return json({ renderBaseUrl: '/dsh-artifact-app/render', gatewayBaseUrl: '/dsh-artifact-app/gateway/api/artifact-apps', dataopsWebBaseUrl: 'http://portal.test' })
    }
    if (url.pathname === '/dsh-artifact-app/token') return json({ token: 'jwt' })
    throw new Error('unexpected fetch ' + url.pathname)
  }))
}

describe('cockpit viewer theme', () => {
  it('posts dark for an undeclared document and follows a light declaration on reload', async () => {
    installFetch()
    render(<CockpitViewer artifactId="app-1" />)
    const frame = await screen.findByTitle('驾驶舱') as HTMLIFrameElement
    await waitFor(() => expect(frame.contentWindow).not.toBeNull())
    const posted: ConfigMessage[] = []
    vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((message: unknown) => {
      posted.push(message as ConfigMessage)
    })
    fireEvent.load(frame)
    await waitFor(() => expect(posted.length).toBeGreaterThan(0))
    expect(posted[0]!.payload.theme).toBe('dark')
    expect(posted[0]!.payload.token).toBe('jwt')

    writeFrameDocument(frame, '')
    frame.contentDocument!.documentElement.setAttribute('data-artifact-theme', 'light')
    fireEvent.load(frame)
    await waitFor(() => expect(posted.some((message) => message.payload.theme === 'light')).toBe(true))
  })

  it('reads the meta declaration when the html attribute is absent', async () => {
    installFetch()
    render(<CockpitViewer artifactId="app-2" />)
    const frame = await screen.findByTitle('驾驶舱') as HTMLIFrameElement
    await waitFor(() => expect(frame.contentDocument).not.toBeNull())
    writeFrameDocument(frame, '<meta name="artifact-app-theme" content="light">')
    const posted: ConfigMessage[] = []
    vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((message: unknown) => {
      posted.push(message as ConfigMessage)
    })
    fireEvent.load(frame)
    await waitFor(() => expect(posted.some((message) => message.payload.theme === 'light')).toBe(true))
  })

  it('keeps the iframe gateway under the portal per-tab mount prefix', async () => {
    const mount = document.createElement('base')
    mount.href = '/dsh/t/tab-token/'
    document.head.append(mount)
    try {
      const json = (value: unknown): Response => ({ ok: true, status: 200, json: async () => value } as Response)
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), 'http://localhost')
        if (url.pathname === '/dsh/t/tab-token/dsh-artifact-app/config') {
          return json({ renderBaseUrl: '/dsh-artifact-app/render', gatewayBaseUrl: '/dsh-artifact-app/gateway/api/artifact-apps', dataopsWebBaseUrl: 'http://portal.test' })
        }
        if (url.pathname === '/dsh/t/tab-token/dsh-artifact-app/token') return json({ token: 'jwt' })
        throw new Error('unexpected fetch ' + url.pathname)
      }))
      render(<CockpitViewer artifactId="app-tab" />)
      const frame = await screen.findByTitle('驾驶舱') as HTMLIFrameElement
      expect(frame.getAttribute('src')).toBe('/dsh/t/tab-token/dsh-artifact-app/render/app-tab')
      await waitFor(() => expect(frame.contentWindow).not.toBeNull())
      const posted: Array<{ payload: { gatewayBaseUrl: string } }> = []
      vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((message: unknown) => {
        posted.push(message as { payload: { gatewayBaseUrl: string } })
      })
      fireEvent.load(frame)
      await waitFor(() => expect(posted.length).toBeGreaterThan(0))
      expect(posted[0]!.payload.gatewayBaseUrl).toBe('/dsh/t/tab-token/dsh-artifact-app/gateway/api/artifact-apps')

      mount.href = '/dsh/t/tab-token-2/'
      window.dispatchEvent(new Event('dsh:route-token-renewed'))
      await waitFor(() => expect(frame.getAttribute('src')).toContain('/dsh/t/tab-token-2/dsh-artifact-app/render/app-tab?r='))
    } finally {
      mount.remove()
    }
  })
})
