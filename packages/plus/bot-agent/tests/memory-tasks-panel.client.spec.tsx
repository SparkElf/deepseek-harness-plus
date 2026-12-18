// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryTasksPanel, type MemoryTasksPanelProps } from '../src/client/MemoryTasksPanel.tsx'
import { zh } from '../src/client/locales.ts'
import { memoryTaskMetaText, memoryTaskSummary } from '../src/client/memoryTaskView.ts'
import type { MemoryTaskWire } from '../src/api.ts'

afterEach(cleanup)

const t = (key: keyof typeof zh): string => zh[key]

const BUILTIN: MemoryTaskWire = {
  id: 'proactive-14', name: '每天早上给我一页今天要注意什么',
  description: '每天早上 8:30 把今天要注意的事压成一页卡片给我。', kind: 'perception',
  dims: [1, 5], types: [], prompt: '执行任务 14',
  enabled: true, builtin: true, createdAt: 0,
}
const GUARDIAN: MemoryTaskWire = {
  id: 'memory-guardian', name: '记忆守护（整理）', description: '整理本智能体的记忆库。',
  kind: 'organize', dims: [], types: ['fact'],
  prompt: '整理记忆', enabled: true, builtin: true, createdAt: 0,
}
const USER_TASK: MemoryTaskWire = {
  id: 'task-1', name: '我的整理', description: '整理记忆事实与 SOP', kind: 'organize', dims: [], types: ['fact', 'sop'], prompt: '整理',
  enabled: false, builtin: false, createdAt: 1,
}

function props(over: Partial<MemoryTasksPanelProps> = {}): MemoryTasksPanelProps {
  return {
    t,
    list: vi.fn(async () => [BUILTIN, GUARDIAN, USER_TASK]),
    create: vi.fn(async draft => ({ ...USER_TASK, ...draft, id: 'task-new', builtin: false })),
    update: vi.fn(async (_id, draft) => ({ ...USER_TASK, ...draft })),
    remove: vi.fn(async () => {}),
    copy: vi.fn(async task => ({ ...task, id: 'task-copy', builtin: false })),
    install: vi.fn(async id => ({ ...BUILTIN, id: 'task-installed', builtin: false, installedFrom: id })),
    ...over,
  }
}

function tab(value: 'builtin' | 'personal' | 'market'): HTMLElement {
  return document.querySelector(`[data-memory-task-tab-button="${value}"]`) as HTMLElement
}

async function openMenu(id: string): Promise<void> {
  const card = document.querySelector(`[data-memory-task="${id}"]`) as HTMLElement
  const trigger = card.querySelector('button[aria-label="' + zh.memoryTaskMore + '"]') as HTMLElement
  fireEvent.click(trigger)
}

describe('memory tasks panel', () => {
  it('renders built-in, personal, and market tabs with a card grid', async () => {
    render(<MemoryTasksPanel {...props()} />)
    expect(await screen.findByText(BUILTIN.name)).toBeTruthy()
    expect(tab('builtin').textContent).toContain(zh.memoryTasksTabBuiltin)
    expect(tab('builtin').textContent).toContain('2')
    expect(tab('personal').textContent).toContain('1')
    expect(tab('market').textContent).toContain('2')
    expect(document.querySelector('[data-memory-task-tab="builtin"]')).toBeTruthy()
    expect(document.querySelector('[data-memory-task-icon="perception"]')).toBeTruthy()
    const grid = document.querySelector('[data-memory-tasks] ul') as HTMLUListElement
    expect(grid).toBeTruthy()
    expect(Array.from(grid.children).every(child => child.tagName === 'LI')).toBe(true)
    expect(document.querySelector('[data-memory-task="task-1"]')).toBeNull()
    const builtinCard = document.querySelector('[data-memory-task="proactive-14"]') as HTMLElement
    expect(builtinCard.querySelector('[data-card-summary]')?.textContent).toBe(BUILTIN.description)
    expect(builtinCard.textContent).not.toContain('维度 1, 5')
    expect(builtinCard.getAttribute('title')).toContain('维度 1, 5')
    expect(builtinCard.textContent).not.toContain('每日')
    expect(builtinCard.textContent).not.toContain(BUILTIN.prompt)

    fireEvent.click(tab('personal'))
    expect(await screen.findByText(USER_TASK.name)).toBeTruthy()
    const userCard = document.querySelector('[data-memory-task="task-1"]') as HTMLElement
    expect(userCard.querySelector('[data-card-summary]')?.textContent).toBe(USER_TASK.description)
    expect(userCard.textContent).not.toContain('记忆类型')
    expect(document.querySelector('[data-memory-task="proactive-14"]')).toBeNull()

    fireEvent.click(tab('market'))
    expect(await screen.findByText(BUILTIN.name)).toBeTruthy()
    const card = document.querySelector('[data-memory-task="proactive-14"]') as HTMLElement
    expect(card.querySelector('button')?.textContent).not.toBeUndefined()
    expect(card.textContent).toContain(zh.memoryTaskInstall)
  })

  it('filters cards with search text and category pills', async () => {
    render(<MemoryTasksPanel {...props()} />)
    await screen.findByText(BUILTIN.name)
    fireEvent.click(tab('personal'))
    await screen.findByText(USER_TASK.name)

    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskSearchPlaceholder), { target: { value: '记忆事实与 SOP' } })
    expect(screen.getByText(USER_TASK.name)).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskSearchPlaceholder), { target: { value: '不存在的任务' } })
    expect(screen.getByText(zh.memoryTaskNoMatches)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: zh.memoryTaskSearchClear }))
    expect(screen.getByText(USER_TASK.name)).toBeTruthy()

    fireEvent.click(tab('builtin'))
    await screen.findByText(BUILTIN.name)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(zh.memoryTaskKindExtract) }))
    expect(screen.getByText(zh.memoryTaskNoMatches)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(zh.memoryTaskKindPerception) }))
    expect(screen.getByText(BUILTIN.name)).toBeTruthy()
    expect(screen.queryByText(GUARDIAN.name)).toBeNull()
  })

  it('creates a perception task from the dialog with selected dims', async () => {
    const create = vi.fn(async draft => ({ ...USER_TASK, ...draft, id: 'task-new', builtin: false }))
    render(<MemoryTasksPanel {...props({ create })} />)
    await screen.findByText(BUILTIN.name)
    fireEvent.click(screen.getByText(zh.memoryTaskCreate))
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskNamePlaceholder), { target: { value: '我的观察' } })
    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskDescriptionPlaceholder), { target: { value: '  每天看一眼主线与情绪  ' } })
    fireEvent.change(screen.getByLabelText(zh.memoryTaskPrompt), { target: { value: '看主线' } })
    fireEvent.click(screen.getByLabelText(/主线与目标/))
    fireEvent.click(screen.getByText(zh.memoryTaskSave))
    await waitFor(() => { expect(create).toHaveBeenCalled() })
    expect(create.mock.calls[0]![0]).toMatchObject({
      name: '我的观察', description: '每天看一眼主线与情绪', kind: 'perception', dims: [1], types: [], prompt: '看主线',
      enabled: true,
    })
    expect(create.mock.calls[0]![0]).not.toHaveProperty('trigger')
  })

  it('validates required name, prompt, and dims', async () => {
    render(<MemoryTasksPanel {...props()} />)
    await screen.findByText(BUILTIN.name)
    fireEvent.click(screen.getByText(zh.memoryTaskCreate))
    fireEvent.click(screen.getByText(zh.memoryTaskSave))
    expect((await screen.findByRole('alert')).textContent).toBe(zh.memoryTaskNameRequired)
    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskNamePlaceholder), { target: { value: 'x' } })
    fireEvent.change(screen.getByLabelText(zh.memoryTaskPrompt), { target: { value: 'p' } })
    fireEvent.click(screen.getByText(zh.memoryTaskSave))
    expect((await screen.findByRole('alert')).textContent).toBe(zh.memoryTaskDimsRequired)
    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskDescriptionPlaceholder), { target: { value: 'x'.repeat(201) } })
    fireEvent.click(screen.getByText(zh.memoryTaskSave))
    expect((await screen.findByRole('alert')).textContent)
      .toBe(zh.memoryTaskDescriptionTooLong.replace('{max}', '200'))
  })

  it('copies a built-in task and edits, toggles, and deletes a user task through its menu', async () => {
    const copy = vi.fn(async task => ({ ...task, id: 'task-copy', builtin: false }))
    const update = vi.fn(async (_id, draft) => ({ ...USER_TASK, ...draft }))
    const remove = vi.fn(async () => {})
    render(<MemoryTasksPanel {...props({ copy, update, remove })} />)
    await screen.findByText(BUILTIN.name)
    await openMenu('proactive-14')
    fireEvent.click(await screen.findByText(zh.memoryTaskCopy))
    await waitFor(() => { expect(copy).toHaveBeenCalledWith('proactive-14') })

    fireEvent.click(tab('personal'))
    await screen.findByText(USER_TASK.name)
    const card = document.querySelector('[data-memory-task="task-1"]') as HTMLElement
    const toggle = card.querySelector('button[role="switch"]') as HTMLButtonElement
    fireEvent.click(toggle)
    await waitFor(() => {
      expect(update).toHaveBeenCalledWith('task-1', expect.objectContaining({ enabled: true }))
    })

    await openMenu('task-1')
    fireEvent.click(await screen.findByText(zh.memoryTaskEdit))
    expect((screen.getByPlaceholderText(zh.memoryTaskDescriptionPlaceholder) as HTMLInputElement).value)
      .toBe(USER_TASK.description)
    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskNamePlaceholder), { target: { value: '改过的整理' } })
    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskDescriptionPlaceholder), { target: { value: '改过的一句话介绍' } })
    fireEvent.click(screen.getByText(zh.memoryTaskSave))
    await waitFor(() => {
      expect(update).toHaveBeenCalledWith('task-1', expect.objectContaining({
        name: '改过的整理', description: '改过的一句话介绍',
      }))
    })
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })

    await openMenu('task-1')
    fireEvent.click(await screen.findByText(zh.memoryTaskDelete))
    await waitFor(() => { expect(remove).toHaveBeenCalledWith('task-1') })
  })

  it('installs a market task into a local copy and shows it under Personal', async () => {
    let tasks = [BUILTIN, GUARDIAN, USER_TASK]
    const install = vi.fn(async (id: string) => {
      const copy: MemoryTaskWire = { ...BUILTIN, id: 'task-installed', builtin: false, installedFrom: id }
      tasks = [...tasks, copy]
      return copy
    })
    render(<MemoryTasksPanel {...props({ list: vi.fn(async () => tasks), install })} />)
    await screen.findByText(BUILTIN.name)
    fireEvent.click(tab('market'))
    await screen.findByText(BUILTIN.name)
    const card = document.querySelector('[data-memory-task="proactive-14"]') as HTMLElement
    fireEvent.click(Array.from(card.querySelectorAll('button')).find(button => button.textContent?.includes(zh.memoryTaskInstall))!)
    await waitFor(() => { expect(install).toHaveBeenCalledWith('proactive-14') })
    await waitFor(() => { expect(screen.getByText(zh.memoryTaskInstalledNotice)).toBeTruthy() })
    await waitFor(() => {
      expect(document.querySelector('[data-market-installed]')).toBeTruthy()
    })
    fireEvent.click(tab('personal'))
    await waitFor(() => {
      expect(document.querySelector('[data-memory-task="task-installed"]')).toBeTruthy()
      expect(document.querySelector('[data-installed-task]')).toBeTruthy()
    })
    const installedCard = document.querySelector('[data-memory-task="task-installed"]') as HTMLElement
    expect(installedCard.querySelector('[data-card-summary]')?.textContent).toBe(BUILTIN.description)
  })

  it('shows the prompt fallback summary for a legacy task without a description', async () => {
    const legacy: MemoryTaskWire = { ...USER_TASK, description: '', prompt: '先读记录。再整理。' }
    render(<MemoryTasksPanel {...props({ list: vi.fn(async () => [legacy]) })} />)
    fireEvent.click(tab('personal'))
    await screen.findByText(USER_TASK.name)
    const card = document.querySelector('[data-memory-task="task-1"]') as HTMLElement
    expect(card.querySelector('[data-card-summary]')?.textContent).toBe('先读记录。')
  })
})

describe('memoryTaskSummary', () => {
  const base = {
    kind: 'perception' as const, dims: [1, 5], types: [],
    prompt: '第一句。第二句', description: '',
  }

  it('prefers the stored description over the kind and dimensions line', () => {
    expect(memoryTaskSummary({ ...base, description: '一句话介绍' }, t)).toBe('一句话介绍')
  })

  it('falls back to the first prompt sentence and caps it at 60 characters', () => {
    expect(memoryTaskSummary({ ...base, description: '  ' }, t)).toBe('第一句。')
    const long = memoryTaskSummary({ ...base, prompt: '很长的句子'.repeat(20) }, t)
    expect(long).toHaveLength(60)
    expect(long.endsWith('…')).toBe(true)
  })

  it('falls back to the meta line only when both description and prompt are empty', () => {
    expect(memoryTaskSummary({ ...base, prompt: '  ' }, t)).toBe(memoryTaskMetaText(base, t))
  })
})
