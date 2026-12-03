// @vitest-environment jsdom
/**
 * Connector market states and the row/detail split: the list carries brand
 * rows with a connect control, while the enable switch and the per-capability
 * switches live on the detail page behind the row body.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ConnectorsTab } from '../src/client/ConnectorsTab.tsx'
import { zh } from '../src/client/locales.ts'
import type { Connector } from '../src/client/connectors.ts'

const t = (key: keyof typeof zh): string => zh[key]
const connector: Connector = {
  id: 'wanxiang-ai',
  name: '万相AI中台连接器',
  vendor: 'DataOps',
  description: '中台连接',
  category: '效率办公',
  website: 'https://mail.example.com/inbox',
  enabled: true,
  capabilities: [
    { id: 'approval.read', name: '读取审批任务', enabled: true, permitted: true },
    { id: 'task.writeback', name: '回写任务状态', enabled: false, permitted: true, unavailableReason: '未开通' },
  ],
}

afterEach(cleanup)

function mount(state: Parameters<typeof ConnectorsTab>[0]['state'], overrides: Partial<Parameters<typeof ConnectorsTab>[0]> = {}): void {
  render(
    <ConnectorsTab
      state={state}
      query=""
      busyId={null}
      t={t}
      onRetry={() => undefined}
      onToggleConnector={() => undefined}
      onToggleCapability={() => undefined}
      {...overrides}
    />,
  )
}

const ready = (connectors: Connector[], demo = false): Parameters<typeof ConnectorsTab>[0]['state'] =>
  ({ kind: 'ready', catalogue: { connectors, demo } })

describe('ConnectorsTab states', () => {
  it('renders the loading state', () => {
    mount({ kind: 'loading' })
    expect(screen.getByText('正在加载连接器…')).toBeTruthy()
  })

  it('renders a failure with a retry action', () => {
    const onRetry = vi.fn()
    mount({ kind: 'failed', message: 'gateway down' }, { onRetry })
    expect(screen.getByRole('alert').textContent).toContain('gateway down')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(onRetry).toHaveBeenCalled()
  })

  it('renders empty and no-match states separately', () => {
    mount(ready([]))
    expect(screen.getByText('暂无连接器')).toBeTruthy()
    cleanup()
    mount(ready([connector]), { query: 'nothing' })
    expect(screen.getByText('无匹配连接器')).toBeTruthy()
  })

  it('renders the demo notice and the brand row', () => {
    mount(ready([connector], true))
    expect(screen.getByText('当前显示示例连接器，后端接入后自动替换')).toBeTruthy()
    expect(document.querySelector('[data-connector-id="wanxiang-ai"]')).not.toBeNull()
    expect(document.querySelector('[data-brand-logo="wanxiang-ai"]')).not.toBeNull()
  })

  it('groups rows under their category with a count', () => {
    mount(ready([connector, { ...connector, id: 'work-order', name: '通用工单连接器', category: '工单与审批' }]))
    expect(screen.getByText('效率办公')).toBeTruthy()
    expect(screen.getByText('工单与审批')).toBeTruthy()
    expect(document.querySelectorAll('[data-connector-id]').length).toBe(2)
  })
})

describe('ConnectorsTab market rows', () => {
  it('keeps switches off the list and connects through the row control', () => {
    const onToggleConnector = vi.fn()
    const disabled = { ...connector, enabled: false }
    mount(ready([disabled]), { onToggleConnector })
    expect(screen.queryByRole('switch')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '连接 万相AI中台连接器' }))
    expect(onToggleConnector).toHaveBeenCalledWith(disabled, true)
  })

  it('marks an enabled row as connected without a connect control', () => {
    mount(ready([connector]))
    expect(screen.queryByRole('button', { name: '连接 万相AI中台连接器' })).toBeNull()
    expect(document.querySelector('[data-connector-status="success"]')?.textContent).toContain('已连接')
  })

  it('matches the connector by vendor, description, or a visible capability', () => {
    mount(ready([connector]), { query: '读取审批' })
    expect(document.querySelector('[data-connector-id="wanxiang-ai"]')).not.toBeNull()
  })
})

describe('ConnectorsTab detail page', () => {
  const openDetail = (): void => {
    fireEvent.click(screen.getByRole('button', { name: /万相AI中台连接器/ }))
  }

  it('opens from the row body and returns through the back control', () => {
    mount(ready([connector]))
    openDetail()
    expect(document.querySelector('[data-connector-detail="wanxiang-ai"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(document.querySelector('[data-connector-detail]')).toBeNull()
    expect(document.querySelector('[data-connector-id="wanxiang-ai"]')).not.toBeNull()
  })

  it('states the information card facts including the website host', () => {
    mount(ready([connector]))
    openDetail()
    const info = document.querySelector('[data-connector-info]') as HTMLElement
    expect(info.textContent).toContain('开发者')
    expect(info.textContent).toContain('DataOps')
    expect(info.textContent).toContain('集成方')
    expect(info.textContent).toContain('DSH Plus')
    expect(info.textContent).toContain('效率办公')
    expect(info.textContent).toContain('mail.example.com')
    expect(info.querySelector('a')?.getAttribute('href')).toBe('https://mail.example.com/inbox')
  })

  it('owns the enable control and the capability switches', () => {
    const onToggleConnector = vi.fn()
    const onToggleCapability = vi.fn()
    mount(ready([connector]), { onToggleConnector, onToggleCapability })
    openDetail()
    fireEvent.click(screen.getByRole('button', { name: '断开' }))
    expect(onToggleConnector).toHaveBeenCalledWith(connector, false)
    fireEvent.click(screen.getByRole('switch', { name: '停用 读取审批任务' }))
    expect(onToggleCapability).toHaveBeenCalledWith(connector, connector.capabilities[0], false)
  })

  it('hides the capability block entirely when no capability is visible', () => {
    mount(ready([{ ...connector, capabilities: [{ id: 'hidden', name: '隐藏能力', enabled: false, permitted: false }] }]))
    openDetail()
    expect(document.querySelector('[data-connector-capabilities]')).toBeNull()
    expect(screen.queryByText('能力')).toBeNull()
    expect(screen.getByRole('button', { name: '断开' })).toBeTruthy()
  })

  it('shows the connection-failure label and detail', () => {
    mount(ready([{ ...connector, connected: false, error: '握手失败' }]))
    openDetail()
    expect(screen.getByText('连接异常')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('握手失败')
  })

  it('disables the detail controls while a write is in flight', () => {
    mount(ready([connector]), { busyId: 'wanxiang-ai:approval.read' })
    openDetail()
    expect((screen.getByRole('switch', { name: '停用 读取审批任务' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '断开' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows a malformed website verbatim and omits absent facts', () => {
    const bare: Connector = { id: 'bare', name: '裸连接器', enabled: false, capabilities: [] }
    mount(ready([{ ...bare, website: 'not a url' }]))
    fireEvent.click(screen.getByRole('button', { name: '裸连接器' }))
    const info = document.querySelector('[data-connector-info]') as HTMLElement
    expect(info.textContent).toContain('not a url')
    expect(info.textContent).toContain('DSH Plus')
    expect(info.querySelector('a')?.getAttribute('href')).toBe('not a url')
    expect(document.querySelector('[data-connector-capabilities]')).toBeNull()
  })

  it('prefers explicit developer and integrator over the defaults', () => {
    mount(ready([{ ...connector, developer: 'Acme', integrator: 'Contoso' }]))
    fireEvent.click(screen.getByRole('button', { name: /万相AI中台连接器/ }))
    const info = document.querySelector('[data-connector-info]') as HTMLElement
    expect(info.textContent).toContain('Acme')
    expect(info.textContent).toContain('Contoso')
  })

  it('hides the failure detail while the connector is disabled', () => {
    mount(ready([{ ...connector, enabled: false, connected: false, error: '握手失败' }]))
    fireEvent.click(screen.getByRole('button', { name: /^万相AI中台连接器/ }))
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('ConnectorsTab group browse', () => {
  const nine = (category?: string): Connector[] => Array.from({ length: 9 }, (_, i) => {
    const row: Connector = { ...connector, id: `c${i}`, name: `连接器${i}`, enabled: false }
    if (category === undefined) delete row.category
    else row.category = category
    return row
  })

  it('previews eight rows and expands then collapses through the head control', () => {
    mount(ready(nine('效率办公')))
    expect(document.querySelectorAll('[data-connector-id]').length).toBe(8)
    fireEvent.click(document.querySelector('[data-connector-view-all="效率办公"]') as HTMLElement)
    expect(document.querySelectorAll('[data-connector-id]').length).toBe(9)
    fireEvent.click(document.querySelector('[data-connector-view-all="效率办公"]') as HTMLElement)
    expect(document.querySelectorAll('[data-connector-id]').length).toBe(8)
  })

  it('labels uncategorized connectors with the other group', () => {
    mount(ready(nine(undefined).slice(0, 2)))
    expect(screen.getByText('其他')).toBeTruthy()
  })

  it('matches the query against category and website text', () => {
    mount(ready([connector]), { query: '效率办公' })
    expect(document.querySelector('[data-connector-id="wanxiang-ai"]')).not.toBeNull()
    cleanup()
    mount(ready([connector]), { query: 'mail.example' })
    expect(document.querySelector('[data-connector-id="wanxiang-ai"]')).not.toBeNull()
  })

  it('disables the row connect control while its write is in flight', () => {
    mount(ready([{ ...connector, enabled: false }]), { busyId: 'wanxiang-ai' })
    expect((screen.getByRole('button', { name: '连接 万相AI中台连接器' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('marks a failing enabled row with the danger state', () => {
    mount(ready([{ ...connector, connected: false, error: '握手失败' }]))
    expect(document.querySelector('[data-connector-status="danger"]')?.textContent).toContain('连接异常')
  })

  it('returns to the list when a refresh drops the open connector', () => {
    const view = render(
      <ConnectorsTab
        state={ready([connector])}
        query=""
        busyId={null}
        t={t}
        onRetry={() => undefined}
        onToggleConnector={() => undefined}
        onToggleCapability={() => undefined}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /万相AI中台连接器/ }))
    expect(document.querySelector('[data-connector-detail]')).not.toBeNull()
    view.rerender(
      <ConnectorsTab
        state={ready([])}
        query=""
        busyId={null}
        t={t}
        onRetry={() => undefined}
        onToggleConnector={() => undefined}
        onToggleCapability={() => undefined}
      />,
    )
    expect(document.querySelector('[data-connector-detail]')).toBeNull()
    expect(screen.getByText('暂无连接器')).toBeTruthy()
  })
})
