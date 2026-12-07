// @vitest-environment jsdom
/**
 * Local skill cards render the plaza's review state through actions and one
 * badge: only an approved share shows 已共享; local/pending/rejected carry no
 * badge (rejected keeps its review note and the menu's 重新提交). A 503 shows
 * the not-ready banner and disables the menu's publish entry rather than
 * inventing a status.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SkillCenterPage } from '../src/client/SkillCenterPage.tsx'
import { zh } from '../src/client/locales.ts'
import type { SkillEntry } from '../src/client/api.ts'

const skills: SkillEntry[] = [
  { name: 'alpha', description: 'A', level: 'user-dsh', modelInvocable: true, userInvocable: true },
  { name: 'beta', description: 'B', level: 'user-dsh', modelInvocable: true, userInvocable: true },
  { name: 'gamma', description: 'C', level: 'user-dsh', modelInvocable: true, userInvocable: true },
  { name: 'delta', description: 'D', level: 'user-dsh', modelInvocable: true, userInvocable: true },
]

const plazaRows = [
  { id: 1, name: 'alpha', reviewStatus: 'approved', sharedByMe: true },
  { id: 2, name: 'beta', reviewStatus: 'pending', sharedByMe: true },
  { id: 3, name: 'gamma', reviewStatus: 'rejected', sharedByMe: true, reviewNote: '需要示例' },
]

const original = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = original
  vi.restoreAllMocks()
})

function stubFetch(plazaStatus = 200): void {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/dsh-skill-center/list')) {
      return new Response(JSON.stringify({
        cwd: '/ws', projectRoots: ['/ws'], complete: true,
        groups: [{ key: 'user-dsh', title: '用户 ~/.dsh/skills', skills }],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (url.includes('/api/dsh-skill-center/translation-progress')) return new Response('{}', { status: 200 })
    if (url.includes('/integrations/dataops/skill-plaza')) {
      return new Response(JSON.stringify(plazaStatus === 503 ? { error: 'not active' } : { skills: plazaRows }), { status: plazaStatus })
    }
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
  render(
    <SkillCenterPage {...props} />,
  )
  // The page opens on 内置; the local cards under test live in 个人.
  fireEvent.click(document.querySelector('[data-tab="personal"]') as HTMLElement)
}

describe('SkillCenterPage plaza cards', () => {
  it('shows local/pending/approved/rejected with the right actions', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(screen.getAllByText('alpha').length).toBeGreaterThan(0))
    const card = (name: string) => document.querySelector(`[data-skill-name="${name}"]`) as HTMLElement
    expect(card('alpha').dataset.plazaStatus).toBe('approved')
    expect(card('alpha').querySelector('[data-plaza-shared]')?.textContent).toBe('已共享')
    expect(card('alpha').textContent).not.toContain('已上架')
    // Unshare is an overflow-menu action on an installed row, not inline copy.
    fireEvent.click(card('alpha').querySelector('[aria-label="更多操作"]') as HTMLElement)
    expect(await screen.findByText('取消共享')).toBeTruthy()
    fireEvent.click(document.body)
    // Only an approved share carries a badge; pending/rejected/local carry none.
    expect(card('beta').dataset.plazaStatus).toBe('pending')
    expect(card('beta').querySelector('[data-plaza-shared]')).toBeNull()
    expect(card('beta').textContent).not.toContain('待审核')
    expect(card('gamma').dataset.plazaStatus).toBe('rejected')
    expect(card('gamma').querySelector('[data-plaza-shared]')).toBeNull()
    expect(card('gamma').textContent).not.toContain('已驳回')
    expect(card('gamma').textContent).toContain('需要示例')
    expect(card('delta').dataset.plazaStatus).toBe('local')
    expect(card('delta').textContent).not.toContain('未共享')
    // Resubmit and publish are overflow-menu entries, not inline row copy.
    expect(card('gamma').textContent).not.toContain('重新提交')
    expect(card('delta').textContent).not.toContain('上架')
    fireEvent.click(card('gamma').querySelector('[aria-label="更多操作"]') as HTMLElement)
    expect(await screen.findByText('重新提交')).toBeTruthy()
    fireEvent.click(document.body)
    fireEvent.click(card('delta').querySelector('[aria-label="更多操作"]') as HTMLElement)
    expect(await screen.findByText('上架')).toBeTruthy()
  })

  it('disables publishing and shows the not-ready banner on 503', async () => {
    stubFetch(503)
    mount()
    await waitFor(() => expect(screen.getByText(/共享服务未就绪/)).toBeTruthy())
    expect(document.querySelectorAll('[data-skill-name][data-plaza-status="local"]').length).toBe(4)
    const delta = document.querySelector('[data-skill-name="delta"]') as HTMLElement
    fireEvent.click(delta.querySelector('[aria-label="更多操作"]') as HTMLElement)
    const share = (await screen.findByText('上架')).closest('button') as HTMLButtonElement
    expect(share.hasAttribute('disabled')).toBe(true)
  })
})
