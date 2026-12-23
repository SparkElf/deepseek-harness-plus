/**
 * Schedule reconciliation: one resident session, the proactive: title set,
 * per-task rrule frequencies, enabledTasks filtering, and the enable-switch
 * pause/resume that never touches guardian or user schedules.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_ENABLED_TASKS, PROACTIVE_SCHEDULES, PROACTIVE_TITLE_PREFIX,
  isProactiveTitle, reconcileProactiveSchedules, setProactiveSchedulesActive,
  type ScheduleFace,
} from '../src/schedules.ts'

interface FakeTask {
  id: string
  title: string
  prompt: string
  rrule: string
  status: 'active' | 'paused'
  target: { kind: string; sessionId?: string; create?: { cwd: string; agentId?: string } }
}

function fakeSchedule(initial: FakeTask[] = []) {
  const tasks = [...initial]
  let nextId = 1
  let nextSession = 1
  const face: ScheduleFace = {
    list: async () => ({ items: tasks.map(task => ({ id: task.id, title: task.title, status: task.status, target: task.target })) }),
    create: vi.fn(async request => {
      const id = `sch-${nextId++}`
      const target = request.target.kind === 'new_once'
        ? { kind: 'new_once', sessionId: `session-reserved-${nextSession++}`, create: request.target.create }
        : { kind: 'session', sessionId: request.target.sessionId }
      tasks.push({ id, title: request.title, prompt: request.prompt, rrule: request.timing.rrule, status: 'active', target })
      return { id, target }
    }),
    edit: vi.fn(async request => {
      const task = tasks.find(candidate => candidate.id === request.id)
      if (task === undefined) return { code: 'schedule_not_found' }
      if (request.patch.active !== undefined) task.status = request.patch.active ? 'active' : 'paused'
      if (request.patch.target !== undefined) task.target = { kind: 'session', sessionId: request.patch.target.sessionId }
      if (request.patch.prompt !== undefined) task.prompt = request.patch.prompt
      if (request.patch.timing !== undefined) task.rrule = request.patch.timing.rrule
      return { id: task.id }
    }),
  }
  return { face, tasks }
}

function deps(face: ScheduleFace, overrides: Partial<Parameters<typeof reconcileProactiveSchedules>[0]> = {}) {
  return {
    schedule: face,
    ensureSession: vi.fn(async (sessionId: string) => sessionId),
    cwd: '/workspace',
    enabledTasks: [...DEFAULT_ENABLED_TASKS],
    enabled: true,
    ...overrides,
  }
}

describe('title identification', () => {
  it('matches only the proactive: prefix', () => {
    expect(isProactiveTitle('proactive:heartbeat')).toBe(true)
    expect(isProactiveTitle('proactive:digest')).toBe(true)
    expect(isProactiveTitle('记忆守护会话')).toBe(false)
    expect(isProactiveTitle('每日提醒')).toBe(false)
    expect(isProactiveTitle('my proactive: thing')).toBe(false)
  })

  it('the default set is heartbeat + four personal-edition tasks', () => {
    expect(PROACTIVE_SCHEDULES.map(spec => spec.title)).toEqual([
      'proactive:heartbeat', 'proactive:digest', 'proactive:friction', 'proactive:idle-planner', 'proactive:A2',
    ])
    expect(DEFAULT_ENABLED_TASKS).toEqual(['A1', 'A2', 'B1', '14'])
  })

  it('each spec carries its own rrule frequency and a one-sentence prompt', () => {
    const byKey = Object.fromEntries(PROACTIVE_SCHEDULES.map(spec => [spec.key, spec]))
    expect(byKey.heartbeat.rrule).toContain('FREQ=MINUTELY;INTERVAL=30')
    expect(byKey.digest.rrule).toContain('FREQ=DAILY;BYHOUR=8;BYMINUTE=30')
    expect(byKey.friction.rrule).toContain('FREQ=DAILY;BYHOUR=21;BYMINUTE=30')
    expect(byKey['idle-planner'].rrule).toContain('FREQ=DAILY;BYHOUR=3;BYMINUTE=0')
    expect(byKey.A2.rrule).toContain('FREQ=WEEKLY;BYDAY=SU;BYHOUR=20;BYMINUTE=30')
    for (const spec of PROACTIVE_SCHEDULES) {
      expect(spec.title.startsWith(PROACTIVE_TITLE_PREFIX)).toBe(true)
      expect(spec.prompt).toContain('proactive-agent 技能')
      expect(spec.prompt.length).toBeLessThan(200)
    }
  })
})

describe('reconcile', () => {
  it('creates the heartbeat via new_once, claims the session, and targets every schedule at it', async () => {
    const { face, tasks } = fakeSchedule()
    const d = deps(face)
    const result = await reconcileProactiveSchedules(d)
    expect(result.created).toHaveLength(5)
    expect(d.ensureSession).toHaveBeenCalledWith(result.heartbeatSessionId)
    expect(result.heartbeatSessionId).toMatch(/^session-reserved-/)
    for (const task of tasks) {
      expect(task.target).toEqual({ kind: 'session', sessionId: result.heartbeatSessionId })
      expect(task.status).toBe('active')
    }
    expect(result.retargeted).toContain('proactive:heartbeat')
  })

  it('is idempotent: a second pass creates nothing and retargets nothing', async () => {
    const { face } = fakeSchedule()
    const d = deps(face)
    await reconcileProactiveSchedules(d)
    const second = await reconcileProactiveSchedules(d)
    expect(second.created).toEqual([])
    expect(second.retargeted).toEqual([])
    expect(second.paused).toEqual([])
    expect(second.resumed).toEqual([])
    expect(face.create).toHaveBeenCalledTimes(5)
  })

  it('adopts an existing delivered heartbeat session instead of reserving a new one', async () => {
    const { face, tasks } = fakeSchedule([
      { id: 'sch-old', title: 'proactive:heartbeat', prompt: 'p', rrule: 'r', status: 'active', target: { kind: 'session', sessionId: 'session-existing' } },
    ])
    const result = await reconcileProactiveSchedules(deps(face))
    expect(result.heartbeatSessionId).toBe('session-existing')
    expect(result.created).toHaveLength(4)
    expect(tasks.every(task => task.target.sessionId === 'session-existing')).toBe(true)
  })

  it('disabled tasks get no schedule; an existing one is paused', async () => {
    const { face, tasks } = fakeSchedule([
      { id: 'sch-a2', title: 'proactive:A2', prompt: 'p', rrule: 'r', status: 'active', target: { kind: 'session', sessionId: 'session-reserved-1' } },
    ])
    const result = await reconcileProactiveSchedules(deps(face, { enabledTasks: ['14'] }))
    expect(result.created).toEqual(['proactive:heartbeat', 'proactive:digest'])
    expect(tasks.find(task => task.title === 'proactive:A2')?.status).toBe('paused')
    expect(result.paused).toContain('proactive:A2')
    expect(tasks.some(task => task.title === 'proactive:friction')).toBe(false)
  })

  it('master switch off pauses every proactive schedule including the heartbeat', async () => {
    const { face, tasks } = fakeSchedule()
    const result = await reconcileProactiveSchedules(deps(face, { enabled: false }))
    expect(tasks.every(task => task.status === 'paused')).toBe(true)
    expect(result.paused).toHaveLength(5)
  })

  it('retargets a drifted schedule back to the resident session', async () => {
    const { face, tasks } = fakeSchedule([
      { id: 'sch-h', title: 'proactive:heartbeat', prompt: 'p', rrule: 'r', status: 'active', target: { kind: 'session', sessionId: 'session-reserved-1' } },
      { id: 'sch-d', title: 'proactive:digest', prompt: 'p', rrule: 'r', status: 'active', target: { kind: 'session', sessionId: 'session-drifted' } },
    ])
    const result = await reconcileProactiveSchedules(deps(face))
    expect(result.retargeted).toContain('proactive:digest')
    expect(tasks.find(task => task.id === 'sch-d')?.target.sessionId).toBe('session-reserved-1')
  })

  it('a failed claim defers the set: heartbeat keeps its reservation, nothing targets a missing session', async () => {
    const { face, tasks } = fakeSchedule()
    const warns: string[] = []
    const d = deps(face, {
      ensureSession: vi.fn(async () => undefined),
      logger: { warn: message => { warns.push(message) } },
    })
    const result = await reconcileProactiveSchedules(d)
    expect(result.heartbeatSessionId).toBe('')
    expect(result.failed).toContain('proactive:heartbeat')
    expect(result.created).toEqual(['proactive:heartbeat'])
    expect(tasks).toHaveLength(1)
    expect(tasks[0].target.kind).toBe('new_once')
    expect(warns.some(message => message.includes('not claimed'))).toBe(true)
  })

  it('one task create failure never aborts the rest of the set', async () => {
    const { face, tasks } = fakeSchedule()
    const warns: string[] = []
    const create = face.create as ReturnType<typeof vi.fn>
    create.mockImplementation(async (request: { title: string; target: { kind: string; sessionId?: string } }) => {
      if (request.title === 'proactive:digest') throw new Error('schedule store down')
      const id = `sch-${tasks.length + 1}`
      const target = request.target.kind === 'new_once'
        ? { kind: 'new_once', sessionId: 'session-reserved-1' }
        : { kind: 'session', sessionId: request.target.sessionId }
      tasks.push({ id, title: request.title, prompt: 'p', rrule: 'r', status: 'active', target })
      return { id, target }
    })
    const result = await reconcileProactiveSchedules(deps(face, {
      logger: { warn: message => { warns.push(message) } },
    }))
    expect(result.failed).toEqual(['proactive:digest'])
    expect(result.created).toEqual(['proactive:heartbeat', 'proactive:friction', 'proactive:idle-planner', 'proactive:A2'])
    expect(tasks.map(task => task.title)).toEqual([
      'proactive:heartbeat', 'proactive:friction', 'proactive:idle-planner', 'proactive:A2',
    ])
    expect(warns.some(message => message.includes('proactive:digest reconcile failed'))).toBe(true)
  })

  it('targets the effective id when the claim answers a different session', async () => {
    const { face, tasks } = fakeSchedule()
    const result = await reconcileProactiveSchedules(deps(face, {
      ensureSession: vi.fn(async () => 'session-effective'),
    }))
    expect(result.heartbeatSessionId).toBe('session-effective')
    expect(result.created).toHaveLength(5)
    for (const task of tasks) {
      expect(task.target).toEqual({ kind: 'session', sessionId: 'session-effective' })
    }
  })

  it('a replacement claim retargets all five persisted rows without creating duplicates (cross-release shape)', async () => {
    const titles = ['proactive:heartbeat', 'proactive:digest', 'proactive:friction', 'proactive:idle-planner', 'proactive:A2']
    const { face, tasks } = fakeSchedule(titles.map((title, index) => ({
      id: `sch-${index}`, title, prompt: 'p', rrule: 'r', status: 'active' as const,
      target: { kind: 'session', sessionId: 'session-old-release' },
    })))
    const result = await reconcileProactiveSchedules(deps(face, {
      ensureSession: vi.fn(async () => 'session-fresh-release'),
    }))
    expect(result.heartbeatSessionId).toBe('session-fresh-release')
    expect(result.created).toEqual([])
    expect(result.retargeted).toHaveLength(5)
    expect(result.failed).toEqual([])
    for (const task of tasks) {
      expect(task.target).toEqual({ kind: 'session', sessionId: 'session-fresh-release' })
    }
  })
})


describe('per-agent consolidated schedules', () => {
  const agents = [
    {
      id: 'bot-super',
      name: '超级助手',
      proactive: true,
      tasks: [
        { id: 'proactive-heartbeat', name: '主动感知心跳', prompt: '心跳提示词' },
        { id: 'proactive-14', name: '晨间简报', prompt: '晨间简报提示词' },
      ],
    },
    {
      id: 'bot-off',
      name: '停用智能体',
      proactive: false,
      tasks: [{ id: 'proactive-heartbeat', name: '主动感知心跳', prompt: '停用提示词' }],
    },
  ]

  it('creates one merged schedule per agent, pauses the legacy global set, and binds the target to the agent', async () => {
    const { face, tasks } = fakeSchedule([
      { id: 'legacy', title: 'proactive:heartbeat', prompt: 'old', rrule: 'r', status: 'active', target: { kind: 'session', sessionId: 'old' } },
    ])
    const result = await reconcileProactiveSchedules({ ...deps(face), agents })
    expect(result.mode).toBe('per-agent')
    expect(result.created).toEqual(['proactive:agent:bot-super'])
    expect(result.paused).toContain('proactive:heartbeat')
    const created = tasks.find(task => task.title === 'proactive:agent:bot-super')
    expect(created?.prompt).toContain('心跳提示词')
    expect(created?.prompt).toContain('晨间简报提示词')
    expect(created?.prompt).toContain('每天本地时间 08:30')
    expect(created?.target.create?.agentId).toBe('bot-super')
    expect(created?.status).toBe('active')
    expect(tasks.find(task => task.title === 'proactive:heartbeat')?.status).toBe('paused')
  })

  it('updates the merged prompt in place and is idempotent', async () => {
    const { face, tasks } = fakeSchedule()
    await reconcileProactiveSchedules({ ...deps(face), agents })
    const secondAgents = agents.map(agent => agent.id === 'bot-super'
      ? { ...agent, tasks: [...agent.tasks, { id: 'proactive-a1', name: '重复提及', prompt: '新增任务提示词' }] }
      : agent)
    const second = await reconcileProactiveSchedules({ ...deps(face), agents: secondAgents })
    expect(second.created).toEqual([])
    expect(face.create).toHaveBeenCalledTimes(1)
    expect(tasks.find(task => task.title === 'proactive:agent:bot-super')?.prompt).toContain('新增任务提示词')
    expect(tasks.filter(task => task.title.startsWith('proactive:agent:'))).toHaveLength(1)
  })

  it('pauses the agent schedule when its proactive switch is off', async () => {
    const { face, tasks } = fakeSchedule()
    await reconcileProactiveSchedules({ ...deps(face), agents })
    const pausedAgents = agents.map(agent => agent.id === 'bot-super' ? { ...agent, proactive: false } : agent)
    const result = await reconcileProactiveSchedules({ ...deps(face), agents: pausedAgents })
    expect(result.paused).toContain('proactive:agent:bot-super')
    expect(tasks.find(task => task.title === 'proactive:agent:bot-super')?.status).toBe('paused')
  })
})

describe('setProactiveSchedulesActive', () => {
  it('pauses only proactive: titles, never guardian or user schedules', async () => {
    const { face, tasks } = fakeSchedule([
      { id: 'sch-h', title: 'proactive:heartbeat', prompt: 'p', rrule: 'r', status: 'active', target: { kind: 'session', sessionId: 's1' } },
      { id: 'sch-d', title: 'proactive:digest', prompt: 'p', rrule: 'r', status: 'active', target: { kind: 'session', sessionId: 's1' } },
      { id: 'sch-g', title: '记忆守护会话', prompt: 'p', rrule: 'r', status: 'active', target: { kind: 'session', sessionId: 'g1' } },
      { id: 'sch-u', title: '用户每日提醒', prompt: 'p', rrule: 'r', status: 'active', target: { kind: 'session', sessionId: 'u1' } },
    ])
    const changed = await setProactiveSchedulesActive(face, false)
    expect(changed.sort()).toEqual(['sch-d', 'sch-h'])
    expect(tasks.find(task => task.id === 'sch-g')?.status).toBe('active')
    expect(tasks.find(task => task.id === 'sch-u')?.status).toBe('active')
  })

  it('is idempotent and resumes symmetrically', async () => {
    const { face } = fakeSchedule([
      { id: 'sch-h', title: 'proactive:heartbeat', prompt: 'p', rrule: 'r', status: 'paused', target: { kind: 'session', sessionId: 's1' } },
    ])
    expect(await setProactiveSchedulesActive(face, false)).toEqual([])
    expect(await setProactiveSchedulesActive(face, true)).toEqual(['sch-h'])
    expect(await setProactiveSchedulesActive(face, true)).toEqual([])
  })
})
