// @vitest-environment jsdom
/**
 * Row plaza actions follow the source level, and every secondary action lives
 * in the overflow menu: the row surface keeps only the switch and the menu
 * trigger. A bundled row never offers publish or unshare even with a legacy
 * plaza record, and its delete entry stays disabled with the built-in reason;
 * user, project and custom rows publish/resubmit and unshare from the menu,
 * and delete when they own a real file.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SkillRow } from '../src/client/SkillRow.tsx'
import type { SkillEntry } from '../src/client/api.ts'
import { zh } from '../src/client/locales.ts'
import type { PlazaShare } from '../src/client/plaza.ts'

const base: SkillEntry = {
  name: 'demo-skill',
  description: 'demo description',
  level: 'user-dsh',
  path: '/home/u/.dsh/skills/demo-skill/SKILL.md',
  modelInvocable: true,
  userInvocable: true,
}

const t = (key: keyof typeof zh): string => zh[key]

afterEach(cleanup)

/** The callbacks the row actions exercise, returned for assertion. */
interface Handlers {
  onToggle: Mock<(skill: SkillEntry, enabled: boolean) => void>
  onShare: Mock<(skill: SkillEntry) => void>
  onUnshare: Mock<(skill: SkillEntry, id: number) => void>
  onDelete: Mock<(skill: SkillEntry) => void>
}

function mount(skill: SkillEntry, share: PlazaShare, over: { shareBusy?: boolean; shareDisabled?: boolean } = {}): Handlers {
  const handlers: Handlers = {
    onToggle: vi.fn<(skill: SkillEntry, enabled: boolean) => void>(),
    onShare: vi.fn<(skill: SkillEntry) => void>(),
    onUnshare: vi.fn<(skill: SkillEntry, id: number) => void>(),
    onDelete: vi.fn<(skill: SkillEntry) => void>(),
  }
  render(
    <SkillRow
      skill={skill}
      category="general"
      groupKey="user-dsh"
      t={t}
      share={share}
      shareBusy={over.shareBusy ?? false}
      shareDisabled={over.shareDisabled ?? false}
      onToggle={handlers.onToggle}
      onDelete={handlers.onDelete}
      onShare={handlers.onShare}
      onUnshare={handlers.onUnshare}
      onOpenDetail={vi.fn()}
    />,
  )
  return handlers
}

/** Any publish/resubmit button anywhere in the document, including the open menu. */
const publishEntries = (): HTMLButtonElement[] =>
  [...document.querySelectorAll('button')].filter(button => button.textContent === zh['plaza.share'] || button.textContent === zh['plaza.resubmit'])
const openMenu = (): void => { fireEvent.click(screen.getByRole('button', { name: zh['action.more'] })) }
const local: PlazaShare = { status: 'local', sharedByMe: false }
const mine: PlazaShare = { status: 'approved', sharedByMe: true, record: { id: 7, name: 'demo-skill' } }

describe('SkillRow bundled plaza gate', () => {
  it('keeps the switch and offers no publish entry for a bundled local skill', () => {
    const handlers = mount({ ...base, level: 'bundled' }, local)
    expect(publishEntries()).toEqual([])
    openMenu()
    expect(publishEntries()).toEqual([])
    const toggle = document.querySelector('[class*="switch"]') as HTMLButtonElement
    expect(toggle).not.toBeNull()
    fireEvent.click(toggle)
    expect(handlers.onToggle).toHaveBeenCalledWith({ ...base, level: 'bundled' }, false)
  })

  it('hides unshare in the overflow menu even with a legacy shared record', () => {
    mount({ ...base, level: 'bundled' }, mine)
    openMenu()
    expect(screen.queryByText(zh['plaza.unshare'])).toBeNull()
    expect(screen.getByText(zh['action.showDetail'])).toBeTruthy()
  })

  it('withholds resubmit and unshare for a bundled rejected record', () => {
    mount({ ...base, level: 'bundled' }, { status: 'rejected', sharedByMe: true, record: { id: 7, name: 'demo-skill' } })
    openMenu()
    expect(publishEntries()).toEqual([])
    expect(screen.queryByText(zh['plaza.unshare'])).toBeNull()
  })

  it('disables delete with the built-in reason and never activates it', () => {
    const handlers = mount({ ...base, level: 'bundled' }, local)
    openMenu()
    const item = screen.getByText(zh['action.delete']).closest('button') as HTMLButtonElement
    expect(item.getAttribute('aria-disabled')).toBe('true')
    const reasonId = item.getAttribute('aria-describedby')
    expect(reasonId).not.toBeNull()
    expect(document.getElementById(reasonId as string)?.textContent).toBe(zh['delete.builtinBlocked'])
    fireEvent.click(item)
    expect(handlers.onDelete).not.toHaveBeenCalled()
  })
})

describe('SkillRow personal plaza actions', () => {
  it('keeps publish out of the row surface and offers it in the menu', () => {
    const handlers = mount(base, local)
    expect(publishEntries()).toEqual([])
    openMenu()
    const entry = publishEntries()[0]
    expect(entry?.textContent).toBe(zh['plaza.share'])
    fireEvent.click(entry as HTMLButtonElement)
    expect(handlers.onShare).toHaveBeenCalledWith(base)
    // Selecting closes the menu.
    expect(screen.queryByText(zh['action.showDetail'])).toBeNull()
  })

  it('swaps publish for the overflow unshare once shared by this workspace', () => {
    const handlers = mount(base, mine)
    openMenu()
    expect(publishEntries()).toEqual([])
    fireEvent.click(screen.getByText(zh['plaza.unshare']))
    expect(handlers.onUnshare).toHaveBeenCalledWith(base, 7)
  })

  it('offers resubmit for a rejected share', () => {
    mount(base, { status: 'rejected', sharedByMe: true, record: { id: 7, name: 'demo-skill' } })
    openMenu()
    expect(publishEntries()[0]?.textContent).toBe(zh['plaza.resubmit'])
  })

  it('keeps publish for project and custom roots', () => {
    for (const level of ['project-agents', 'custom']) {
      cleanup()
      mount({ ...base, level }, local)
      openMenu()
      expect(publishEntries()[0]?.textContent, level).toBe(zh['plaza.share'])
    }
  })

  it('disables the publish entry while a share is busy or the plaza is unavailable', () => {
    mount(base, local, { shareBusy: true })
    openMenu()
    expect(publishEntries()[0]?.hasAttribute('disabled')).toBe(true)
    cleanup()
    mount(base, local, { shareDisabled: true })
    openMenu()
    expect(publishEntries()[0]?.hasAttribute('disabled')).toBe(true)
  })
})

describe('SkillRow delete gate', () => {
  it('offers an enabled danger delete for a skill that owns its file', () => {
    const handlers = mount(base, local)
    openMenu()
    const item = screen.getByText(zh['action.delete']).closest('button') as HTMLButtonElement
    expect(item.hasAttribute('disabled')).toBe(false)
    expect(item.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(item)
    expect(handlers.onDelete).toHaveBeenCalledWith(base)
  })

  it('withholds delete for a symlinked skill', () => {
    mount({ ...base, linked: true }, local)
    openMenu()
    expect(screen.queryByText(zh['action.delete'])).toBeNull()
  })

  it('withholds delete for a listed skill without a file path', () => {
    const { path: _path, ...pathless } = base
    mount(pathless, local)
    openMenu()
    expect(screen.queryByText(zh['action.delete'])).toBeNull()
  })
})

describe('SkillRow shared badge', () => {
  const badge = (): Element | null => document.querySelector('[data-plaza-shared]')

  it('shows 已共享 only for an approved eligible row', () => {
    mount(base, mine)
    expect(badge()?.textContent).toBe(zh['plaza.sharedTag'])
  })

  it('carries no badge for local, pending or rejected eligible rows', () => {
    const shares: PlazaShare[] = [
      local,
      { status: 'pending', sharedByMe: true, record: { id: 7, name: 'demo-skill' } },
      { status: 'rejected', sharedByMe: true, record: { id: 7, name: 'demo-skill' } },
    ]
    for (const share of shares) {
      cleanup()
      mount(base, share)
      expect(badge()).toBeNull()
      expect(screen.queryByText('未共享')).toBeNull()
    }
  })

  it('carries no badge for bundled rows even with a legacy approved record', () => {
    mount({ ...base, level: 'bundled' }, mine)
    expect(badge()).toBeNull()
  })
})