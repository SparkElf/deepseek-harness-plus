import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { DEFAULT_MEMORY_POLICY_TASK_IDS, MEMORY_TASK_DESCRIPTION_MAX_LENGTH, type MemoryTaskWire } from '../src/api.ts'
import { BUILTIN_MEMORY_TASKS, MEMORY_TASK_TYPES, normalizeMemoryTaskDraft } from '../src/memory-tasks.ts'
import {
  deleteMemoryTaskAutomations,
  parseMemoryTaskAutomationTaskId,
  pauseBotMemoryTaskAutomations,
  reconcileBotMemoryTasks,
  type MemoryTaskScheduleFace,
} from '../src/memory-task-schedule.ts'
import { botSchema, memoryTaskSchema, type Bot, type BotId } from '../src/storage.ts'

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
  return { face, tasks, edits }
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
    const heartbeat = tasks.find(task => task.id === 'proactive-heartbeat')!
    expect(heartbeat.name).toBe('主动感知心跳')
    expect(heartbeat.prompt).not.toContain('30 分钟')
    for (const task of tasks) {
      expect(task).not.toHaveProperty('trigger')
      expect(task.description.trim()).not.toBe('')
      expect(task.description).not.toContain('\n')
      expect(task.description).not.toContain('**')
      expect(task.description.length).toBeLessThanOrEqual(MEMORY_TASK_DESCRIPTION_MAX_LENGTH)
    }
    const defaultBound = DEFAULT_MEMORY_POLICY_TASK_IDS.map(id => tasks.find(task => task.id === id)!)
    expect(defaultBound.every(task => task.builtin)).toBe(true)
  })

  it('gives every built-in a one-line introduction taken from the task reference or prompt', () => {
    const byId = new Map(tasks.map(task => [task.id, task]))
    expect(byId.get('proactive-14')?.description)
      .toBe('每天早上 8:30 把今天要注意的事压成一页卡片给我；没什么可说的就不发空简报。')
    expect(byId.get('proactive-01')?.description).toContain('记下这些承诺')
    expect(byId.get('proactive-a1')?.description).toContain('反复提同一件事')
    expect(byId.get('proactive-b1')?.description).toContain('长期主线')
    expect(byId.get('memory-guardian')?.description).toContain('整理本智能体的记忆库')
    expect(byId.get('memory-extract')?.description).toContain('记忆候选')
    expect(byId.get('proactive-heartbeat')?.description).toContain('巡检')
    const proactive = tasks.filter(task => task.id.startsWith('proactive-') && task.id !== 'proactive-heartbeat')
    expect(new Set(proactive.map(task => task.description)).size).toBe(proactive.length)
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
  it('rejects empty fields, bad dims, and mismatched kind fields', () => {
    const base = {
      name: 'T', kind: 'perception' as const, dims: [1], types: [],
      prompt: 'P',
    }
    expect(() => normalizeMemoryTaskDraft({ ...base, name: ' ' })).toThrow(/name/)
    expect(() => normalizeMemoryTaskDraft({ ...base, prompt: ' ' })).toThrow(/prompt/)
    expect(() => normalizeMemoryTaskDraft({ ...base, dims: [10] })).toThrow(/dims/)
    expect(() => normalizeMemoryTaskDraft({ ...base, dims: [] })).toThrow(/dimension/)
    expect(() => normalizeMemoryTaskDraft({ ...base, kind: 'extract', dims: [], types: [] })).toThrow(/memory type/)
    expect(() => normalizeMemoryTaskDraft({ ...base, types: ['fact'] })).toThrow(/perception tasks/)
  })

  it('normalizes dims/types order, deduplicates them, and ignores a retired trigger field', () => {
    const legacy = {
      name: ' T ', description: ' 第一句\n第二句 ', kind: 'perception', dims: [9, 1, 9], types: [], prompt: ' P ', enabled: false,
      trigger: { kind: 'daily', time: '08:00' },
    }
    const draft = normalizeMemoryTaskDraft(legacy as never)
    expect(draft).toEqual({
      name: 'T', description: '第一句 第二句', kind: 'perception', dims: [1, 9], types: [], prompt: 'P', enabled: false,
    })
    expect(draft).not.toHaveProperty('trigger')
  })

  it('defaults a missing description to empty and trims and caps a supplied one', () => {
    const base = {
      name: 'T', kind: 'perception' as const, dims: [1], types: [],
      prompt: 'P',
    }
    expect(normalizeMemoryTaskDraft(base).description).toBe('')
    expect(normalizeMemoryTaskDraft({ ...base, description: '  一句话介绍  ' }).description).toBe('一句话介绍')
    expect(normalizeMemoryTaskDraft({
      ...base, description: 'x'.repeat(MEMORY_TASK_DESCRIPTION_MAX_LENGTH),
    }).description).toHaveLength(MEMORY_TASK_DESCRIPTION_MAX_LENGTH)
    expect(() => normalizeMemoryTaskDraft({
      ...base, description: 'x'.repeat(MEMORY_TASK_DESCRIPTION_MAX_LENGTH + 1),
    })).toThrow(/description/)
    expect(() => normalizeMemoryTaskDraft({ ...base, description: 42 as never })).toThrow(/description/)
  })

  it('drops a stored trigger when parsing a durable row', () => {
    const parsed = memoryTaskSchema.parse({
      id: 'task-legacy', name: 'T', kind: 'organize', dims: [], types: ['fact'], prompt: 'P',
      trigger: { kind: 'daily', time: '03:00' }, enabled: true, builtin: false, createdAt: 1,
    })
    expect(parsed).not.toHaveProperty('trigger')
    expect(parsed.name).toBe('T')
    expect(parsed.description).toBe('')
  })

  it('keeps a stored description on a durable row', () => {
    const parsed = memoryTaskSchema.parse({
      id: 'task-new', name: 'T', description: '一句话介绍', kind: 'organize', dims: [], types: ['fact'],
      prompt: 'P', enabled: true, builtin: false, createdAt: 1,
    })
    expect(parsed.description).toBe('一句话介绍')
  })
})

describe('retired memory task automation titles', () => {
  it('round-trips the task id through the legacy title prefix only', () => {
    expect(parseMemoryTaskAutomationTaskId('记忆任务:proactive-14 · 超级助手')).toBe('proactive-14')
    expect(parseMemoryTaskAutomationTaskId('记忆任务:proactive-14')).toBe('proactive-14')
    expect(parseMemoryTaskAutomationTaskId('每日备份')).toBeUndefined()
    expect(parseMemoryTaskAutomationTaskId('记忆守护会话 · 超级助手')).toBeUndefined()
  })
})

describe('reconcileBotMemoryTasks', () => {
  it('pauses active legacy per-task automations bound to the bot without touching other schedules', async () => {
    const { face, tasks: stored } = fakeSchedule([
      { id: 'legacy-a', title: '记忆任务:proactive-14 · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
      { id: 'legacy-b', title: '记忆任务:proactive-a1 · Other', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-b' } } },
      { id: 'legacy-paused', title: '记忆任务:proactive-a2 · Helper', prompt: 'p', timing: {}, status: 'paused', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
      { id: 'guardian', title: '记忆守护会话 · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
      { id: 'proactive', title: 'proactive:heartbeat', prompt: 'p', timing: {}, status: 'active', target: { kind: 'session', sessionId: 's' } },
    ])
    const result = await reconcileBotMemoryTasks({ schedule: face, bot: bot(), sessionAgentId: async () => undefined })
    expect(result).toEqual({ paused: ['legacy-a'], failed: [] })
    expect(stored.find(task => task.id === 'legacy-a')!.status).toBe('paused')
    expect(stored.find(task => task.id === 'legacy-b')!.status).toBe('active')
    expect(stored.find(task => task.id === 'guardian')!.status).toBe('active')
    expect(stored.find(task => task.id === 'proactive')!.status).toBe('active')

    const second = await reconcileBotMemoryTasks({ schedule: face, bot: bot() })
    expect(second).toEqual({ paused: [], failed: [] })
  })

  it('resolves delivered session targets through the Session header agentId', async () => {
    const { face, tasks: stored } = fakeSchedule([
      { id: 'sch-delivered', title: '记忆任务:memory-guardian · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'session', sessionId: 'session-delivered' } },
    ])
    const result = await reconcileBotMemoryTasks({
      schedule: face, bot: bot(),
      sessionAgentId: async sessionId => sessionId === 'session-delivered' ? 'bot-a' : 'bot-other',
    })
    expect(result).toEqual({ paused: ['sch-delivered'], failed: [] })
    expect(stored[0]!.status).toBe('paused')
  })

  it('reports a failed pause and keeps going', async () => {
    const { face, tasks: stored } = fakeSchedule([
      { id: 'legacy-a', title: '记忆任务:proactive-14 · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
    ])
    const warnings: string[] = []
    face.edit = async () => ({ code: 'schedule_conflict' })
    const result = await reconcileBotMemoryTasks({
      schedule: face, bot: bot(), logger: { warn: message => { warnings.push(message) } },
    })
    expect(result).toEqual({ paused: [], failed: ['legacy-a'] })
    expect(stored[0]!.status).toBe('active')
    expect(warnings.some(message => message.includes('legacy memory task automation'))).toBe(true)
  })
})

describe('automation cleanup helpers', () => {
  it('deletes only legacy automations of the deleted memory task', async () => {
    const { face, tasks: stored } = fakeSchedule([
      { id: 'a1', title: '记忆任务:proactive-a1 · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
      { id: 'a2', title: '记忆任务:proactive-a2 · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
      { id: 'guardian', title: '记忆守护会话 · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
      { id: 'other', title: '每日备份', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
    ])
    const removed = await deleteMemoryTaskAutomations(face, 'proactive-a1')
    expect(removed).toEqual(['a1'])
    expect(stored.map(task => task.id).sort()).toEqual(['a2', 'guardian', 'other'])
  })

  it('pauses only legacy automations of one agent and leaves other agents and guardian tasks untouched', async () => {
    const { face, tasks: stored } = fakeSchedule([
      { id: 'a1', title: '记忆任务:proactive-a1 · Helper', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-a' } } },
      { id: 'b1', title: '记忆任务:proactive-a1 · Other', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-b' } } },
      { id: 'guardian', title: '记忆守护会话 · Other', prompt: 'p', timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-b' } } },
    ])
    await pauseBotMemoryTaskAutomations(face, 'bot-a')
    expect(stored.find(task => task.id === 'a1')!.status).toBe('paused')
    expect(stored.find(task => task.id === 'b1')!.status).toBe('active')
    expect(stored.find(task => task.id === 'guardian')!.status).toBe('active')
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
