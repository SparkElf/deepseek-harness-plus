// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CockpitTab } from '../src/client/CockpitTab.tsx'

const jsonResponse = (value: unknown, status = 200): Response => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => value,
} as Response)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('cockpit tab', () => {
  it('keeps internal assets and adds the external cockpit tab', () => {
    const html = renderToStaticMarkup(<CockpitTab tab={{}} />)
    expect(html).toContain('内部资产')
    expect(html).toContain('外部驾驶舱')
    expect(html).toContain('正在加载驾驶舱资产')
    expect(html).not.toContain('<iframe')
  })

  it('switches to the external registry pane', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/dsh-artifact-app/apps') return jsonResponse({ items: [], total: 0 })
      if (url.pathname === '/dsh-artifact-app/templates') return jsonResponse({ items: [] })
      if (url.pathname === '/dsh-artifact-app/styles') return jsonResponse({ items: [], defaultStyle: 'tech-blue' })
      if (url.pathname === '/dsh-artifact-app/external-cockpits') {
        return jsonResponse({
          items: [{
            id: 'ext-1',
            name: '外部销售驾驶舱',
            description: '外部销售分析',
            url: 'https://cockpit.example/sales',
            icon: null,
            tags: ['sales'],
            ownerId: null,
            visibility: 'ALL',
            credentialType: 'none',
            credentialHint: null,
            enabled: true,
            health: null,
            updatedAt: null,
          }],
          total: 1,
        })
      }
      throw new Error('unexpected fetch ' + url.pathname)
    }))

    render(<CockpitTab tab={{}} />)
    fireEvent.click(screen.getByRole('tab', { name: '外部驾驶舱' }))
    expect(await screen.findByText('外部销售驾驶舱')).toBeTruthy()
    expect(screen.getByText(/M2：按站点 origin 列出匹配凭据/)).toBeTruthy()
  })

  it('lists bundled styles with the default marker and opens a style preview', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/dsh-artifact-app/apps') return jsonResponse({ items: [], total: 0 })
      if (url.pathname === '/dsh-artifact-app/templates') return jsonResponse({ items: [] })
      if (url.pathname === '/dsh-artifact-app/styles') {
        return jsonResponse({
          defaultStyle: 'tech-blue',
          items: [
            { id: 'tech-blue', name: '科技蓝黑', description: '深蓝底大屏科技风', theme: 'dark', scenarios: ['城市运行'], palette: { bg: '#0a1a3a', accent: '#00d8ff' }, slots: ['charts'], license: 'MIT', version: 1 },
            { id: 'fusion', name: '国风科技融合', description: '宣纸白 + 墨青 + 数据光效', theme: 'light', scenarios: ['文旅展示'], palette: { bg: '#f7f4ec', accent: '#2563eb' }, slots: ['charts'], license: 'MIT', version: 1 },
          ],
        })
      }
      if (url.pathname === '/dsh-artifact-app/config') {
        return jsonResponse({ renderBaseUrl: '/dsh-artifact-app/render', gatewayBaseUrl: '/dsh-artifact-app/gateway/api/artifact-apps', dataopsWebBaseUrl: 'http://portal.test' })
      }
      if (url.pathname === '/dsh-artifact-app/token') return jsonResponse({ token: 'jwt' })
      throw new Error('unexpected fetch ' + url.pathname)
    }))

    render(<CockpitTab tab={{}} />)
    expect(await screen.findByText('科技蓝黑')).toBeTruthy()
    expect(screen.getByText('国风科技融合')).toBeTruthy()
    expect(screen.getByText('默认')).toBeTruthy()
    expect(screen.getByText('浅色')).toBeTruthy()

    const card = document.querySelector('[data-style-id="tech-blue"]') as HTMLElement
    fireEvent.click(card.querySelector('[data-action="view"]') as HTMLElement)
    const frame = await screen.findByTitle('驾驶舱')
    // 查看器对 artifactId 整体 encodeURIComponent；渲染路由 decode 后识别 style/<id>。
    expect(frame.getAttribute('src')).toContain('/dsh-artifact-app/render/style%2Ftech-blue')
    expect(screen.getByText('风格')).toBeTruthy()
  })

  it('hands a style reference to the composer with kind style', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/dsh-artifact-app/apps') return jsonResponse({ items: [], total: 0 })
      if (url.pathname === '/dsh-artifact-app/templates') return jsonResponse({ items: [] })
      if (url.pathname === '/dsh-artifact-app/styles') {
        return jsonResponse({
          defaultStyle: 'tech-blue',
          items: [{ id: 'red-gold', name: '红金主题', description: '党建红金', theme: 'dark', scenarios: ['党建'], palette: { bg: '#a31621' }, slots: ['charts'], license: 'MIT', version: 1 }],
        })
      }
      throw new Error('unexpected fetch ' + url.pathname)
    }))
    const inserted: Array<{ kind: string; id: string }> = []
    render(<CockpitTab tab={{}} scope={{ sessionId: 's1' }} insertArtifactReference={(item) => { inserted.push({ kind: item.kind, id: item.id }) }} />)
    await screen.findByText('红金主题')
    const row = document.querySelector('[data-style-id="red-gold"]') as HTMLElement
    fireEvent.click(row.querySelector('[data-action="insert"]') as HTMLElement)
    expect(inserted).toEqual([{ kind: 'style', id: 'red-gold' }])
    expect(screen.getByText('已添加到对话')).toBeTruthy()
  })

  it('wraps card actions in a 360-420px sidebar without hardcoded colors', () => {
    const html = renderToStaticMarkup(<CockpitTab tab={{}} />)
    expect(html).toContain('@media (max-width: 420px)')
    expect(html).toContain('.dsh-ac__actions .dsh-ac__btn { flex: 1 1 auto; }')
    expect(html).not.toMatch(/background:\s*#(?:fff|000)\b/iu)
  })
})
