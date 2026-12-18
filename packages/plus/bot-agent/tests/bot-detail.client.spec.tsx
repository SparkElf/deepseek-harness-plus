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
  selfProfile, summary: '', kbScope: { mode: 'all', paths: [] },
  skillPolicy: { mode: 'all', list: [] }, toolPolicy: { mode: 'all', list: [] },
  createdAt: 0, builtin: true, hidden: false,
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

describe('BotDetail memory policy', () => {
  const task = (id: string, name: string, builtin = true, description = '') => ({
    id, name, description, kind: 'perception' as const, dims: [1], types: [], prompt: 'p',
    enabled: true, builtin, createdAt: 0,
  })

  it('offers only local tasks as candidates, shows selected chips, and submits the bound ids', async () => {
    const onSave = vi.fn()
    const botWithPolicy: BotWire = {
      ...bot(EMPTY),
      memoryPolicy: { proactive: true, taskIds: ['task-a'] },
    }
    render(<BotDetail
      {...props({ bot: botWithPolicy, onSave, memoryTasks: [task('task-a', '任务甲'), task('task-b', '任务乙', false, '乙任务的一句话介绍')] })}
    />)
    const toggle = screen.getByRole('switch', { name: zh.proactiveToggle })
    expect((toggle as HTMLInputElement).checked).toBe(true)
    fireEvent.click(toggle)
    // The legacy bound built-in id renders as a removable chip, but is not a candidate.
    const picker = document.querySelector('[data-memory-task-picker]')!
    expect(picker.textContent).toContain('任务甲')
    expect(picker.textContent).toContain(zh.taskPolicySelectedCount.replace('{n}', '1'))
    const search = screen.getByPlaceholderText(zh.taskPolicySearchPlaceholder)
    fireEvent.click(search)
    const option = screen.getByRole('option', { name: /任务乙/ })
    expect(option.textContent).toContain('乙任务的一句话介绍')
    expect(screen.queryByRole('option', { name: /任务甲/ })).toBeNull()
    fireEvent.change(search, { target: { value: '任务乙' } })
    fireEvent.click(screen.getByRole('option', { name: /任务乙/ }))
    expect(picker.textContent).toContain(zh.taskPolicySelectedCount.replace('{n}', '2'))
    fireEvent.click(screen.getByText(zh.save))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      memoryPolicy: { proactive: false, taskIds: ['task-a', 'task-b'] },
    }))
  })

  it('filters candidates by search text and removes a selected tag', () => {
    const onSave = vi.fn()
    const botWithPolicy: BotWire = { ...bot(EMPTY), memoryPolicy: { proactive: true, taskIds: ['task-a'] } }
    render(<BotDetail
      {...props({ bot: botWithPolicy, onSave, memoryTasks: [task('task-a', '任务甲', false), task('task-b', '任务乙', false)] })}
    />)
    const search = screen.getByPlaceholderText(zh.taskPolicySearchPlaceholder)
    fireEvent.click(search)
    fireEvent.change(search, { target: { value: '任务乙' } })
    expect(screen.queryByRole('option', { name: /任务甲/ })).toBeNull()
    expect(screen.getByRole('option', { name: /任务乙/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: `${zh.taskPolicyRemove} 任务甲` }))
    expect(document.querySelector('[data-selected-task="task-a"]')).toBeNull()
    fireEvent.click(screen.getByText(zh.save))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      memoryPolicy: { proactive: true, taskIds: [] },
    }))
  })

  it('shows the empty policy hint when no memory task is offered', () => {
    render(<BotDetail {...props({ memoryTasks: [] })} />)
    expect(screen.getByText(zh.taskPolicyEmptyInstall)).toBeTruthy()
  })
})
