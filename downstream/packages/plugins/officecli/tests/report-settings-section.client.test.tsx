// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

// The platform Switch is a controlled button with role="switch"; the unit test
// exercises this section's load/write/state logic against that contract, while
// the real primitive is verified on the deployed Settings page. Mocking it keeps
// the test out of the primitives package's own dependency tree.
vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', () => ({
  Switch: ({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) => (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => { onChange(!checked) }} />
  ),
}))

import { OfficeReportSettingsSection } from '../src/client/SettingsSection.tsx'
import { zh } from '../src/client/locales.ts'
import { OFFICECLI_API_PREFIX } from '../src/api.ts'

/** The injected translator the Settings slot would provide. */
const t = (key: keyof typeof zh) => zh[key]

let root: Root
let container: HTMLDivElement
let stored: { htmlDashboardReport: boolean }
let calls: { url: string; method: string; body?: unknown }[]

beforeEach(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  stored = { htmlDashboardReport: false }
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    calls.push({ url, method: init?.method ?? 'GET', ...(init?.body === undefined ? {} : { body: JSON.parse(init.body) }) })
    if (url.includes(`${OFFICECLI_API_PREFIX}/report-settings.set`)) {
      stored = JSON.parse(init?.body ?? '{}') as { htmlDashboardReport: boolean }
    }
    return { ok: true, status: 200, json: async () => stored }
  }))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.unstubAllGlobals()
})

/** Render the section and let the initial load settle. */
async function render() {
  await act(async () => { root.render(<OfficeReportSettingsSection t={t} />) })
}

/** The toggle control, addressed by its accessible role. */
function toggle(): HTMLButtonElement {
  const node = container.querySelector('button[role="switch"]')
  if (node === null) throw new Error('switch not rendered')
  return node as HTMLButtonElement
}

describe('Office report settings section', () => {
  it('loads the stored default and shows the toggle off with its hint', async () => {
    await render()
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    expect(container.textContent).toContain(zh.toggleLabel)
    expect(container.textContent).toContain(zh.toggleHint)
    expect(calls[0].url).toContain(`${OFFICECLI_API_PREFIX}/report-settings.get`)
  })

  it('clicking the toggle persists true and confirms with the stored answer', async () => {
    await render()
    await act(async () => { toggle().click() })
    const write = calls.find(call => call.url.includes('report-settings.set'))
    expect(write?.method).toBe('POST')
    expect(write?.body).toEqual({ htmlDashboardReport: true })
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    expect(container.textContent).toContain(zh.saved)
  })

  it('a failed write keeps the stored state and surfaces the Host reason', async () => {
    await render()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('report-settings.set')) {
        return { ok: false, status: 500, json: async () => ({ error: '磁盘只读' }) }
      }
      return { ok: true, status: 200, json: async () => stored }
    }))
    await act(async () => { toggle().click() })
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    expect(container.textContent).toContain('磁盘只读')
  })

  it('an unreachable Host route renders the unavailable notice, not a dead toggle', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))
    await act(async () => { root.render(<OfficeReportSettingsSection t={t} />) })
    expect(container.textContent).toContain(zh.unavailable)
    expect(container.querySelector('button[role="switch"]')).toBeNull()
  })
})
