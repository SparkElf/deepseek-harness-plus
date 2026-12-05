// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { PluginTabProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import { ConnectorsTab, type ConnectorsActionOwnerProps, type ConnectorsTabProps } from '../src/client/ConnectorsTab.tsx'
import type { ConnectorsState } from '../src/client/connectors-store.ts'
import type { CustomServersOwnerProps } from '../src/client/CustomServersSection.tsx'
import { en, type ConnectorsLocaleKey } from '../src/client/locales.ts'

afterEach(cleanup)

function translator(dictionary: Record<ConnectorsLocaleKey, string>): ConnectorsTabProps['t'] {
  return ((key: ConnectorsLocaleKey, params?: Record<string, string>): string =>
    Object.entries(params ?? {}).reduce<string>((text, [name, value]) => text.replaceAll(`{${name}}`, value), dictionary[key])) as ConnectorsTabProps['t']
}

type TabState = Pick<ConnectorsState, 'status' | 'connectors'> & Partial<ConnectorsState>

function renderTab(state: TabState, version: string | undefined) {
  const full = (next: TabState): ConnectorsState => ({ busy: [], failed: null, ...next })
  const store = createSnapshotStore<ConnectorsState>(full(state))
  // The custom servers section, reduced to a button that asks the tab for one server's page from its list and for the
  // list from a page, and the tab's actions, reduced to a button that asks for the form of a new server.
  const renderSlot = vi.fn((_name: string, owner: ConnectorsActionOwnerProps | CustomServersOwnerProps) => {
    if (!('view' in owner)) return <button type="button" data-actions-slot="" onClick={() => { owner.setView({ kind: 'new' }) }}>add</button>
    return owner.view.kind === 'list'
      ? <button type="button" data-custom-servers-slot="list" onClick={() => { owner.setView({ kind: 'server', id: 'mcp-server-docs' }) }}>docs</button>
      : <button type="button" data-custom-servers-slot={owner.view.kind} onClick={() => { owner.setView({ kind: 'list' }) }}>done</button>
  })
  const actions = {
    ensure: vi.fn(), retry: vi.fn(), install: vi.fn(), openPackage: vi.fn(), setEnabled: vi.fn(), renderSlot,
    openPage: vi.fn<PluginTabProps['openPage']>(), closePage: vi.fn<PluginTabProps['closePage']>(),
  }
  const props = {
    t: translator(en), version, ...actions, useConnectors: bindSnapshotSelector(store),
  } as ConnectorsTabProps
  // The Plugins page, reduced to the key of the tab's own page: it passes back the key the tab opened until the tab closes it.
  function PluginsPage(): ReactNode {
    const [page, setPage] = useState<string>()
    return (
      <>
        {/* The Plugins page draws the back row above a tab's own page; the harness stands in for it. */}
        {page === undefined ? null : <button type="button" onClick={() => { actions.closePage(); setPage(undefined) }}>back</button>}
        <ConnectorsTab {...props} page={page} openPage={(key) => { actions.openPage(key); setPage(key) }}
          closePage={() => { actions.closePage(); setPage(undefined) }} />
      </>
    )
  }
  render(<PluginsPage />)
  const set = (next: TabState): void => { act(() => { store.set(full(next)) }) }
  return { actions, set }
}

const row = (id: string): HTMLElement => document.querySelector(`[data-connector="${id}"]`) as HTMLElement
/** The tab's view setter, whichever function it is. */
const setView = expect.any(Function) as ConnectorsActionOwnerProps['setView']

it('lists every official connector with its brand icon before its state is known, asks for the state once mounted, and leaves room for its actions and custom servers', () => {
  const { actions } = renderTab({ status: 'loading', connectors: {} }, '1.2.3')
  expect(actions.renderSlot).toHaveBeenCalledWith('connectors.custom', { view: { kind: 'list' }, setView })
  expect(actions.renderSlot).toHaveBeenCalledWith('connectors.actions', { setView })
  expect(document.querySelector('[data-connectors] [data-custom-servers-slot="list"]')).not.toBeNull()
  expect(actions.ensure).toHaveBeenCalledOnce()
  // The actions share the first heading's row.
  expect(screen.getByRole('heading', { name: en.official }).parentElement?.querySelector('[data-actions-slot]')).not.toBeNull()
  expect([...document.querySelectorAll('[data-connector]')].map(item => item.getAttribute('data-connector')))
    .toEqual(['feishu', 'wecom', 'dingtalk', 'tencent-meeting', 'notion', 'tencent-docs', 'linear', 'dataops', 'mobile-bridge'])
  expect(within(row('feishu')).getByText(en['feishu.title'])).toBeTruthy()
  expect(within(row('tencent-docs')).getByText(en['tencent-docs.description'])).toBeTruthy()
  const icons = [...document.querySelectorAll('[data-connector] img')].map(icon => icon.getAttribute('src'))
  expect(icons).toHaveLength(9)
  expect(new Set(icons).size).toBe(9)
  expect(document.querySelector('[data-connector] button')).toBeNull()
  expect(screen.queryByRole('switch')).toBeNull()
})

it('installs a missing connector at the running release, and opens any connector whose state is known from its row', () => {
  const { actions } = renderTab({ status: 'ready', connectors: {
    '@deepseek-ai/dsh-notion': 'enabled', '@deepseek-ai/dsh-tencent-docs': 'installed', '@deepseek-ai/dsh-linear': 'missing',
  } }, '1.2.3')
  fireEvent.click(within(row('linear')).getByRole('button', { name: 'Install Linear' }))
  expect(actions.install).toHaveBeenCalledExactlyOnceWith({ spec: '@deepseek-ai/dsh-linear@1.2.3', title: 'Linear', version: '1.2.3' })
  expect(actions.openPage).not.toHaveBeenCalled()
  expect(within(row('linear')).getAllByRole('button')).toHaveLength(2)
  expect(within(row('linear')).queryByRole('switch')).toBeNull()
  expect(within(row('notion')).getByRole('button', { name: 'Open Notion' }).textContent).toBe(en['notion.title'])
  // The missing connector's row opens its own page, whose Install repeats the row's action; Back returns to the lists.
  fireEvent.click(within(row('linear')).getByRole('button', { name: 'Open Linear' }))
  expect(actions.openPage).toHaveBeenCalledExactlyOnceWith('connector:linear')
  const detail = document.querySelector('[data-connector-detail="linear"]') as HTMLElement
  expect(within(detail).getByRole('button', { name: 'Install Linear' })).toBeTruthy()
  expect(within(detail).getByText('@deepseek-ai/dsh-linear')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'back' }))
  expect(actions.closePage).toHaveBeenCalledOnce()
  expect(document.querySelector('[data-connector-detail]')).toBeNull()
  // An installed connector's page carries its switch and the way to its plugin page, where its account is connected.
  fireEvent.click(within(row('tencent-docs')).getByRole('button', { name: 'Open Tencent Docs' }))
  const installedDetail = document.querySelector('[data-connector-detail="tencent-docs"]') as HTMLElement
  expect(within(installedDetail).getByRole('switch', { name: en['tencent-docs.title'] })).toBeTruthy()
  fireEvent.click(within(installedDetail).getByRole('button', {
    name: en['detail.configureTitle'].replaceAll('{name}', en['tencent-docs.title']),
  }))
  expect(actions.openPackage).toHaveBeenCalledExactlyOnceWith('@deepseek-ai/dsh-tencent-docs')
})

it('installs a connector on its own release cycle at its pinned version, not the running DSH version', () => {
  const { actions } = renderTab({ status: 'ready', connectors: { '@sparkelf/dsh-dataops-integration': 'missing' } }, '1.2.3')
  fireEvent.click(within(row('dataops')).getByRole('button', { name: 'Install Wanxiang' }))
  expect(actions.install).toHaveBeenCalledExactlyOnceWith({ spec: '@sparkelf/dsh-dataops-integration@0.1.5', title: 'Wanxiang', version: '0.1.5' })
})

it('installs Mobile Bridge at its pinned version and opens its page from the row', () => {
  const { actions } = renderTab({ status: 'ready', connectors: { '@sparkelf/dsh-mobile-bridge': 'missing' } }, '1.2.3')
  fireEvent.click(within(row('mobile-bridge')).getByRole('button', { name: 'Install Mobile Bridge' }))
  expect(actions.install).toHaveBeenCalledExactlyOnceWith({ spec: '@sparkelf/dsh-mobile-bridge@0.2.20', title: 'Mobile Bridge', version: '0.2.20' })
  fireEvent.click(within(row('mobile-bridge')).getByRole('button', { name: 'Open Mobile Bridge' }))
  expect(actions.openPage).toHaveBeenCalledExactlyOnceWith('connector:mobile-bridge')
  const detail = document.querySelector('[data-connector-detail="mobile-bridge"]') as HTMLElement
  expect(within(detail).getByText('@sparkelf/dsh-mobile-bridge')).toBeTruthy()
  expect(within(detail).getByText('0.2.20')).toBeTruthy()
})

it('shows an installed connector\'s switch on or off, switches it without opening its page, and locks it while busy', () => {
  const connectors = { '@deepseek-ai/dsh-notion': 'enabled', '@deepseek-ai/dsh-tencent-docs': 'installed' } as const
  const { actions, set } = renderTab({ status: 'ready', connectors }, '1.2.3')
  const notion = within(row('notion')).getByRole('switch', { name: en['notion.title'] })
  const tencentDocs = within(row('tencent-docs')).getByRole('switch', { name: en['tencent-docs.title'] })
  expect(notion.getAttribute('aria-checked')).toBe('true')
  expect(tencentDocs.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(notion)
  fireEvent.click(tencentDocs)
  expect(actions.setEnabled.mock.calls).toEqual([['@deepseek-ai/dsh-notion', false], ['@deepseek-ai/dsh-tencent-docs', true]])
  expect(actions.openPackage).not.toHaveBeenCalled()
  set({ status: 'ready', connectors, busy: ['@deepseek-ai/dsh-notion'] })
  expect((notion as HTMLButtonElement).disabled).toBe(true)
  expect((tencentDocs as HTMLButtonElement).disabled).toBe(false)
})

it('names the connector whose switch did not take effect until the failure clears', () => {
  const connectors = { '@deepseek-ai/dsh-notion': 'installed' } as const
  const { set } = renderTab({ status: 'ready', connectors, failed: '@deepseek-ai/dsh-notion' }, '1.2.3')
  expect(screen.getByRole('alert').textContent).toBe('Couldn’t switch Notion on or off.')
  set({ status: 'ready', connectors })
  expect(screen.queryByRole('alert')).toBeNull()
})

it('offers no Install when the build carries no version, and still opens the connector\'s page from its row', () => {
  renderTab({ status: 'ready', connectors: { '@deepseek-ai/dsh-linear': 'missing' } }, undefined)
  expect(within(row('linear')).queryByRole('button', { name: 'Install Linear' })).toBeNull()
  fireEvent.click(within(row('linear')).getByRole('button', { name: 'Open Linear' }))
  const detail = document.querySelector('[data-connector-detail="linear"]') as HTMLElement
  expect(within(detail).queryByRole('button', { name: 'Install Linear' })).toBeNull()
  expect(within(detail).getByText(en['detail.unknownVersion'])).toBeTruthy()
})

it('reports a failed read with a retry and clears it once the state arrives', () => {
  const { actions, set } = renderTab({ status: 'error', connectors: {} }, '1.2.3')
  expect(screen.getByRole('alert').textContent).toContain(en.loadFailed)
  fireEvent.click(screen.getByRole('button', { name: en.retry }))
  expect(actions.retry).toHaveBeenCalledOnce()
  set({ status: 'ready', connectors: {} })
  expect(screen.queryByRole('alert')).toBeNull()
})

it('opens a custom server’s page as a page of its own on the Plugins page, shows only the section there, and closes it once the section asks for the list', () => {
  const { actions } = renderTab({ status: 'ready', connectors: {} }, '1.2.3')
  fireEvent.click(screen.getByRole('button', { name: 'docs' }))
  expect(actions.openPage).toHaveBeenCalledExactlyOnceWith('server:mcp-server-docs')
  expect(actions.renderSlot).toHaveBeenLastCalledWith('connectors.custom', { view: { kind: 'server', id: 'mcp-server-docs' }, setView })
  expect(screen.queryByRole('heading', { name: en.official })).toBeNull()
  expect(document.querySelectorAll('[data-connector]')).toHaveLength(0)
  expect(document.querySelector('[data-actions-slot]')).toBeNull()
  expect(document.querySelector('[data-connectors] [data-custom-servers-slot="server"]')).not.toBeNull()
  // The Plugins page draws the way back; the tab adds no button of its own.
  expect(screen.getAllByRole('button')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'done' }))
  expect(actions.closePage).toHaveBeenCalledOnce()
  expect(screen.getByRole('heading', { name: en.official })).toBeTruthy()
  expect(document.querySelector('[data-custom-servers-slot="list"]')).not.toBeNull()
})

it('opens the form of a new server as a page of its own once an action asks for it, and shows its actions again after the page closes', () => {
  const { actions } = renderTab({ status: 'ready', connectors: {} }, '1.2.3')
  fireEvent.click(screen.getByRole('button', { name: 'add' }))
  expect(actions.openPage).toHaveBeenCalledExactlyOnceWith('new')
  expect(actions.renderSlot).toHaveBeenLastCalledWith('connectors.custom', { view: { kind: 'new' }, setView })
  expect(screen.queryByRole('heading', { name: en.official })).toBeNull()
  expect(document.querySelector('[data-actions-slot]')).toBeNull()
  expect(document.querySelector('[data-connectors] [data-custom-servers-slot="new"]')).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'done' }))
  expect(actions.closePage).toHaveBeenCalledOnce()
  expect(document.querySelector('[data-actions-slot]')).not.toBeNull()
  expect(document.querySelector('[data-custom-servers-slot="list"]')).not.toBeNull()
})
