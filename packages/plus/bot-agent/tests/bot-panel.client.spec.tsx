// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BotPanel, type BotPanelProps } from '../src/client/BotPanel.tsx'
import type { BotState } from '../src/client/store.ts'
import { zh } from '../src/client/locales.ts'
import type { BotWire } from '../src/api.ts'
import buttonCss from '@deepseek-ai/dsh-client-ui-primitives/src/client/Button.module.css'

afterEach(cleanup)

const t = (key: keyof typeof zh): string => zh[key]

const bot = (id: string, name: string, over: Partial<BotWire> = {}): BotWire => ({
  id, name, avatar: 'super', preset: { identity: '', duties: 'Duty ' + name, workStyle: '', replyStyle: '' },
  summary: '', kbScope: { mode: 'all', paths: [] }, skillPolicy: { mode: 'all', list: [] },
  toolPolicy: { mode: 'all', list: [] }, selfProfile: { address: '', replyStyle: '', verbosity: '', taboos: '', habits: '', notes: '' }, createdAt: 0, builtin: false, hidden: false, ...over,
})

function props(state: BotState, over: Partial<BotPanelProps> = {}): BotPanelProps {
  return {
    t,
    useStore: (selector: (state: BotState) => unknown) => selector(state),
    actions: { select: vi.fn(), setBots: vi.fn(), setLoading: vi.fn(), setError: vi.fn(), setView: vi.fn() },
    refresh: vi.fn(async () => {}),
    createBot: vi.fn(async () => bot('bot-new', 'New')),
    updateBot: vi.fn(async () => bot('bot-x', 'X')),
    removeBot: vi.fn(async () => {}),
    startSession: vi.fn(),
    resolveText: (text: { zh: string }) => text.zh,
    addTemplate: vi.fn(async () => bot('bot-tpl', 'Tpl')),
    ...over,
  } as unknown as BotPanelProps
}

const ready = (bots: BotWire[], selectedId: string | null = null): BotState => ({ bots, status: 'ready', error: null, selectedId, view: 'mine' })

describe('bot management page', () => {
  it('loads the bot list on mount and renders a card per bot', () => {
    const refresh = vi.fn(async () => {})
    render(<BotPanel {...props(ready([bot('bot-x', 'Helper'), bot('bot-super', '超级助手', { builtin: true })]), { refresh })} />)
    expect(refresh).toHaveBeenCalled()
    expect(screen.getByText('Helper')).toBeTruthy()
    expect(screen.getByText('超级助手')).toBeTruthy()
    expect(screen.getByText(zh.builtin)).toBeTruthy()
  })

  it('selects a bot when its card is clicked', () => {
    const select = vi.fn()
    const base = props(ready([bot('bot-x', 'Helper')]))
    render(<BotPanel {...base} actions={{ ...base.actions, select }} />)
    fireEvent.click(screen.getByText('Helper'))
    expect(select).toHaveBeenCalledWith('bot-x')
  })

  it('hides hidden bots (the proactive resident) from the management list', () => {
    render(<BotPanel {...props(ready([
      bot('bot-x', 'Helper'),
      bot('bot-proactive-resident', '超级助手后台', { builtin: true, hidden: true }),
    ]))} />)
    expect(screen.getByText('Helper')).toBeTruthy()
    expect(screen.queryByText('超级助手后台')).toBeNull()
  })

  it('opens the new-bot form from the create button', () => {
    const select = vi.fn()
    const base = props(ready([]))
    render(<BotPanel {...base} actions={{ ...base.actions, select }} />)
    fireEvent.click(screen.getByText(zh.create))
    expect(select).toHaveBeenCalledWith('__new__')
  })

  it('shows the detail form for the selected bot', () => {
    render(<BotPanel {...props(ready([bot('bot-x', 'Helper')], 'bot-x'))} />)
    expect((screen.getByPlaceholderText(zh.fieldName) as HTMLInputElement).value).toBe('Helper')
    expect(screen.getByText(zh.save)).toBeTruthy()
  })

  it('shows the empty state when no bots exist', () => {
    render(<BotPanel {...props(ready([]))} />)
    expect(screen.getByText(zh.empty)).toBeTruthy()
  })

  it('shows the error state with a retry that reloads', () => {
    const refresh = vi.fn(async () => {})
    const state: BotState = { bots: [], status: 'error', error: 'boom', selectedId: null, view: 'mine' }
    render(<BotPanel {...props(state, { refresh })} />)
    expect(screen.getByText(/boom/)).toBeTruthy()
    fireEvent.click(screen.getByText(zh.retry))
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('starts a session on the selected bot preset', () => {
    const startSession = vi.fn()
    render(<BotPanel {...props(ready([bot('bot-x', 'Helper')], 'bot-x'), { startSession })} />)
    const start = screen.getByText(zh.startSession).closest('button') as HTMLButtonElement
    expect(start.classList.contains(buttonCss.primary!)).toBe(true)
    fireEvent.click(start)
    expect(startSession).toHaveBeenCalledWith('bot-x')
  })

  it('opens with the title and subtitle left and the view tabs on the same row', () => {
    const { container } = render(<BotPanel {...props(ready([bot('bot-x', 'Helper')]))} />)
    const header = container.querySelector('h1')?.closest('div')?.parentElement
    expect(header?.textContent).toContain(zh.title)
    expect(header?.textContent).toContain(zh.subtitle)
    expect(header?.textContent).toContain(zh.tabMine)
    expect(header?.textContent).toContain(zh.tabMarket)
  })

  it('filters my agents through the full-width search under the header', () => {
    vi.useFakeTimers()
    render(<BotPanel {...props(ready([bot('bot-x', 'Helper'), bot('bot-y', 'Router')]))} />)
    fireEvent.change(screen.getByPlaceholderText(zh.searchPlaceholder), { target: { value: 'help' } })
    act(() => { vi.advanceTimersByTime(300) })
    expect(screen.getByText('Helper')).toBeTruthy()
    expect(screen.queryByText('Router')).toBeNull()
    vi.useRealTimers()
  })

  it('keeps the unified title and subtitle in the market view', () => {
    const state: BotState = { ...ready([]), view: 'market' }
    render(<BotPanel {...props(state)} />)
    expect(screen.getByRole('heading', { name: zh.title })).toBeTruthy()
    expect(screen.getByText(zh.subtitle)).toBeTruthy()
    expect(screen.getByText(zh.create)).toBeTruthy()
  })

  it('creates from the market view by switching to My Agents and opening the new-bot form', () => {
    const select = vi.fn()
    const setView = vi.fn()
    const state: BotState = { ...ready([]), view: 'market' }
    const base = props(state)
    render(<BotPanel {...base} actions={{ ...base.actions, select, setView }} />)
    fireEvent.click(screen.getByText(zh.create))
    expect(select).toHaveBeenCalledWith('__new__')
    expect(setView).toHaveBeenCalledWith('mine')
  })

  it('offers the memory tasks tab and renders the task library', async () => {
    const listMemoryTasks = vi.fn(async () => [{
      id: 'memory-guardian', name: '记忆守护（整理）', kind: 'organize', dims: [], types: ['fact'],
      prompt: 'p', trigger: { kind: 'daily', time: '03:00' }, enabled: true, builtin: true, createdAt: 0,
    }])
    const state: BotState = { ...ready([]), view: 'tasks' }
    render(<BotPanel {...props(state, { listMemoryTasks } as never)} />)
    expect(screen.getByText(zh.tabTasks)).toBeTruthy()
    expect(await screen.findByText('记忆守护（整理）')).toBeTruthy()
    expect(listMemoryTasks).toHaveBeenCalled()
  })
})
