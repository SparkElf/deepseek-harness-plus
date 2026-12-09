// @vitest-environment jsdom
/**
 * The plaza market head's ordering control: one head row carries the title,
 * the global count, the source chips, and the sort dropdown; switching the
 * ordering re-sorts the merged cross-source list, resets the pager, and keeps
 * every count and source badge; rows missing the active field sort last with a
 * disclosed count; the built-in and personal tabs carry no ordering control.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SkillCenterPage } from '../src/client/SkillCenterPage.tsx'
import { zh } from '../src/client/locales.ts'
import type { SkillEntry } from '../src/client/api.ts'

const skills: SkillEntry[] = [
  { name: 'local-one', description: 'L', level: 'user-dsh', modelInvocable: true, userInvocable: true },
]

const marketListing = {
  query: '',
  skills: [
    { source: 'clawhub', id: 'o/zeta', name: 'zeta', description: 'zeta tool', tags: [], installs: 10, updatedAt: '2026-12-01T00:00:00.000Z' },
    { source: 'lobehub', id: 'lh-alpha', name: 'alpha', description: 'alpha tool', tags: [], installs: 500, updatedAt: '2026-12-05T00:00:00.000Z' },
    { source: 'clawhub', id: 'o/mid', name: 'mid', description: 'mid tool', tags: [], installs: 100, updatedAt: '2026-12-09T00:00:00.000Z' },
    { source: 'lobehub', id: 'lh-noinst', name: 'no-installs', description: 'undated installs tool', tags: [], updatedAt: '2026-12-08T00:00:00.000Z' },
  ],
  sources: [
    { source: 'clawhub', state: 'ok' },
    { source: 'lobehub', state: 'ok' },
  ],
}

const manyListing = {
  query: '',
  skills: Array.from({ length: 30 }, (_, index) => ({
    source: index % 2 === 0 ? 'clawhub' : 'lobehub',
    id: 's' + String(index),
    name: 'skill-' + String(index).padStart(2, '0'),
    description: 'row ' + String(index),
    tags: [],
    installs: 1000 - index,
    updatedAt: '2026-12-0' + String((index % 9) + 1) + 'T00:00:00.000Z',
  })),
  sources: [
    { source: 'clawhub', state: 'ok' },
    { source: 'lobehub', state: 'ok' },
  ],
}

const original = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = original
  vi.restoreAllMocks()
})

function stubFetch(listing: unknown = marketListing): void {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/dsh-skill-center/market')) return new Response(JSON.stringify(listing), { status: 200 })
    if (url.includes('/api/dsh-skill-center/list')) {
      return new Response(JSON.stringify({
        cwd: '/ws', projectRoots: ['/ws'], complete: true,
        groups: [{ key: 'user-dsh', title: '用户 ~/.dsh/skills', skills }],
      }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/translation-progress')) return new Response('{}', { status: 200 })
    return new Response('{}', { status: 200 })
  }) as unknown as typeof fetch
}

function mount(tab = 'plaza'): void {
  const t = (key: keyof typeof zh, params?: Record<string, unknown>): string =>
    zh[key].replace(/\{(\w+)\}/gu, (_, name: string) => String(params?.[name] ?? ''))
  const props = {
    t,
    renderSlot: () => null,
    useWorkspaces: () => [{ path: '/ws', sessionIds: ['s1'] }],
    reportDeleteFailure: vi.fn(),
  } as unknown as ComponentProps<typeof SkillCenterPage>
  render(<SkillCenterPage {...props} />)
  fireEvent.click(document.querySelector(`[data-tab="${tab}"]`) as HTMLElement)
}

const marketNames = (): (string | undefined)[] =>
  [...document.querySelectorAll('[data-market-list] [data-market-card]')].map(row => (row as HTMLElement).dataset.marketCard)

const chooseSort = async (label: string): Promise<void> => {
  fireEvent.click(document.querySelector('[data-market-sort-trigger]') as HTMLElement)
  fireEvent.click(await screen.findByText(label))
}

describe('market ordering control', () => {
  it('defaults to installs descending across sources and discloses the missing-field row', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(marketNames().length).toBe(4))
    expect(marketNames()).toEqual(['alpha', 'mid', 'zeta', 'no-installs'])
    expect(document.querySelector('[data-market-sort-missing]')?.textContent).toBe('1 条缺少该排序数据，已排在末位')
    const trigger = document.querySelector('[data-market-sort-trigger]') as HTMLElement
    expect(trigger.textContent).toContain('安装量最多')
  })

  it('keeps title, count, source chips, and the sort control in one head row without a refresh action', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(marketNames().length).toBe(4))
    const head = document.querySelector('[data-market-head]') as HTMLElement
    expect(head.querySelector('[data-market-sources]')).toBeTruthy()
    expect(head.querySelector('[data-market-sort-trigger]')).toBeTruthy()
    expect(head.textContent).toContain('公开技能市场')
    expect(head.textContent).toContain('4')
    expect(head.textContent).toContain('ClawHub')
    expect(head.textContent).toContain('LobeHub')
    const section = document.querySelector('[data-market-section]') as HTMLElement
    expect(section.querySelector('[aria-label="刷新"]')).toBeNull()
  })

  it('switches to name A-Z and recently updated, keeping counts and badges global', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(marketNames().length).toBe(4))
    // The trigger label names the active ordering, so the invariant head share
    // is the title count plus the source chips, not the trigger itself.
    const sourcesText = document.querySelector('[data-market-sources]')?.textContent
    const countText = document.querySelector('[data-market-head] h2 span')?.textContent
    const categories = document.querySelector('[data-market-categories]')?.textContent
    await chooseSort('名称 A-Z')
    await waitFor(() => expect(marketNames()).toEqual(['alpha', 'mid', 'no-installs', 'zeta']))
    expect(document.querySelector('[data-market-sort-missing]')).toBeNull()
    expect(document.querySelector('[data-market-sources]')?.textContent).toBe(sourcesText)
    expect(document.querySelector('[data-market-head] h2 span')?.textContent).toBe(countText)
    expect(document.querySelector('[data-market-categories]')?.textContent).toBe(categories)
    expect(document.querySelector('[data-market-card="alpha"] [data-market-badge="lobehub"]')).toBeTruthy()
    await chooseSort('最近更新')
    await waitFor(() => expect(marketNames()).toEqual(['mid', 'no-installs', 'alpha', 'zeta']))
    expect(document.querySelector('[data-market-sources]')?.textContent).toBe(sourcesText)
    expect(document.querySelector('[data-market-head] h2 span')?.textContent).toBe(countText)
    expect(document.querySelector('[data-market-card="mid"] [data-market-badge="clawhub"]')).toBeTruthy()
    expect(document.querySelector('[data-market-sort-missing]')).toBeNull()
  })

  it('resets the pager to the first page when the ordering changes', async () => {
    stubFetch(manyListing)
    mount()
    await waitFor(() => expect(marketNames().length).toBe(24))
    fireEvent.click(document.querySelector('[data-pager-page="2"]') as HTMLElement)
    await waitFor(() => expect(marketNames()[0]).toBe('skill-24'))
    await chooseSort('名称 A-Z')
    await waitFor(() => expect(marketNames()[0]).toBe('skill-00'))
    expect(document.querySelector('[data-pager-page="1"]')?.getAttribute('aria-current')).toBe('page')
    await chooseSort('最近更新')
    await waitFor(() => expect(document.querySelector('[data-pager-page="1"]')?.getAttribute('aria-current')).toBe('page'))
  })

  it('offers no ordering control on the built-in and personal tabs', async () => {
    stubFetch()
    mount('builtin')
    await waitFor(() => expect(document.querySelector('[data-tab="builtin"]')?.getAttribute('aria-selected')).toBe('true'))
    expect(document.querySelector('[data-market-sort-trigger]')).toBeNull()
    fireEvent.click(document.querySelector('[data-tab="personal"]') as HTMLElement)
    await waitFor(() => expect(document.querySelector('[data-tab="personal"]')?.getAttribute('aria-selected')).toBe('true'))
    expect(document.querySelector('[data-market-sort-trigger]')).toBeNull()
  })
})