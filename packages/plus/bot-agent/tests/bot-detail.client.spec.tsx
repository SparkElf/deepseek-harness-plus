// @vitest-environment jsdom
/**
 * BotDetail self-profile card: the read-only rows, the empty state, and the
 * edit toggle whose fields ride the existing save draft.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BotDetail, type BotDetailProps } from '../src/client/BotDetail.tsx'
import { zh } from '../src/client/locales.ts'
import type { BotSelfProfileWire, BotWire } from '../src/api.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const t = (key: keyof typeof zh): string => zh[key]

const EMPTY: BotSelfProfileWire = { address: '', replyStyle: '', verbosity: '', taboos: '', habits: '', notes: '' }

const bot = (selfProfile: BotSelfProfileWire): BotWire => ({
  id: 'bot-super', name: '超级助手', avatar: 'super',
  preset: { identity: 'I', duties: '', workStyle: '', replyStyle: '' },
  selfProfile, retrievalSummary: '', summary: '', kbScope: { mode: 'all', paths: [] },
  skillPolicy: { mode: 'all', list: [] }, toolPolicy: { mode: 'all', list: [] },
  createdAt: 0, builtin: true,
})

function props(over: Partial<BotDetailProps> = {}): BotDetailProps {
  // The scope card's universe read stays offline; its failure state is not under test here.
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
  return {
    bot: bot(EMPTY), t, saving: false,
    onSave: vi.fn(), onDelete: vi.fn(), onStartSession: vi.fn(), onBack: vi.fn(),
    ...over,
  }
}

describe('BotDetail self-profile card', () => {
  it('shows the empty state when no field is set', () => {
    render(<BotDetail {...props()} />)
    expect(screen.getByText(zh.selfProfileSection)).toBeTruthy()
    expect(screen.getByText(zh.selfProfileEmpty)).toBeTruthy()
  })

  it('renders the set fields as read-only rows and hides the unset ones', () => {
    render(<BotDetail {...props({ bot: bot({ ...EMPTY, address: '老板', taboos: '不谈政治' }) })} />)
    const card = document.querySelector('[data-self-profile]')!
    expect(card.textContent).toContain('老板')
    expect(card.textContent).toContain('不谈政治')
    expect(card.textContent).not.toContain(zh.selfProfileVerbosity)
    expect(screen.queryByText(zh.selfProfileEmpty)).toBeNull()
  })

  it('edits the profile through the toggle and submits it with the save draft', () => {
    const onSave = vi.fn()
    render(<BotDetail {...props({ bot: bot(EMPTY), onSave })} />)
    fireEvent.click(screen.getByRole('button', { name: zh.selfProfileEdit }))
    const address = screen.getByLabelText(zh.selfProfileAddress)
    fireEvent.change(address, { target: { value: '李老师' } })
    fireEvent.click(screen.getByRole('button', { name: zh.selfProfileDone }))
    expect(document.querySelector('[data-self-profile]')!.textContent).toContain('李老师')
    fireEvent.click(screen.getByRole('button', { name: zh.save }))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      selfProfile: { ...EMPTY, address: '李老师' },
    }))
  })
})
