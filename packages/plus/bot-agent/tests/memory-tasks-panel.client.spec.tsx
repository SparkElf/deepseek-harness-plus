// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryTasksPanel, type MemoryTasksPanelProps } from '../src/client/MemoryTasksPanel.tsx'
import { zh } from '../src/client/locales.ts'
import type { MemoryTaskWire } from '../src/api.ts'

afterEach(cleanup)

const t = (key: keyof typeof zh): string => zh[key]

const BUILTIN: MemoryTaskWire = {
  id: 'proactive-14', name: '每天早上给我一页今天要注意什么', kind: 'perception',
  dims: [1, 5], types: [], prompt: '执行任务 14', trigger: { kind: 'daily', time: '08:30' },
  enabled: true, builtin: true, createdAt: 0,
}
const USER_TASK: MemoryTaskWire = {
  id: 'task-1', name: '我的整理', kind: 'organize', dims: [], types: ['fact', 'sop'], prompt: '整理',
  trigger: { kind: 'weekly', weekday: 7, time: '20:30' }, enabled: false, builtin: false, createdAt: 1,
}

function props(over: Partial<MemoryTasksPanelProps> = {}): MemoryTasksPanelProps {
  return {
    t,
    list: vi.fn(async () => [BUILTIN, USER_TASK]),
    create: vi.fn(async draft => ({ ...USER_TASK, ...draft, id: 'task-new', builtin: false })),
    update: vi.fn(async (_id, draft) => ({ ...USER_TASK, ...draft })),
    remove: vi.fn(async () => {}),
    copy: vi.fn(async task => ({ ...task, id: 'task-copy', builtin: false })),
    ...over,
  }
}

describe('memory tasks panel', () => {
  it('lists tasks with built-in badge, Copy on every row, and edit/delete only on user tasks', async () => {
    render(<MemoryTasksPanel {...props()} />)
    expect(await screen.findByText(USER_TASK.name)).toBeTruthy()
    const builtinRow = document.querySelector('[data-memory-task="proactive-14"]')!
    expect(builtinRow.textContent).toContain(zh.memoryTaskBuiltin)
    expect(builtinRow.textContent).toContain(zh.memoryTaskCopy)
    expect(builtinRow.textContent).not.toContain(zh.memoryTaskEdit)
    const userRow = document.querySelector('[data-memory-task="task-1"]')!
    expect(userRow.textContent).toContain(zh.memoryTaskEdit)
    expect(userRow.textContent).toContain(zh.memoryTaskDelete)
  })

  it('creates a perception task from the form with selected dims and trigger', async () => {
    const create = vi.fn(async draft => ({ ...USER_TASK, ...draft, id: 'task-new', builtin: false }))
    render(<MemoryTasksPanel {...props({ create })} />)
    await screen.findByText(USER_TASK.name)
    fireEvent.click(screen.getByText(zh.memoryTaskCreate))
    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskNamePlaceholder), { target: { value: '我的观察' } })
    fireEvent.change(screen.getByLabelText(zh.memoryTaskPrompt), { target: { value: '看主线' } })
    fireEvent.click(screen.getByLabelText(/主线与目标/))
    fireEvent.change(screen.getByLabelText(zh.memoryTaskTime), { target: { value: '09:15' } })
    fireEvent.click(screen.getByText(zh.memoryTaskSave))
    await waitFor(() => { expect(create).toHaveBeenCalled() })
    expect(create.mock.calls[0]![0]).toMatchObject({
      name: '我的观察', kind: 'perception', dims: [1], types: [], prompt: '看主线',
      trigger: { kind: 'daily', time: '09:15' }, enabled: true,
    })
  })

  it('validates required name, prompt, dims, and types', async () => {
    render(<MemoryTasksPanel {...props()} />)
    await screen.findByText(USER_TASK.name)
    fireEvent.click(screen.getByText(zh.memoryTaskCreate))
    fireEvent.click(screen.getByText(zh.memoryTaskSave))
    expect((await screen.findByRole('alert')).textContent).toBe(zh.memoryTaskNameRequired)
    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskNamePlaceholder), { target: { value: 'x' } })
    fireEvent.change(screen.getByLabelText(zh.memoryTaskPrompt), { target: { value: 'p' } })
    fireEvent.click(screen.getByText(zh.memoryTaskSave))
    expect((await screen.findByRole('alert')).textContent).toBe(zh.memoryTaskDimsRequired)
  })

  it('copies a built-in and edits/deletes a user task', async () => {
    const copy = vi.fn(async task => ({ ...task, id: 'task-copy', builtin: false }))
    const remove = vi.fn(async () => {})
    const update = vi.fn(async (_id, draft) => ({ ...USER_TASK, ...draft }))
    render(<MemoryTasksPanel {...props({ copy, remove, update })} />)
    await screen.findByText(USER_TASK.name)
    const builtinRow = document.querySelector('[data-memory-task="proactive-14"]')!
    fireEvent.click(Array.from(builtinRow.querySelectorAll('button')).find(button => button.textContent === zh.memoryTaskCopy)!)
    await waitFor(() => { expect(copy).toHaveBeenCalledWith('proactive-14') })

    fireEvent.click(screen.getByText(zh.memoryTaskEdit))
    fireEvent.change(screen.getByPlaceholderText(zh.memoryTaskNamePlaceholder), { target: { value: '改过的整理' } })
    fireEvent.click(screen.getByText(zh.memoryTaskSave))
    await waitFor(() => { expect(update).toHaveBeenCalledWith('task-1', expect.objectContaining({ name: '改过的整理' })) })

    fireEvent.click(screen.getByText(zh.memoryTaskDelete))
    await waitFor(() => { expect(remove).toHaveBeenCalledWith('task-1') })
  })
})
