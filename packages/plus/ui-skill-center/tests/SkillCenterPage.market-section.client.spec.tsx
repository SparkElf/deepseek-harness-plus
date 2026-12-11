// @vitest-environment jsdom
/**
 * The plaza tab's public-market section: ClawHub entries browse out of the box
 * as rows in the built-in section's shape — category pills, file icon, inline
 * source badge, one description line, install on the right edge — the
 * unconfigured skills.sh source keeps its needs-auth chip and an explicit
 * status row without emptying the page, and an install only posts after the
 * confirmation dialog — carrying confirmed=true — while cancel posts nothing.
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
    {
      source: 'clawhub', id: 'awspace/pdf', name: 'pdf', displayName: 'Pdf', description: 'PDF toolkit',
      tags: ['knowledge'], installs: 53262, url: 'https://clawhub.ai/awspace/skills/pdf', origin: 'awspace',
    },
    {
      source: 'clawhub', id: 'skills-sh:anthropics/skills/docx', name: 'docx', displayName: 'docx',
      description: 'DOCX toolkit', tags: [], installs: 100, origin: 'anthropics/skills',
      risk: { suspicious: true },
    },
  ],
  sources: [
    { source: 'clawhub', state: 'ok', fetchedAt: '2026-12-08T00:00:00.000Z' },
    { source: 'skills-sh', state: 'needs-auth', message: 'Vercel OIDC token not configured' },
  ],
}

const original = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = original
  vi.restoreAllMocks()
})

function stubFetch(installBodies: Record<string, unknown>[]): void {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/api/dsh-skill-center/market/install')) {
      installBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
      return new Response(JSON.stringify({ ok: true, installed: ['pdf'], source: 'clawhub', id: 'awspace/pdf' }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/market')) {
      return new Response(JSON.stringify(marketListing), { status: 200 })
    }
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

function mount(): void {
  const t = (key: keyof typeof zh): string => zh[key]
  const props = {
    t,
    renderSlot: () => null,
    useWorkspaces: () => [{ path: '/ws', sessionIds: ['s1'] }],
    reportDeleteFailure: vi.fn(),
  } as unknown as ComponentProps<typeof SkillCenterPage>
  render(<SkillCenterPage {...props} />)
  fireEvent.click(document.querySelector('[data-tab="plaza"]') as HTMLElement)
}

describe('plaza public market', () => {
  it('browses clawhub out of the box as rows and shows the skills.sh needs-auth hint', async () => {
    stubFetch([])
    mount()
    await waitFor(() => expect(document.querySelector('[data-market-card="pdf"]')).toBeTruthy())
    // The old whole-page not-ready fallback is gone.
    expect(screen.queryByText('技能广场服务未就绪，暂时无法浏览')).toBeNull()
    const badge = document.querySelector('[data-market-card="pdf"] [data-market-badge="clawhub"]')
    expect(badge?.textContent).toContain('ClawHub')
    expect(badge?.textContent).toContain('可发布')
    const chip = document.querySelector('[data-market-source="skills-sh"][data-market-state="needs-auth"]')
    expect(chip?.textContent).toContain('未配置 Vercel OIDC token')
    expect(document.querySelector('[data-market-card="docx"]')).toBeTruthy()
  })

  it('renders the built-in row shape: icon, one description line, install on the right edge', async () => {
    stubFetch([])
    mount()
    await waitFor(() => expect(document.querySelector('[data-market-card="pdf"]')).toBeTruthy())
    const row = document.querySelector('[data-market-card="pdf"]') as HTMLElement
    // The row carries the shared market-row structure, not a bordered card.
    expect(row.tagName).toBe('LI')
    expect(row.querySelector('svg')).toBeTruthy()
    expect(row.textContent).toContain('PDF toolkit')
    expect(row.querySelector('[data-market-badge="clawhub"]')).toBeTruthy()
    const install = [...row.querySelectorAll('button')].find(button => button.textContent === '安装')
    expect(install).toBeTruthy()
    // No card-grid metadata faces remain on the row.
    expect(row.textContent).not.toContain('安装量')
  })

  it('filters rows through the category pill row shared with the built-in section', async () => {
    stubFetch([])
    mount()
    await waitFor(() => expect(document.querySelector('[data-market-card="pdf"]')).toBeTruthy())
    const pills = document.querySelector('[data-market-categories]') as HTMLElement
    expect(pills.textContent).toContain('全部')
    expect(pills.textContent).toContain('文档写作')
    fireEvent.click(screen.getByRole('button', { name: /文档写作/ }))
    await waitFor(() => expect(document.querySelector('[data-market-card="pdf"]')).toBeNull())
    expect(document.querySelector('[data-market-card="docx"]')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    await waitFor(() => expect(document.querySelector('[data-market-card="pdf"]')).toBeTruthy())
  })

  it('keeps an explicit same-shape status row for the needs-auth source', async () => {
    stubFetch([])
    mount()
    await waitFor(() => expect(document.querySelector('[data-market-card="pdf"]')).toBeTruthy())
    const rows = document.querySelector('[data-market-source-rows]') as HTMLElement
    const status = rows.querySelector('[data-market-source="skills-sh"][data-market-state="needs-auth"]') as HTMLElement
    expect(status.tagName).toBe('LI')
    expect(status.textContent).toContain('skills.sh')
    expect(status.textContent).toContain('未配置 Vercel OIDC token，未启用')
    expect(status.getAttribute('title')).toBe('Vercel OIDC token not configured')
  })

  it('installs only after the confirmation dialog, with confirmed=true', async () => {
    const bodies: Record<string, unknown>[] = []
    stubFetch(bodies)
    mount()
    await waitFor(() => expect(document.querySelector('[data-market-card="pdf"]')).toBeTruthy())
    fireEvent.click(document.querySelector('[data-market-card="pdf"] button') as HTMLElement)
    // The dialog carries the source badge and the risk notice before any post.
    await waitFor(() => expect(document.querySelector('[data-market-confirm-dialog]')).toBeTruthy())
    expect(document.querySelector('[data-market-confirm-dialog]')?.textContent).toContain('第三方公开内容')
    expect(bodies).toHaveLength(0)
    fireEvent.click(screen.getByText('确认安装'))
    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual({ source: 'clawhub', id: 'awspace/pdf', confirmed: true })
    await waitFor(() => expect(screen.getByText('已安装到用户技能目录。')).toBeTruthy())
  })

  it('cancel posts nothing and a suspicious entry warns in the dialog', async () => {
    const bodies: Record<string, unknown>[] = []
    stubFetch(bodies)
    mount()
    await waitFor(() => expect(document.querySelector('[data-market-card="docx"]')).toBeTruthy())
    fireEvent.click(document.querySelector('[data-market-card="docx"] button') as HTMLElement)
    await waitFor(() => expect(document.querySelector('[data-market-confirm-dialog]')).toBeTruthy())
    expect(document.querySelector('[data-market-confirm-dialog]')?.textContent).toContain('来源标记该技能可疑')
    fireEvent.click(screen.getByText('取消'))
    await waitFor(() => expect(document.querySelector('[data-market-confirm-dialog]')).toBeNull())
    expect(bodies).toHaveLength(0)
  })
})
