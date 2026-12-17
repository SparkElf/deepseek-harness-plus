import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { DEFAULT_MEMORY_POLICY_TASK_IDS, type MemoryTaskWire } from '../src/api.ts'
import {
  BUILTIN_MEMORY_TASKS, MEMORY_TASK_TYPES, normalizeMemoryTaskDraft, validateMemoryTaskTrigger,
} from '../src/memory-tasks.ts'
import {
  automationTaskMemoryTaskId,
  deleteMemoryTaskAutomations,
  memoryTaskAutomationTitle,
  parseMemoryTaskAutomationTaskId,
  pauseBotMemoryTaskAutomations,
  pauseLegacyProactiveSchedules,
  reconcileBotMemoryTasks,
  scheduleTimingForMemoryTask,
  type MemoryTaskScheduleFace,
} from '../src/memory-task-schedule.ts'
import { botSchema, type Bot, type BotId } from '../src/storage.ts'

type FakeTask = {
  id: string
  title: string
  prompt: string
  timing: unknown
  status: 'active' | 'paused'
  target: { kind: string; sessionId?: string; create?: { cwd?: string; agentId?: string } }
}

function fakeSchedule(initial: FakeTask[] = []) {
  const tasks = [...initial]
  let seq = 0
  const created: Array<Parameters<MemoryTaskScheduleFace['create']>[0]> = []
  const edits: Array<Record<string, unknown>> = []
  const face: MemoryTaskScheduleFace = {
    list: async (request: { limit?: number; offset?: number } = {}) => {
      const pageLimit = request.limit ?? 100
      const start = request.offset ?? 0
      const items = tasks.slice(start, start + pageLimit).map(task => ({
        id: task.id, title: task.title, status: task.status, target: task.target,
      }))
      return { items, total: tasks.length }
    },
    create: async (request) => {
      seq += 1
      created.push(request)
      const id = `sch-${String(seq)}`
      const task: FakeTask = {
        id, title: request.title, prompt: request.prompt, timing: request.timing, status: 'active',
        target: { kind: 'new_once', sessionId: `session-${String(seq)}`, create: request.target.create },
      }
      tasks.push(task)
      return { id, title: task.title, status: task.status, target: task.target }
    },
    edit: async (request) => {
      edits.push(request as unknown as Record<string, unknown>)
      const task = tasks.find(candidate => candidate.id === request.id)
      if (task === undefined) return { code: 'schedule_not_found' }
      if (request.action === 'delete') {
        tasks.splice(tasks.indexOf(task), 1)
        return { id: task.id, deleted: true }
      }
      if (request.patch.active !== undefined) task.status = request.patch.active ? 'active' : 'paused'
      if (request.patch.prompt !== undefined) task.prompt = request.patch.prompt
      if (request.patch.timing !== undefined) task.timing = request.patch.timing
      return { id: task.id }
    },
  }
  return { face, tasks, created, edits }
}

function bot(over: Partial<Bot> = {}): Bot {
  return {
    id: brandString<BotId>('bot-a'),
    name: 'Helper',
    avatar: 'robot',
    preset: { identity: '', duties: '', workStyle: '', replyStyle: '' },
    selfProfile: { address: '', replyStyle: '', verbosity: '', taboos: '', habits: '', notes: '' },
    summary: '',
    kbScope: { mode: 'all', paths: [] },
    skillPolicy: { mode: 'all', list: [] },
    toolPolicy: { mode: 'all', list: [] },
    createdAt: 0,
    builtin: false,
    hidden: false,
    memoryPolicy: { proactive: true, taskIds: ['memory-guardian'] },
    ...over,
  }
}

const tasks = BUILTIN_MEMORY_TASKS as readonly MemoryTaskWire[]

describe('built-in memory task catalog', () => {
  it('carries the 25 proactive-agent tasks, the heartbeat, extraction, and the guardian', () => {
    expect(tasks).toHaveLength(28)
    const proactive = tasks.filter(task => task.id.startsWith('proactive-') && task.id !== 'proactive-heartbeat')
    expect(proactive).toHaveLength(25)
    const ids = new Set(tasks.map(task => task.id))
    expect(ids.size).toBe(28)
    for (const id of DEFAULT_MEMORY_POLICY_TASK_IDS) expect(ids.has(id)).toBe(true)
    expect(tasks.find(task => task.id === 'memory-guardian')?.kind).toBe('organize')
    expect(tasks.find(task => task.id === 'memory-extract')?.kind).toBe('extract')
    expect(tasks.find(task => task.id === 'proactive-heartbeat')?.trigger).toEqual({ kind: 'interval', minutes: 30 })
    const defaultBound = DEFAULT_MEMORY_POLICY_TASK_IDS.map(id => tasks.find(task => task.id === id)!)
    expect(defaultBound.every(task => task.builtin)).toBe(true)
  })

  it('every built-in task passes draft validation and keeps valid dimensions or types', () => {
    for (const task of tasks) {
      expect(() => normalizeMemoryTaskDraft(task)).not.toThrow()
      if (task.kind === 'perception') {
        expect(task.dims.length).toBeGreaterThan(0)
        expect(task.dims.every(dim => Number.isInteger(dim) && dim >= 1 && dim <= 9)).toBe(true)
        expect(task.types).toEqual([])
        expect(task.prompt).toContain('proactive-agent 技能')
      } else {
        expect(task.types.length).toBeGreaterThan(0)
        expect(task.types.every(type => (MEMORY_TASK_TYPES as readonly string[]).includes(type))).toBe(true)
        expect(task.dims).toEqual([])
      }
    }
  })
})

describe('memory task validation', () => {
  it('rejects empty fields, bad dims, bad triggers, and mismatched kind fields', () => {
    const base = {
      name: 'T', kind: 'perception' as const, dims: [1], types: [],
      prompt: 'P', trigger: { kind: 'daily' as const, time: '08:00' },
    }
    expect(() => normalizeMemoryTaskDraft({ ...base, name: ' ' })).toThrow(/name/)
    expect(() => normalizeMemoryTaskDraft({ ...base, prompt: ' ' })).toThrow(/prompt/)
    expect(() => normalizeMemoryTaskDraft({ ...base, dims: [10] })).toThrow(/dims/)
    expect(() => normalizeMemoryTaskDraft({ ...base, dims: [] })).toThrow(/dimension/)
    expect(() => normalizeMemoryTaskDraft({ ...base, kind: 'extract', dims: [], types: [] })).toThrow(/memory type/)
    expect(() => normalizeMemoryTaskDraft({ ...base, types: ['fact'] })).toThrow(/perception tasks/)
    expect(validateMemoryTaskTrigger({ kind: 'weekly', weekday: 8, time: '08:00' })).toMatch(/weekday/)
    expect(validateMemoryTaskTrigger({ kind: 'interval', minutes: 0 })).toMatch(/minutes/)
    expect(validateMemoryTaskTrigger({ kind: 'event', event: '  ' })).toMatch(/event/)
    expect(() => normalizeMemoryTaskDraft({ ...base, trigger: { kind: 'daily', time: '25:00' } })).toThrow(/HH:MM/)
  })

  it('normalizes dims/types order and deduplicates them', () => {
    const draft = normalizeMemoryTaskDraft({
      name: ' T ', kind: 'perception', dims: [9, 1, 9], types: [], prompt: ' P ',
      trigger: { kind: 'weekly', weekday: 7, time: '20:30' }, enabled: false,
    })
    expect(draft).toMatchObject({
      name: 'T', prompt: 'P', dims: [1, 9], enabled: false, trigger: { kind: 'weekly', weekday: 7, time: '20:30' },
    })
  })
})

describe('memory task automation titles and timing', () => {
  it('round-trips the task id through the stable title prefix and adopts legacy guardian titles', () => {
    const title = memoryTaskAutomationTitle('proactive-14', '超级助手')
    expect(title).toBe('记忆任务:proactive-14 · 超级助手')
    expect(parseMemoryTaskAutomationTaskId(title)).toBe('proactive-14')
    expect(parseMemoryTaskAutomationTaskId('每日备份')).toBeUndefined()
    expect(automationTaskMemoryTaskId('记忆守护会话 · 超级助手')).toBe('memory-guardian')
    expect(memoryTaskAutomationTitle('x'.repeat(200), 'y')).toHaveLength(120)
  })

  it('maps daily, weekly, interval to schedule timing and event to none', () => {
    expect(scheduleTimingForMemoryTask({ kind: 'daily', time: '03:00' })).toEqual({
      kind: 'daily', daily: { time: '03:00:00', time_zone: 'Asia/Shanghai' },
    })
    expect(scheduleTimingForMemoryTask({ kind: 'weekly', weekday: 7, time: '20:30' })).toEqual({
      kind: 'weekly', weekly: { time: '20:30:00', weekdays: [7], time_zone: 'Asia/Shanghai' },
    })
    expect(scheduleTimingForMemoryTask({ kind: 'interval', minutes: 30 })).toEqual({ kind: 'every', every_seconds: 1800 })
    expect(scheduleTimingForMemoryTask({ kind: 'event', event: 'webhook' })).toBeUndefined()
  })
})

describe('reconcileBotMemoryTasks', () => {
  it('creates one new_once automation per schedulable bound task and skips event triggers', async () => {
    const { face, created } = fakeSchedule()
    const result = await reconcileBotMemoryTasks({
      schedule: face,
      bot: bot({
        memoryPolicy: { proactive: true, taskIds: ['memory-guardian', 'proactive-heartbeat', 'proactive-01'] },
      }),
      tasks,
      cwd: '/workspace',
    })
    expect(result.created.sort()).toEqual(['memory-guardian', 'proactive-heartbeat'])
    expect(result.eventDriven).toEqual(['proactive-01'])
    expect(created).toHaveLength(2)
    const guardian = created.find(request => request.title.startsWith('记忆任务:memory-guardian'))!
    expect(guardian.target).toEqual({ kind: 'new_once', create: { cwd: '/workspace', agentId: 'bot-a' } })
    expect(guardian.timing).toEqual({ kind: 'daily', daily: { time: '03:00:00', time_zone: 'Asia/Shanghai' } })
    expect(guardian.prompt).toContain('记忆守护会话')
    const heartbeat = created.find(request => request.title.startsWith('记忆任务:proactive-heartbeat'))!
    expect(heartbeat.timing).toEqual({ kind: 'every', every_seconds: 1800 })
  })

  it('is idempotent and adopts delivered session targets through the Session header agentId', async () => {
    const { face, created } = fakeSchedule([{
      id: 'sch-delivered',
      title: '记忆任务:memory-guardian · Helper',
      prompt: 'user-edited prompt',
      timing: { kind: 'daily' },
      status: 'active',
      target: { kind: 'session', sessionId: 'session-delivered' },
    }])
    const options = {
      schedule: face, bot: bot(), tasks, cwd: '/workspace',
      sessionAgentId: async (sessionId: string) => sessionId === 'session-delivered' ? 'bot-a' : 'bot-other',
    }
    const result = await reconcileBotMemoryTasks(options)
    expect(result.created).toEqual([])
    expect(created).toEqual([])
    const second = await reconcileBotMemoryTasks(options)
    expect(second.created).toEqual([])
    expect(face.list).toBeDefined()
  })

  it('keeps user-edited prompts on boot reconcile and syncs prompt/timing only for syncTaskId', async () => {
    const { face, tasks: stored, edits } = fakeSchedule([{
      id: 'sch-guardian',
      title: '记忆任务:memory-guardian · Helper',
      prompt: 'user-edited prompt',
      timing: { kind: 'daily' },
      status: 'active',
      target: { kind: 'new_once', sessionId: 's1', create: { cwd: '/workspace', agentId: 'bot-a' } },
    }])
    await reconcileBotMemoryTasks({ schedule: face, bot: bot(), tasks, cwd: '/workspace' })
    expect(stored[0]!.prompt).toBe('user-edited prompt')
    expect(edits).toEqual([])
    await reconcileBotMemoryTasks({ schedule: face, bot: bot(), tasks, cwd: '/workspace', syncTaskId: 'memory-guardian' })
    expect(stored[0]!.prompt).toContain('记忆守护会话')
    expect(stored[0]!.timing).toEqual({ kind: 'daily', daily: { time: '03:00:00', time_zone: 'Asia/Shanghai' } })
  })

  it('pauses unbound automations without deleting them and resumes when rebound', async () => {
    const { face, tasks: stored } = fakeSchedule([{
      id: 'sch-a1',
      title: '记忆任务:proactive-a1 · Helper',
      prompt: 'p',
      timing: { kind: 'daily' },
      status: 'active',
      target: { kind: 'new_once', sessionId: 's1', create: { cwd: '/workspace', agentId: 'bot-a' } },
    }])
    const result = await reconcileBotMemoryTasks({
      schedule: face, bot: bot({ memoryPolicy: { proactive: true, taskIds: [] } }), tasks, cwd: '/workspace',
    })
    expect(result.paused).toEqual(['proactive-a1'])
    expect(stored[0]!.status).toBe('paused')
    await reconcileBotMemoryTasks({
      schedule: face,
      bot: bot({ memoryPolicy: { proactive: true, taskIds: ['proactive-a1'] } }),
      tasks, cwd: '/workspace',
    })
    expect(stored[0]!.status).toBe('active')
  })

  it('pauses proactive perception tasks while the per-agent proactive switch is off, leaving organizer active', async () => {
    const { face, tasks: stored } = fakeSchedule()
    const policy = { proactive: false, taskIds: ['memory-guardian', 'proactive-heartbeat'] }
    const result = await reconcileBotMemoryTasks({
      schedule: face, bot: bot({ memoryPolicy: policy }), tasks, cwd: '/workspace',
    })
    expect(result.created.sort()).toEqual(['memory-guardian', 'proactive-heartbeat'])
    expect(result.paused).toEqual(['proactive-heartbeat'])
    const guardian = stored.find(task => task.title.startsWith('记忆任务:memory-guardian'))!
    const heartbeat = stored.find(task => task.title.startsWith('记忆任务:proactive-heartbeat'))!
    expect(guardian.status).toBe('active')
    expect(heartbeat.status).toBe('paused')
  })

  it('adopts a legacy 记忆守护会话 task for memory-guardian instead of duplicating it', async () => {
    const { face, created } = fakeSchedule([{
      id: 'sch-legacy',
      title: '记忆守护会话 · Helper',
      prompt: 'p',
      timing: { kind: 'daily' },
      status: 'active',
      target: { kind: 'new_once', sessionId: 's1', create: { cwd: '/workspace', agentId: 'bot-a' } },
    }])
    const result = await reconcileBotMemoryTasks({ schedule: face, bot: bot(), tasks, cwd: '/workspace' })
    expect(result.created).toEqual([])
    expect(created).toEqual([])
  })
})

describe('automation cleanup helpers', () => {
  it('deletes only automations of the deleted memory task', async () => {
    const { face, tasks: stored } = fakeSchedule([
      { id: 'a1', title: '记忆任务:proactive-a1 · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
      { id: 'a2', title: '记忆任务:proactive-a2 · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
      { id: 'other', title: '每日备份', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
    ])
    const removed = await deleteMemoryTaskAutomations(face, 'proactive-a1')
    expect(removed).toEqual(['a1'])
    expect(stored.map(task => task.id).sort()).toEqual(['a2', 'other'])
  })

  it('pauses only one agent automations and pauses legacy proactive schedules', async () => {
    const { face, tasks: stored } = fakeSchedule([
      { id: 'a1', title: '记忆任务:proactive-a1 · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
      { id: 'b1', title: '记忆任务:proactive-a1 · Other', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-b' } } },
      { id: 'legacy', title: 'proactive:heartbeat', prompt: 'p', timing: {}, status: 'active', target: { kind: 'session', sessionId: 's' } },
      { id: 'guardian', title: '记忆守护会话 · Other', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-b' } } },
    ])
    await pauseBotMemoryTaskAutomations(face, 'bot-a')
    expect(stored.find(task => task.id === 'a1')!.status).toBe('paused')
    expect(stored.find(task => task.id === 'b1')!.status).toBe('active')
    expect(stored.find(task => task.id === 'guardian')!.status).toBe('active')
    await pauseLegacyProactiveSchedules(face)
    expect(stored.find(task => task.id === 'legacy')!.status).toBe('paused')
  })
})

describe('bot memory policy defaults', () => {
  const legacy = {
    id: 'bot-a', name: 'Helper', avatar: 'robot',
    preset: { identity: '', duties: '', workStyle: '', replyStyle: '' },
    createdAt: 0,
  }

  it('fills the default policy for a legacy row missing memoryPolicy', () => {
    const parsed = botSchema.parse(legacy)
    expect(parsed.memoryPolicy).toEqual({ proactive: true, taskIds: [...DEFAULT_MEMORY_POLICY_TASK_IDS] })
  })

  it('keeps an explicit empty binding and proactive=false', () => {
    const parsed = botSchema.parse({ ...legacy, memoryPolicy: { proactive: false, taskIds: [] } })
    expect(parsed.memoryPolicy).toEqual({ proactive: false, taskIds: [] })
  })
})
