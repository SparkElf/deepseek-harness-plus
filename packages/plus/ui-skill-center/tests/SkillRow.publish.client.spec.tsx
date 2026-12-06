// @vitest-environment jsdom
/**
 * Row plaza actions follow the source level: a bundled row keeps the model
 * invocation switch but never offers the publish CTA or the overflow unshare
 * entry, even when a legacy plaza record exists; user, project and custom rows
 * keep publish/resubmit inline and unshare in the overflow menu.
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
}

function mount(skill: SkillEntry, share: PlazaShare): Handlers {
  const handlers: Handlers = {
    onToggle: vi.fn<(skill: SkillEntry, enabled: boolean) => void>(),
    onShare: vi.fn<(skill: SkillEntry) => void>(),
    onUnshare: vi.fn<(skill: SkillEntry, id: number) => void>(),
  }
  render(
    <SkillRow
      skill={skill}
      category="general"
      groupKey="user-dsh"
      t={t}
      share={share}
      shareBusy={false}
      shareDisabled={false}
      onToggle={handlers.onToggle}
      onDelete={vi.fn()}
      onShare={handlers.onShare}
      onUnshare={handlers.onUnshare}
      onOpenDetail={vi.fn()}
    />,
  )
  return handlers
}

const cta = (): HTMLButtonElement | undefined =>
  [...document.querySelectorAll('button')].find(button => button.textContent === zh['plaza.share'] || button.textContent === zh['plaza.resubmit'])
const openMenu = (): void => { fireEvent.click(screen.getByRole('button', { name: zh['action.more'] })) }
const local: PlazaShare = { status: 'local', sharedByMe: false }
const mine: PlazaShare = { status: 'approved', sharedByMe: true, record: { id: 7, name: 'demo-skill' } }

describe('SkillRow bundled plaza gate', () => {
  it('keeps the switch and hides the publish CTA for a bundled local skill', () => {
    const handlers = mount({ ...base, level: 'bundled' }, local)
    expect(cta()).toBeUndefined()
    const toggle = document.querySelector('[class*="switch"]') as HTMLButtonElement
    expect(toggle).not.toBeNull()
    fireEvent.click(toggle)
    expect(handlers.onToggle).toHaveBeenCalledWith({ ...base, level: 'bundled' }, false)
  })

  it('hides unshare in the overflow menu even with a legacy shared record', () => {
    mount({ ...base, level: 'bundled' }, mine)
    expect(cta()).toBeUndefined()
    openMenu()
    expect(screen.queryByText(zh['plaza.unshare'])).toBeNull()
    expect(screen.getByText(zh['action.showDetail'])).toBeTruthy()
  })

  it('withholds resubmit and unshare for a bundled rejected record', () => {
    mount({ ...base, level: 'bundled' }, { status: 'rejected', sharedByMe: true, record: { id: 7, name: 'demo-skill' } })
    expect(cta()).toBeUndefined()
    openMenu()
    expect(screen.queryByText(zh['plaza.unshare'])).toBeNull()
  })
})

describe('SkillRow personal plaza actions', () => {
  it('offers publish inline and submits the row skill', () => {
    const handlers = mount(base, local)
    const button = cta()
    expect(button?.textContent).toBe(zh['plaza.share'])
    fireEvent.click(button as HTMLButtonElement)
    expect(handlers.onShare).toHaveBeenCalledWith(base)
  })

  it('swaps publish for the overflow unshare once shared by this workspace', () => {
    const handlers = mount(base, mine)
    expect(cta()).toBeUndefined()
    openMenu()
    fireEvent.click(screen.getByText(zh['plaza.unshare']))
    expect(handlers.onUnshare).toHaveBeenCalledWith(base, 7)
  })

  it('offers resubmit for a rejected share', () => {
    mount(base, { status: 'rejected', sharedByMe: true, record: { id: 7, name: 'demo-skill' } })
    expect(cta()?.textContent).toBe(zh['plaza.resubmit'])
  })

  it('keeps publish for project and custom roots', () => {
    for (const level of ['project-agents', 'custom']) {
      cleanup()
      mount({ ...base, level }, local)
      expect(cta()?.textContent, level).toBe(zh['plaza.share'])
    }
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
