// @vitest-environment jsdom
/**
 * The shared page-number pager across the three tabs. The plaza's merged
 * ClawHub+LobeHub listing pages continuously at 24 rows with source badges
 * intact; category counts stay global; a new query, category, or tab returns
 * to the first page; built-in/personal flat lists and expanded groups page at
 * the same size; the pager is keyboard-reachable with a marked current page
 * and edge-disabled prev/next.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SkillCenterPage } from '../src/client/SkillCenterPage.tsx'
import { PAGE_SIZE } from '../src/client/ListPager.tsx'
import { zh } from '../src/client/locales.ts'
import type { SkillEntry } from '../src/client/api.ts'

const original = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = original
  vi.restoreAllMocks()
})

function bundledSkills(count: number): SkillEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `bundled-${String(index).padStart(2, '0')}`,
    description: 'Placeholder entry',
    level: 'bundled',
    modelInvocable: true,
    userInvocable: true,
  }))
}

function userSkills(count: number): SkillEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `user-${String(index).padStart(2, '0')}`,
    description: 'Placeholder entry',
    level: 'user-dsh',
    modelInvocable: true,
    userInvocable: true,
  }))
}

/** Alternating sources, so a page boundary crosses from one source into the other. */
function marketSkills(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, index) => {
    const source = index % 2 === 0 ? 'clawhub' : 'lobehub'
    return {
      source,
      id: `${source}:skill-${String(index)}`,
      name: `skill-${String(index).padStart(3, '0')}`,
      description: 'Placeholder entry',
      tags: [],
      // Descending with index, so the default most-installed ordering reads in
      // index order and the paging assertions stay about the pager itself.
      installs: count - index,
    }
  })
}

function stubFetch(options: {
  groups?: { key: string; title: string; skills: SkillEntry[] }[]
  market?: Record<string, unknown>[]
} = {}): void {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/dsh-skill-center/market')) {
      return new Response(JSON.stringify({
        query: '',
        skills: options.market ?? [],
        sources: [
          { source: 'clawhub', state: 'ok', fetchedAt: '2026-12-09T00:00:00.000Z' },
          { source: 'lobehub', state: 'ok', fetchedAt: '2026-12-09T00:00:00.000Z' },
        ],
      }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/list')) {
      return new Response(JSON.stringify({
        cwd: '/ws', projectRoots: ['/ws'], complete: true, groups: options.groups ?? [],
      }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/translation-progress')) return new Response('{}', { status: 200 })
    if (url.includes('/integrations/dataops/review-context')) return new Response('{}', { status: 200 })
    if (url.includes('/integrations/dataops/skill-plaza')) return new Response(JSON.stringify({ skills: [] }), { status: 200 })
    return new Response('{}', { status: 200 })
  }) as unknown as typeof fetch
}

function mount(): void {
  const t = (key: keyof typeof zh, params?: Record<string, unknown>): string =>
    zh[key].replace(/\{(\w+)\}/gu, (_, name: string) => String(params?.[name] ?? ''))
  const props = {
    t,
    renderSlot: () => null,
    useWorkspaces: () => [{ path: '/ws', sessionIds: ['s1'] }],
    reportDeleteFailure: vi.fn(),
  } as unknown as ComponentProps<typeof SkillCenterPage>
  render(<SkillCenterPage {...props} />)
}

function marketRows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-market-list] [data-market-card]')]
}

function flatRows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-flat-list] [data-skill-name]')]
}

function groupRows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-skill-name]')]
}

function pageButton(n: number): HTMLElement {
  const button = document.querySelector(`[data-pager-page="${String(n)}"]`)
  if (button === null) throw new Error('page button not found: ' + String(n))
  return button as HTMLElement
}

function pagerNumbers(): (string | null)[] {
  return [...document.querySelectorAll('[data-pager-page]')].map(node => node.textContent)
}

function clickTab(name: string): void {
  fireEvent.click(document.querySelector(`[data-tab="${name}"]`) as HTMLElement)
}

describe('plaza pagination', () => {
  it('pages the merged dual-source listing continuously at 24 rows', async () => {
    stubFetch({ market: marketSkills(96) })
    mount()
    clickTab('plaza')
    await waitFor(() => expect(marketRows()).toHaveLength(PAGE_SIZE))
    expect(marketRows()[0]?.getAttribute('data-market-card')).toBe('skill-000')
    expect(marketRows()[23]?.getAttribute('data-market-card')).toBe('skill-023')
    expect(marketRows()[0]?.getAttribute('data-market-source')).toBe('clawhub')
    expect(marketRows()[1]?.getAttribute('data-market-source')).toBe('lobehub')
    expect(pagerNumbers()).toEqual(['1', '2', '3', '4'])
    // The head count and the category chip count stay global.
    expect(document.querySelector('[data-market-section]')?.textContent).toContain('96')
    expect(document.querySelector('[data-market-categories]')?.textContent).toContain('96')
    fireEvent.click(pageButton(2))
    await waitFor(() => expect(marketRows()[0]?.getAttribute('data-market-card')).toBe('skill-024'))
    expect(marketRows()).toHaveLength(PAGE_SIZE)
    // The page boundary crosses sources without reordering or dropping badges.
    expect(marketRows()[0]?.getAttribute('data-market-source')).toBe('clawhub')
    expect(marketRows()[1]?.getAttribute('data-market-source')).toBe('lobehub')
    expect(pageButton(2).getAttribute('aria-current')).toBe('page')
    expect(document.querySelector('[data-market-categories]')?.textContent).toContain('96')
  })

  it('resets to the first page when the category changes', async () => {
    stubFetch({ market: marketSkills(96) })
    mount()
    clickTab('plaza')
    await waitFor(() => expect(marketRows()).toHaveLength(PAGE_SIZE))
    fireEvent.click(pageButton(2))
    await waitFor(() => expect(marketRows()[0]?.getAttribute('data-market-card')).toBe('skill-024'))
    fireEvent.click(screen.getByRole('button', { name: /通用/ }))
    await waitFor(() => expect(marketRows()[0]?.getAttribute('data-market-card')).toBe('skill-000'))
    expect(pageButton(1).getAttribute('aria-current')).toBe('page')
  })

  it('resets to the first page when the search query changes', async () => {
    stubFetch({ market: marketSkills(96) })
    mount()
    clickTab('plaza')
    await waitFor(() => expect(marketRows()).toHaveLength(PAGE_SIZE))
    fireEvent.click(pageButton(2))
    await waitFor(() => expect(marketRows()[0]?.getAttribute('data-market-card')).toBe('skill-024'))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'skill-0' } })
    await waitFor(() => expect(marketRows()[0]?.getAttribute('data-market-card')).toBe('skill-000'), { timeout: 2000 })
    expect(pageButton(1).getAttribute('aria-current')).toBe('page')
  })

  it('disables prev on the first page and next on the last, with keyboard-reachable buttons', async () => {
    stubFetch({ market: marketSkills(96) })
    mount()
    clickTab('plaza')
    await waitFor(() => expect(marketRows()).toHaveLength(PAGE_SIZE))
    const prev = document.querySelector('[data-pager-prev]') as HTMLButtonElement
    const next = document.querySelector('[data-pager-next]') as HTMLButtonElement
    expect(prev.tagName).toBe('BUTTON')
    expect(next.tagName).toBe('BUTTON')
    expect(prev.disabled).toBe(true)
    expect(next.disabled).toBe(false)
    expect(prev.getAttribute('aria-label')).toBe('上一页')
    expect(pageButton(2).getAttribute('aria-label')).toBe('第 2 页')
    fireEvent.click(pageButton(4))
    await waitFor(() => expect(marketRows()[0]?.getAttribute('data-market-card')).toBe('skill-072'))
    expect((document.querySelector('[data-pager-prev]') as HTMLButtonElement).disabled).toBe(false)
    expect((document.querySelector('[data-pager-next]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('windows long page runs with first/last anchors and ellipses', async () => {
    stubFetch({ market: marketSkills(200) })
    mount()
    clickTab('plaza')
    await waitFor(() => expect(marketRows()).toHaveLength(PAGE_SIZE))
    // 200 rows span 9 pages; the first window reads 1 2 3 4 … 9.
    expect(pagerNumbers()).toEqual(['1', '2', '3', '4', '9'])
    expect(document.querySelector('[data-pager]')?.textContent).toContain('…')
    fireEvent.click(pageButton(9))
    await waitFor(() => expect(marketRows()[0]?.getAttribute('data-market-card')).toBe('skill-192'))
    expect(pagerNumbers()).toEqual(['1', '6', '7', '8', '9'])
  })
})

describe('built-in and personal pagination', () => {
  it('pages the category flat list beyond 24 rows while the chip count stays global', async () => {
    stubFetch({ groups: [{ key: 'bundled', title: '系统内置', skills: bundledSkills(30) }] })
    mount()
    await waitFor(() => expect(document.querySelector('[data-skill-name="bundled-00"]')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: /通用/ }))
    await waitFor(() => expect(flatRows()).toHaveLength(PAGE_SIZE))
    expect(document.querySelector('[data-pager]')).not.toBeNull()
    fireEvent.click(pageButton(2))
    await waitFor(() => expect(flatRows()).toHaveLength(6))
    expect(flatRows()[0]?.getAttribute('data-skill-name')).toBe('bundled-24')
    expect(screen.getByRole('button', { name: /通用/ }).textContent).toContain('30')
  })

  it('pages search results', async () => {
    stubFetch({ groups: [{ key: 'bundled', title: '系统内置', skills: bundledSkills(30) }] })
    mount()
    await waitFor(() => expect(document.querySelector('[data-skill-name="bundled-00"]')).not.toBeNull())
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'bundled' } })
    await waitFor(() => expect(flatRows()).toHaveLength(PAGE_SIZE), { timeout: 2000 })
    fireEvent.click(pageButton(2))
    await waitFor(() => expect(flatRows()).toHaveLength(6))
    expect(flatRows()[0]?.getAttribute('data-skill-name')).toBe('bundled-24')
  })

  it('pages an expanded group and resets the page on collapse', async () => {
    stubFetch({ groups: [{ key: 'bundled', title: '系统内置', skills: bundledSkills(30) }] })
    mount()
    await waitFor(() => expect(groupRows()).toHaveLength(6))
    expect(document.querySelector('[data-pager]')).toBeNull()
    fireEvent.click(document.querySelector('[data-view-all="bundled"]') as HTMLElement)
    await waitFor(() => expect(groupRows()).toHaveLength(PAGE_SIZE))
    fireEvent.click(pageButton(2))
    await waitFor(() => expect(groupRows()).toHaveLength(6))
    expect(document.querySelector('[data-skill-name="bundled-24"]')).not.toBeNull()
    fireEvent.click(document.querySelector('[data-view-all="bundled"]') as HTMLElement)
    await waitFor(() => expect(document.querySelector('[data-pager]')).toBeNull())
    expect(groupRows()).toHaveLength(6)
    expect(document.querySelector('[data-skill-name="bundled-00"]')).not.toBeNull()
    fireEvent.click(document.querySelector('[data-view-all="bundled"]') as HTMLElement)
    await waitFor(() => expect(groupRows()).toHaveLength(PAGE_SIZE))
    expect(pageButton(1).getAttribute('aria-current')).toBe('page')
  })

  it('resets the flat page when switching tabs', async () => {
    stubFetch({ groups: [
      { key: 'bundled', title: '系统内置', skills: bundledSkills(30) },
      { key: 'user-dsh', title: '用户 ~/.dsh/skills', skills: userSkills(30) },
    ] })
    mount()
    await waitFor(() => expect(document.querySelector('[data-skill-name="bundled-00"]')).not.toBeNull())
    clickTab('personal')
    await waitFor(() => expect(document.querySelector('[data-skill-name="user-00"]')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: /通用/ }))
    await waitFor(() => expect(flatRows()).toHaveLength(PAGE_SIZE))
    fireEvent.click(pageButton(2))
    await waitFor(() => expect(flatRows()[0]?.getAttribute('data-skill-name')).toBe('user-24'))
    clickTab('builtin')
    await waitFor(() => expect(document.querySelector('[data-skill-name="bundled-00"]')).not.toBeNull())
    clickTab('personal')
    await waitFor(() => expect(flatRows()[0]?.getAttribute('data-skill-name')).toBe('user-00'))
    expect(pageButton(1).getAttribute('aria-current')).toBe('page')
  })
})
