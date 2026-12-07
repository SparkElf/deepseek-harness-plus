// @vitest-environment jsdom
/**
 * Market browse: a source group previews six rows with a view-all toggle, a
 * category pill collapses the browse into one flat list, search ranks through
 * the shared text index, and a pasted GitHub repository offers the add state
 * machine (+ → busy → added) through the host install route.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SkillCenterPage } from '../src/client/SkillCenterPage.tsx'
import { zh } from '../src/client/locales.ts'
import type { SkillEntry } from '../src/client/api.ts'

const names = ['code-alpha', 'code-beta', 'data-gamma', 'git-delta', 'search-epsilon', 'design-zeta', 'writing-eta', 'browser-theta']
const skills: SkillEntry[] = names.map(name => ({ name, description: name + ' description', level: 'user-dsh', modelInvocable: true, userInvocable: true }))

const original = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = original
  vi.restoreAllMocks()
})

function stubFetch(install?: { status?: number; installed?: string[] }): void {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/api/dsh-skill-center/list')) {
      return new Response(JSON.stringify({
        cwd: '/ws', projectRoots: ['/ws'], complete: true,
        groups: [{ key: 'user-dsh', title: '用户 ~/.dsh/skills', skills }],
      }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/install-github')) {
      return new Response(JSON.stringify(install?.status === 400
        ? { error: 'repository holds no skills' }
        : { ok: true, installed: install?.installed ?? ['new-a', 'new-b'], repo: 'skills' }), { status: install?.status ?? 200 })
    }
    if (url.includes('/api/dsh-skill-center/content')) {
      return new Response(JSON.stringify({ name: 'code-alpha', content: '# code-alpha\nthe body' }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/files')) {
      return new Response(JSON.stringify({ name: 'code-alpha', root: 'dir', main: 'SKILL.md', files: [{ path: 'SKILL.md', size: 40 }], truncated: false }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/file')) {
      return new Response(JSON.stringify({ name: 'code-alpha', file: 'SKILL.md', content: '# code-alpha\nthe body', truncated: false, binary: false }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/translation-progress')) return new Response('{}', { status: 200 })
    if (url.includes('/integrations/dataops/review-context')) return new Response('{}', { status: 200 })
    if (url.includes('/integrations/dataops/skill-plaza')) return new Response(JSON.stringify({ skills: [] }), { status: 200 })
    return new Response('{}', { status: 200 })
  }) as unknown as typeof fetch
}

function mount(): void {
  const t = (key: keyof typeof zh): string => zh[key]
  const props = {
    t,
    renderSlot: () => null,
    useWorkspaces: () => [{ path: '/ws', sessionIds: ['s1'] }],
    reportDeleteFailure: vi.fn(),
  } as unknown as ComponentProps<typeof SkillCenterPage>
  render(<SkillCenterPage {...props} />)
  fireEvent.click(document.querySelector('[data-tab="personal"]') as HTMLElement)
}

const rows = (): HTMLElement[] => [...document.querySelectorAll('[data-skill-name]')] as HTMLElement[]

describe('group preview', () => {
  it('previews six rows and expands the whole group on view-all', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(rows().length).toBe(6))
    expect(document.querySelector('[data-skill-name="writing-eta"]')).toBeNull()
    const viewAll = document.querySelector('[data-view-all="user-dsh"]') as HTMLElement
    expect(viewAll.textContent).toContain('查看全部')
    fireEvent.click(viewAll)
    await waitFor(() => expect(rows().length).toBe(8))
    expect(document.querySelector('[data-skill-name="browser-theta"]')).not.toBeNull()
    fireEvent.click(document.querySelector('[data-view-all="user-dsh"]') as HTMLElement)
    await waitFor(() => expect(rows().length).toBe(6))
  })
})

describe('category filter', () => {
  it('collapses the grouped browse into one flat list of the chosen category', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(rows().length).toBe(6))
    fireEvent.click(screen.getByRole('button', { name: /编程/ }))
    await waitFor(() => expect(document.querySelector('[data-flat-list]')).not.toBeNull())
    expect(rows().map(row => row.dataset.skillName)).toEqual(['code-alpha', 'code-beta'])
    expect(document.querySelector('[data-view-all]')).toBeNull()
  })
})

describe('search', () => {
  it('ranks local matches through the text index and shows the no-match state', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(rows().length).toBe(6))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'gamma' } })
    await waitFor(() => expect(document.querySelector('[data-flat-list]')).not.toBeNull())
    expect(rows().map(row => row.dataset.skillName)).toEqual(['data-gamma'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzzznothing' } })
    expect(await screen.findByText('无匹配技能')).toBeTruthy()
  })
})

describe('GitHub add state machine', () => {
  it('opens the detail inner page with the category, facts, and rendered SKILL.md, and returns to the list', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(rows().length).toBe(6))
    fireEvent.click(document.querySelector('[data-skill-name="code-alpha"] button') as HTMLElement)
    const detail = await waitFor(() => {
      const found = document.querySelector('[data-skill-detail="code-alpha"]')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(detail.textContent).toContain('编程')
    expect(detail.textContent).toContain('来源')
    await waitFor(() => expect(detail.textContent).toContain('the body'))
    expect(document.querySelector('[data-flat-list]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    await waitFor(() => expect(rows().length).toBe(6))
    expect(document.querySelector('[data-skill-detail]')).toBeNull()
  })

  it('offers a repository card and marks it added after the install route answers', async () => {
    stubFetch({ installed: ['new-a', 'new-b'] })
    mount()
    await waitFor(() => expect(rows().length).toBe(6))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'https://github.com/acme/skills' } })
    const card = await waitFor(() => {
      const found = document.querySelector('[data-github-repo="skills"]')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(card.textContent).toContain('acme/skills')
    fireEvent.click(screen.getByRole('button', { name: /添加该仓库/ }))
    await waitFor(() => expect(document.querySelector('[data-github-added]')).not.toBeNull())
    expect(card.textContent).toContain('已添加')
    expect(card.textContent).toContain('已安装 2 个技能')
  })

  it('keeps the card usable with a readable error when the install fails', async () => {
    stubFetch({ status: 400 })
    mount()
    await waitFor(() => expect(rows().length).toBe(6))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'https://github.com/acme/skills' } })
    await waitFor(() => expect(document.querySelector('[data-github-repo="skills"]')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: /添加该仓库/ }))
    expect(await screen.findByText(/添加仓库失败/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /添加该仓库/ })).toBeTruthy()
  })
})
