import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MEMORY_GUARDIAN_PROMPT,
  MEMORY_GUARDIAN_TASK_TITLE,
  MEMORY_GUARDIAN_TITLE_MAX_LENGTH,
  ensureMemoryGuardianTask,
  findMemoryGuardianTask,
  memoryGuardianTaskTitle,
  type MemoryGuardianScheduleFace,
  type MemoryGuardianTask,
} from '../src/memory-guardian.ts'

type CreateRequest = Parameters<MemoryGuardianScheduleFace['create']>[0]

function fakeSchedule(tasks: MemoryGuardianTask[] = []) {
  const items = [...tasks]
  const created: CreateRequest[] = []
  let seq = 0
  const schedule: MemoryGuardianScheduleFace = {
    list: async () => ({ items, total: items.length }),
    create: async (request) => {
      created.push(request)
      seq += 1
      const task: MemoryGuardianTask = {
        id: `schedule-${String(seq)}`,
        title: request.title,
        target: { kind: 'new_once', sessionId: `session-reserved-${String(seq)}`, create: request.target.create },
      }
      items.push(task)
      return task
    },
  }
  return { schedule, created, items }
}

describe('memoryGuardianTaskTitle', () => {
  it('keeps the stable guardian prefix and caps the title at the schedule limit', () => {
    expect(memoryGuardianTaskTitle('超级助手')).toBe(`${MEMORY_GUARDIAN_TASK_TITLE} · 超级助手`)
    expect(memoryGuardianTaskTitle('  ')).toBe(MEMORY_GUARDIAN_TASK_TITLE)
    expect(memoryGuardianTaskTitle('名'.repeat(300))).toHaveLength(MEMORY_GUARDIAN_TITLE_MAX_LENGTH)
  })
})

describe('ensureMemoryGuardianTask', () => {
  it('creates a daily new_once task bound to the agent with the supplied prompt and cwd', async () => {
    const { schedule, created } = fakeSchedule()
    const result = await ensureMemoryGuardianTask('bot-a', {
      prompt: DEFAULT_MEMORY_GUARDIAN_PROMPT,
      schedule,
      cwd: '/workspace/main',
      title: memoryGuardianTaskTitle('Helper'),
    })
    expect(result.created).toBe(true)
    expect(result.taskId).toBe('schedule-1')
    expect(created).toEqual([{
      title: `${MEMORY_GUARDIAN_TASK_TITLE} · Helper`,
      prompt: DEFAULT_MEMORY_GUARDIAN_PROMPT,
      timing: { kind: 'daily', daily: { time: '03:00:00', time_zone: 'Asia/Shanghai' } },
      target: { kind: 'new_once', create: { cwd: '/workspace/main', agentId: 'bot-a' } },
    }])
    expect(DEFAULT_MEMORY_GUARDIAN_PROMPT).toContain('memory 技能')
  })

  it('reuses an existing guardian task bound to the same agent and never overwrites its prompt', async () => {
    const { schedule, created, items } = fakeSchedule([{
      id: 'schedule-existing',
      title: `${MEMORY_GUARDIAN_TASK_TITLE} · Helper`,
      target: { kind: 'new_once', sessionId: 'session-reserved', create: { agentId: 'bot-a' } },
    }])
    const edited = '用户自定义的守护提示词'
    const result = await ensureMemoryGuardianTask('bot-a', {
      prompt: edited,
      schedule,
      cwd: '/workspace/main',
    })
    expect(result).toMatchObject({ taskId: 'schedule-existing', created: false })
    expect(created).toEqual([])
    expect(items[0]).toBeDefined()
  })

  it('follows a delivered task to its reused session target through the Session header agentId', async () => {
    const { schedule, created } = fakeSchedule([{
      id: 'schedule-delivered',
      title: `${MEMORY_GUARDIAN_TASK_TITLE} · Helper`,
      target: { kind: 'session', sessionId: 'session-delivered' },
    }])
    const lookups: string[] = []
    const result = await ensureMemoryGuardianTask('bot-a', {
      prompt: 'prompt',
      schedule,
      cwd: '/workspace/main',
      sessionAgentId: async (sessionId) => {
        lookups.push(sessionId)
        return sessionId === 'session-delivered' ? 'bot-a' : 'bot-b'
      },
    })
    expect(result).toMatchObject({ taskId: 'schedule-delivered', created: false })
    expect(lookups).toEqual(['session-delivered'])
    expect(created).toEqual([])
  })

  it('does not adopt another agent guardian or a non-guardian automation for the same agent', async () => {
    const { schedule, created } = fakeSchedule([
      {
        id: 'schedule-other-agent',
        title: `${MEMORY_GUARDIAN_TASK_TITLE} · Other`,
        target: { kind: 'new_once', sessionId: 'session-other', create: { agentId: 'bot-b' } },
      },
      {
        id: 'schedule-other-automation',
        title: '每日备份',
        target: { kind: 'new_once', sessionId: 'session-backup', create: { agentId: 'bot-a' } },
      },
    ])
    expect(await findMemoryGuardianTask('bot-a', { schedule })).toBeUndefined()
    const result = await ensureMemoryGuardianTask('bot-a', {
      prompt: 'prompt',
      schedule,
      cwd: '/workspace/main',
    })
    expect(result.created).toBe(true)
    expect(created).toHaveLength(1)
    expect(created[0]!.target.create.agentId).toBe('bot-a')
  })

  it('rejects an empty agent id or prompt', async () => {
    const { schedule, created } = fakeSchedule()
    await expect(ensureMemoryGuardianTask('  ', { prompt: 'x', schedule, cwd: '/w' })).rejects.toThrow(/agentId/)
    await expect(ensureMemoryGuardianTask('bot-a', { prompt: '  ', schedule, cwd: '/w' })).rejects.toThrow(/prompt/)
    expect(created).toEqual([])
  })

  it('ensures the built-in super assistant guardian task binds bot-super', async () => {
    const { schedule, created } = fakeSchedule()
    const result = await ensureMemoryGuardianTask('bot-super', {
      prompt: DEFAULT_MEMORY_GUARDIAN_PROMPT,
      schedule,
      cwd: '/workspace/main',
      title: memoryGuardianTaskTitle('超级助手'),
    })
    expect(result.created).toBe(true)
    expect(created).toEqual([{
      title: `${MEMORY_GUARDIAN_TASK_TITLE} · 超级助手`,
      prompt: DEFAULT_MEMORY_GUARDIAN_PROMPT,
      timing: { kind: 'daily', daily: { time: '03:00:00', time_zone: 'Asia/Shanghai' } },
      target: { kind: 'new_once', create: { cwd: '/workspace/main', agentId: 'bot-super' } },
    }])
  })
})
