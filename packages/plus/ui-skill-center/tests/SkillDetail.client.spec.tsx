// @vitest-environment jsdom
/**
 * Skill detail two-column contract: the package file tree switches the left
 * preview between SKILL.md and reference files; the right column carries one
 * action row — the enable/disable toggle plus, for non-bundled skills, the share
 * action — above the compact facts card, with no installation method section.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SkillDetail } from '../src/client/SkillDetail.tsx'
import { SkillApi, type SkillEntry } from '../src/client/api.ts'
import { zh } from '../src/client/locales.ts'
import type { PlazaShare } from '../src/client/plaza.ts'

const skill: SkillEntry = {
  name: 'demo-skill',
  description: 'demo description',
  level: 'user-dsh',
  path: '/home/u/.dsh/skills/demo-skill/SKILL.md',
  modelInvocable: true,
  userInvocable: true,
}

const filesPayload = {
  name: 'demo-skill',
  root: 'dir',
  main: 'SKILL.md',
  files: [
    { path: 'SKILL.md', size: 40 },
    { path: '_meta.json', size: 12 },
    { path: 'references/summarize.md', size: 30 },
    { path: 'references/prompt.md', size: 20 },
  ],
  truncated: false,
}

const original = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = original
  vi.restoreAllMocks()
})

function stubFetch(): void {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/dsh-skill-center/files')) {
      return new Response(JSON.stringify(filesPayload), { status: 200 })
    }
    if (url.includes('/api/dsh-skill-center/file')) {
      const file = new URL(url).searchParams.get('file') ?? ''
      const content = file === 'SKILL.md' ? '# demo\nthe skill body'
        : file === 'references/summarize.md' ? '# summarize\nreference body'
          : 'raw ' + file
      return new Response(JSON.stringify({ name: 'demo-skill', file, content, truncated: false, binary: false }), { status: 200 })
    }
    return new Response('{}', { status: 200 })
  }) as unknown as typeof fetch
}

const t = (key: keyof typeof zh, params?: Record<string, unknown>): string =>
  zh[key].replace(/\{(\w+)\}/g, (match, name: string) => params !== undefined && name in params ? String(params[name]) : match)

/** The callbacks the action row exercises, returned for assertion. */
interface Handlers {
  onToggle: Mock<(skill: SkillEntry, enabled: boolean) => void>
  onShare: Mock<(skill: SkillEntry) => void>
  onUnshare: Mock<(skill: SkillEntry, id: number) => void>
}

function mount(overrides: { skill?: SkillEntry; share?: PlazaShare; shareDisabled?: boolean } = {}): Handlers {
  const handlers: Handlers = {
    onToggle: vi.fn<(skill: SkillEntry, enabled: boolean) => void>(),
    onShare: vi.fn<(skill: SkillEntry) => void>(),
    onUnshare: vi.fn<(skill: SkillEntry, id: number) => void>(),
  }
  render(
    <SkillDetail
      skill={overrides.skill ?? skill}
      category="coding"
      api={new SkillApi()}
      cwd="/ws"
      t={t}
      share={overrides.share ?? { status: 'local', sharedByMe: false }}
      shareBusy={false}
      shareDisabled={overrides.shareDisabled ?? false}
      onBack={vi.fn()}
      onToggle={handlers.onToggle}
      onShare={handlers.onShare}
      onUnshare={handlers.onUnshare}
    />,
  )
  return handlers
}

const treeRow = (path: string): HTMLElement => document.querySelector(`[data-tree-path="${path}"]`) as HTMLElement
const actionRow = (): HTMLElement => document.querySelector('aside [class*="sideActionRow"]') as HTMLElement
const rowButtons = (): HTMLButtonElement[] => [...actionRow().querySelectorAll('button')]
const rowTexts = (): (string | null)[] => rowButtons().map(button => button.textContent)

describe('SkillDetail file tree and preview', () => {
  it('previews SKILL.md by default and lists the package tree', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    expect(treeRow('SKILL.md')).toBeTruthy()
    expect(treeRow('_meta.json')).toBeTruthy()
    expect(treeRow('references')).toBeTruthy()
    expect(treeRow('references/summarize.md')).toBeTruthy()
    expect(await screen.findByText('the skill body')).toBeTruthy()
    expect(document.querySelector('[class*=previewName]')?.textContent).toBe('SKILL.md')
  })

  it('switches the preview to a reference file and back to SKILL.md', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(treeRow('references/summarize.md')).toBeTruthy())
    fireEvent.click(treeRow('references/summarize.md'))
    expect(await screen.findByText('reference body')).toBeTruthy()
    expect(document.querySelector('[class*=previewName]')?.textContent).toBe('references/summarize.md')
    const calls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.map(call => String(call[0]))
    expect(calls.some(url => url.includes('/file?') && url.includes('file=references%2Fsummarize.md'))).toBe(true)
    fireEvent.click(treeRow('SKILL.md'))
    expect(await screen.findByText('the skill body')).toBeTruthy()
  })

  it('folds a folder and unfolds it again', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(treeRow('references/summarize.md')).toBeTruthy())
    fireEvent.click(treeRow('references'))
    expect(treeRow('references/summarize.md')).toBeNull()
    fireEvent.click(treeRow('references'))
    expect(treeRow('references/summarize.md')).toBeTruthy()
  })

  it('renders the package tree inside its own scroll container', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    const scroll = document.querySelector('[class*="treeScroll"]') as HTMLElement
    expect(scroll).toBeTruthy()
    expect(scroll.contains(screen.getByRole('tree'))).toBe(true)
    expect(scroll.closest('[class*="sideTreeCard"]')).toBeTruthy()
  })
})

describe('SkillDetail header subtitle', () => {
  it('prefers the frontmatter summary over the routing description', async () => {
    stubFetch()
    mount({ skill: { ...skill, summary: '详情一句话简介', i18n: { title: '演示', description: '中文描述' } } })
    expect(screen.getByText('详情一句话简介')).toBeTruthy()
    expect(screen.queryByText('demo description')).toBeNull()
  })

  it('falls back to the routing description when the skill declares no summary', async () => {
    stubFetch()
    mount({ skill: { ...skill, i18n: { title: '演示', description: '中文描述' } } })
    expect(screen.getByText('demo description')).toBeTruthy()
  })
})

describe('SkillDetail action row', () => {
  it('gives a non-bundled skill the enable toggle and publish in one row, without a switch', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    expect(rowTexts()).toEqual(['停用技能', '上架'])
    expect(document.querySelector('aside [class*="switch"]')).toBeNull()
  })

  it('shows the pressed disable action for an enabled skill and toggles it off', async () => {
    stubFetch()
    const handlers = mount()
    const button = await screen.findByRole('button', { name: '停用技能' })
    expect(button.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(button)
    expect(handlers.onToggle).toHaveBeenCalledWith(skill, false)
  })

  it('shows the enable action for a disabled skill and toggles it on', async () => {
    stubFetch()
    const disabled = { ...skill, modelInvocable: false }
    const handlers = mount({ skill: disabled })
    const button = await screen.findByRole('button', { name: '启用技能' })
    expect(button.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(button)
    expect(handlers.onToggle).toHaveBeenCalledWith(disabled, true)
  })

  it('gives a bundled skill only the enable action', async () => {
    stubFetch()
    mount({ skill: { ...skill, level: 'bundled' } })
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    expect(rowTexts()).toEqual(['停用技能'])
    expect(screen.queryByRole('button', { name: '上架' })).toBeNull()
  })

  it('keeps a bundled skill with a legacy plaza record on the enable action only', async () => {
    stubFetch()
    mount({
      skill: { ...skill, level: 'bundled' },
      share: { status: 'approved', sharedByMe: true, record: { id: 7, name: 'demo-skill' } },
    })
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    expect(rowTexts()).toEqual(['停用技能'])
    expect(screen.queryByRole('button', { name: '取消共享' })).toBeNull()
  })

  it('swaps publish for unshare once the skill is shared by this workspace', async () => {
    stubFetch()
    const handlers = mount({ share: { status: 'approved', sharedByMe: true, record: { id: 7, name: 'demo-skill' } } })
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    expect(rowTexts()).toEqual(['停用技能', '取消共享'])
    fireEvent.click(screen.getByRole('button', { name: '取消共享' }))
    expect(handlers.onUnshare).toHaveBeenCalledWith(skill, 7)
  })

  it('offers resubmit for a rejected share', async () => {
    stubFetch()
    const handlers = mount({ share: { status: 'rejected', sharedByMe: true, record: { id: 7, name: 'demo-skill' } } })
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    expect(rowTexts()).toEqual(['停用技能', '重新提交'])
    fireEvent.click(screen.getByRole('button', { name: '重新提交' }))
    expect(handlers.onShare).toHaveBeenCalledWith(skill)
  })

  it('keeps publish disabled while the plaza bridge is unavailable', async () => {
    stubFetch()
    mount({ shareDisabled: true })
    const button = await screen.findByRole('button', { name: '上架' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
  })
})

describe('SkillDetail facts placement', () => {
  it('keeps the facts card in the action sidebar and drops the installation method', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    const side = document.querySelector('aside') as HTMLElement
    expect(side.textContent).toContain('分类')
    expect(side.textContent).toContain('来源')
    expect(side.textContent).toContain('个人')
    expect(side.textContent).not.toContain('位置')
    expect(side.textContent).not.toContain('提供方')
    expect(side.textContent).not.toContain('user-dsh')
    expect(side.textContent).not.toContain('/home/u/.dsh/skills')
    const main = document.querySelector('[class*="detailMain"]') as HTMLElement
    expect(main.textContent).not.toContain('分类')
    expect(screen.queryByText('安装方式')).toBeNull()
    expect(screen.queryByRole('tab', { name: '我是人类' })).toBeNull()
    expect(screen.queryByRole('button', { name: '复制提示词' })).toBeNull()
  })
})

describe('SkillDetail shared badge', () => {
  it('shows 已共享 only for an approved eligible skill', async () => {
    stubFetch()
    mount({ share: { status: 'approved', sharedByMe: true, record: { id: 7, name: 'demo-skill' } } })
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    expect(document.querySelector('[data-plaza-shared]')?.textContent).toBe('已共享')
  })

  it('carries no badge for a local eligible skill', async () => {
    stubFetch()
    mount()
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    expect(document.querySelector('[data-plaza-shared]')).toBeNull()
    expect(screen.queryByText('未共享')).toBeNull()
  })

  it('carries no badge for a bundled skill with a legacy approved record', async () => {
    stubFetch()
    mount({
      skill: { ...skill, level: 'bundled' },
      share: { status: 'approved', sharedByMe: true, record: { id: 7, name: 'demo-skill' } },
    })
    await waitFor(() => expect(screen.getByRole('tree')).toBeTruthy())
    expect(document.querySelector('[data-plaza-shared]')).toBeNull()
  })
})
