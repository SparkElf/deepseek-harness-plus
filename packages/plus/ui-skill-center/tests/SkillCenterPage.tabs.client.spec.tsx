// @vitest-environment jsdom
/**
 * The page's three top-level tabs: bundled skills under 内置, every local,
 * project, shared, or submitted skill under 个人, and the contributed plaza
 * under 技能广场. Connectors live on the official Plugins/Connectors pages, not
 * here.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SkillCenterPage } from '../src/client/SkillCenterPage.tsx'
import { zh } from '../src/client/locales.ts'
import type { SkillEntry } from '../src/client/api.ts'

const bundled: SkillEntry = {
  name: 'bundled-alpha', description: 'Bundled A', level: 'bundled', modelInvocable: true, userInvocable: true,
}
const personal = [
  { name: 'user-alpha', description: 'User A', level: 'user-dsh', modelInvocable: true, userInvocable: true },
  { name: 'project-beta', description: 'Project B', level: 'project-dsh', modelInvocable: true, userInvocable: true },
] satisfies SkillEntry[]

const original = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = original
  vi.restoreAllMocks()
})

function stubFetch(): void {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/dsh-skill-center/list')) {
      return new Response(JSON.stringify({
        cwd: '/ws', projectRoots: ['/ws'], complete: true,
        groups: [
          { key: 'bundled', title: '系统内置', skills: [bundled] },
          { key: 'user-dsh', title: '用户 ~/.dsh/skills', skills: [personal[0]] },
          { key: 'project-dsh', title: '项目 .dsh/skills', skills: [personal[1]] },
        ],
      }), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/translation-progress')) return new Response('{}', { status: 200 })
    if (url.includes('/integrations/dataops/review-context')) return new Response('{}', { status: 200 })
    if (url.includes('/integrations/dataops/skill-plaza')) return new Response(JSON.stringify({ skills: [] }), { status: 200 })
    return new Response('{}', { status: 200 })
  }) as unknown as typeof fetch
}

function mount(overrides: Partial<ComponentProps<typeof SkillCenterPage>> = {}): void {
  const t = (key: keyof typeof zh): string => zh[key]
  const props = {
    t,
    renderSlot: (key: string, _owner: unknown, opts?: { fallback?: React.ReactNode }) =>
      key === 'skill-center.section' ? <div data-plaza-contribution /> : opts?.fallback ?? null,
    useWorkspaces: () => [{ path: '/ws', sessionIds: ['s1'] }],
    reportDeleteFailure: vi.fn(),
    ...overrides,
  } as unknown as ComponentProps<typeof SkillCenterPage>
  render(<SkillCenterPage {...props} />)
}

describe('group headers', () => {
  it('show reader-facing source names with their discovery root path hint', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(document.querySelector('[data-skill-name="bundled-alpha"]')).not.toBeNull())
    const builtinHeaders = [...document.querySelectorAll('[class*="groupTitle"]')].map(node => node.textContent ?? '')
    expect(builtinHeaders.some(text => text.startsWith('系统内置'))).toBe(true)
    fireEvent.click(document.querySelector('[data-tab="personal"]') as HTMLElement)
    await waitFor(() => expect(document.querySelector('[data-skill-name="user-alpha"]')).not.toBeNull())
    const personalHeaders = [...document.querySelectorAll('[class*="groupTitle"]')].map(node => node.textContent ?? '')
    expect(personalHeaders.some(text => text.startsWith('个人'))).toBe(true)
    expect(personalHeaders.some(text => text.startsWith('项目'))).toBe(true)
    // The source name stays first and the discovery root path is shown beside it
    // so two user roots (and the two project roots) stay distinguishable.
    expect(personalHeaders.some(text => text.includes('~/.dsh/skills'))).toBe(true)
    expect(personalHeaders.some(text => text.includes('.dsh/skills'))).toBe(true)
  })
})

function tab(label: string): HTMLButtonElement {
  const match = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    .find(candidate => candidate.textContent?.startsWith(label))
  if (match === undefined) throw new Error('tab not found: ' + label)
  return match
}

describe('skill center tabs', () => {
  it('opens on 内置 and classifies bundled skills apart from personal ones', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(screen.getAllByText('bundled-alpha').length).toBeGreaterThan(0))
    expect([...document.querySelectorAll('[role="tab"]')].map(node => node.textContent?.replace(/\d+$/u, ''))).toEqual([
      '内置', '个人', '技能广场',
    ])
    expect(tab('内置').getAttribute('aria-selected')).toBe('true')
    expect(document.querySelector('[data-skill-name="bundled-alpha"]')).not.toBeNull()
    expect(document.querySelector('[data-skill-name="user-alpha"]')).toBeNull()
    expect(document.querySelector('[data-skill-name="project-beta"]')).toBeNull()
  })

  it('moves every non-bundled group to 个人', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(screen.getAllByText('bundled-alpha').length).toBeGreaterThan(0))
    fireEvent.click(tab('个人'))
    expect(tab('个人').getAttribute('aria-selected')).toBe('true')
    expect(document.querySelector('[data-skill-name="bundled-alpha"]')).toBeNull()
    expect(document.querySelector('[data-skill-name="user-alpha"]')).not.toBeNull()
    expect(document.querySelector('[data-skill-name="project-beta"]')).not.toBeNull()
  })

  it('renders the contributed plaza only inside 技能广场', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(screen.getAllByText('bundled-alpha').length).toBeGreaterThan(0))
    expect(document.querySelector('[data-plaza-contribution]')).toBeNull()
    fireEvent.click(tab('技能广场'))
    expect(document.querySelector('[data-tab-panel="plaza"] [data-plaza-contribution]')).not.toBeNull()
  })

  it('searches skills in the active tab', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(screen.getAllByText('bundled-alpha').length).toBeGreaterThan(0))
    const search = screen.getByRole('searchbox')
    expect(search.getAttribute('placeholder')).toBe('搜索技能…')
    fireEvent.change(search, { target: { value: 'nothing' } })
    expect(await screen.findByText('无匹配技能')).toBeTruthy()
  })
})
