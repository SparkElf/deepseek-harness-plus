import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { brandString } from '@deepseek-ai/dsh-brand'
import { callRoute, harness } from './harness.ts'
import { BUILTIN_BOT_ID } from '../src/builtin.ts'
import { DEFAULT_MEMORY_POLICY_TASK_IDS, type BotWire, type MemoryTaskWire } from '../src/api.ts'
import { BUILTIN_MEMORY_TASKS } from '../src/memory-tasks.ts'
import { agentsDomain, botSchema, type BotId } from '../src/storage.ts'

interface StoredScheduleTask {
  id: string
  title: string
  prompt: string
  timing: unknown
  status: 'active' | 'paused'
  target: { kind: string; sessionId?: string; create?: { cwd?: string; agentId?: string } }
}

function scheduleStub() {
  const tasks: StoredScheduleTask[] = []
  const created: StoredScheduleTask[] = []
  let seq = 0
  return {
    tasks,
    created,
    service: {
      list: async () => ({ items: tasks.map(task => ({ id: task.id, title: task.title, status: task.status, target: task.target })), total: tasks.length }),
      create: async (request: { title: string; prompt: string; timing: unknown; target: { kind: 'new_once'; create: { cwd: string; agentId: string } } }) => {
        seq += 1
        const task: StoredScheduleTask = {
          id: `sch-${String(seq)}`, title: request.title, prompt: request.prompt, timing: request.timing, status: 'active',
          target: { kind: 'new_once', sessionId: `session-${String(seq)}`, create: request.target.create },
        }
        tasks.push(task)
        created.push(task)
        return task
      },
      edit: async (request: { id: string; action: string; patch?: { active?: boolean; prompt?: string; timing?: unknown } }) => {
        const task = tasks.find(candidate => candidate.id === request.id)
        if (task === undefined) return { code: 'schedule_not_found' }
        if (request.action === 'delete') {
          tasks.splice(tasks.indexOf(task), 1)
          return { id: task.id, deleted: true }
        }
        if (request.patch?.active !== undefined) task.status = request.patch.active ? 'active' : 'paused'
        if (request.patch?.prompt !== undefined) task.prompt = request.patch.prompt
        if (request.patch?.timing !== undefined) task.timing = request.patch.timing
        return { id: task.id }
      },
    },
  }
}

let ctx: Context
let routes: WebRoute[]
let schedule: ReturnType<typeof scheduleStub>

beforeEach(async () => {
  schedule = scheduleStub()
  ;({ ctx, routes } = await harness())
  ctx.provide('schedule', schedule.service as never)
})
afterEach(async () => { await ctx.fiber.dispose() })

const draft = (name: string) => ({
  name, avatar: 'robot', preset: { identity: 'I am ' + name, duties: 'D', workStyle: '', replyStyle: '' },
})

describe('memory task API', () => {
  it('lists read-only built-ins and exposes the default bot policy', async () => {
    const { status, json } = await callRoute(routes, 'memory-task-list')
    expect(status).toBe(200)
    const tasks = json.tasks as MemoryTaskWire[]
    expect(tasks.length).toBe(28)
    expect(tasks.every(task => task.builtin)).toBe(true)
    expect(tasks.every(task => task.description.trim() !== '')).toBe(true)
    const bot = (await callRoute(routes, 'get', { id: BUILTIN_BOT_ID })).json.bot as BotWire
    expect(bot.memoryPolicy).toEqual({ proactive: true, taskIds: [...DEFAULT_MEMORY_POLICY_TASK_IDS] })
  })

  it('exposes per-agent proactive task prompts for one consolidated schedule', async () => {
    const service = ctx.get('botAgent') as {
      listProactiveAgents: () => Array<{ id: string; name: string; proactive: boolean; tasks: Array<{ id: string; name: string; prompt: string }> }>
    }
    const agents = service.listProactiveAgents()
    const superAgent = agents.find(agent => agent.id === BUILTIN_BOT_ID)
    expect(superAgent?.name).toBe('超级助手')
    expect(superAgent?.proactive).toBe(true)
    const taskIds = superAgent?.tasks.map(task => task.id) ?? []
    expect(taskIds).toContain('proactive-heartbeat')
    expect(taskIds).toContain('proactive-14')
    expect(taskIds).not.toContain('memory-guardian')
    expect(superAgent?.tasks.every(task => task.prompt.trim().length > 0)).toBe(true)
  })

  it('creates, updates, and deletes a user memory task', async () => {
    const created = await callRoute(routes, 'memory-task-create', {
      name: '我的整理', description: '  整理记忆里的关键事实  ', kind: 'organize', dims: [], types: ['fact'], prompt: '整理事实',
    })
    expect(created.status).toBe(200)
    const task = created.json.task as MemoryTaskWire
    expect(task).toMatchObject({ builtin: false, name: '我的整理', description: '整理记忆里的关键事实', enabled: true })
    expect(task.id).toMatch(/^task-/)

    const updated = await callRoute(routes, 'memory-task-update', {
      id: task.id, name: '我的整理 2', description: '更新后的一句话介绍', kind: 'organize', dims: [], types: ['fact', 'sop'],
      prompt: '整理事实与 SOP', enabled: false,
    })
    expect(updated.status).toBe(200)
    expect((updated.json.task as MemoryTaskWire)).toMatchObject({
      name: '我的整理 2', description: '更新后的一句话介绍', enabled: false,
    })
    expect(updated.json.task).not.toHaveProperty('trigger')

    const keptDescription = await callRoute(routes, 'memory-task-update', {
      id: task.id, name: '我的整理 3', kind: 'organize', dims: [], types: ['fact', 'sop'],
      prompt: '整理事实与 SOP', enabled: false,
    })
    expect(keptDescription.status).toBe(200)
    expect((keptDescription.json.task as MemoryTaskWire).description).toBe('更新后的一句话介绍')

    const removed = await callRoute(routes, 'memory-task-delete', { id: task.id })
    expect(removed.status).toBe(200)
    const list = (await callRoute(routes, 'memory-task-list')).json.tasks as MemoryTaskWire[]
    expect(list.some(item => item.id === task.id)).toBe(false)
  })

  it('refuses a built-in update/delete and copies a built-in into an editable user task', async () => {
    expect((await callRoute(routes, 'memory-task-update', {
      id: 'memory-guardian', name: 'x', kind: 'organize', dims: [], types: ['fact'], prompt: 'p',
    })).status).toBe(403)
    expect((await callRoute(routes, 'memory-task-delete', { id: 'memory-guardian' })).status).toBe(403)
    const copied = await callRoute(routes, 'memory-task-copy', { id: 'memory-guardian' })
    expect(copied.status).toBe(200)
    const task = copied.json.task as MemoryTaskWire
    expect(task.builtin).toBe(false)
    expect(task.id).not.toBe('memory-guardian')
    expect(task.name).toBe('记忆守护（整理）')
    expect(task.description).toBe(BUILTIN_MEMORY_TASKS.find(item => item.id === 'memory-guardian')?.description)
    expect((await callRoute(routes, 'memory-task-update', {
      ...task, name: '我的守护', kind: task.kind, dims: task.dims, types: task.types, prompt: task.prompt,
    })).status).toBe(200)
  })

  it('validates a bad draft with a 400 error message', async () => {
    const response = await callRoute(routes, 'memory-task-create', {
      name: '', kind: 'perception', dims: [], types: [], prompt: 'p',
    })
    expect(response.status).toBe(400)
    expect(String(response.json.error)).toMatch(/name/)
  })
})

describe('bot policy reconciliation through routes', () => {
  it('creates no per-task automations and pauses legacy ones on policy update', async () => {
    const created = await callRoute(routes, 'create', {
      ...draft('Helper'),
      memoryPolicy: { proactive: true, taskIds: ['memory-guardian', 'proactive-heartbeat'] },
    })
    expect(created.status).toBe(200)
    const bot = created.json.bot as BotWire
    expect(bot.memoryPolicy).toEqual({ proactive: true, taskIds: ['memory-guardian', 'proactive-heartbeat'] })
    expect(schedule.created).toEqual([])
    schedule.tasks.push(
      {
        id: 'legacy-helper', title: '记忆任务:proactive-heartbeat · Helper', prompt: 'p', timing: {},
        status: 'active', target: { kind: 'new_once', create: { agentId: bot.id } },
      },
      {
        id: 'guardian-helper', title: '记忆守护会话 · Helper', prompt: 'p', timing: {},
        status: 'active', target: { kind: 'new_once', create: { agentId: bot.id } },
      },
      {
        id: 'legacy-other', title: '记忆任务:proactive-heartbeat · Other', prompt: 'p', timing: {},
        status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-other' } },
      },
    )

    const updated = await callRoute(routes, 'update', {
      id: bot.id, ...draft('Helper'), memoryPolicy: { proactive: false, taskIds: ['proactive-heartbeat'] },
    })
    expect(updated.status).toBe(200)
    expect(schedule.tasks.find(task => task.id === 'legacy-helper')!.status).toBe('paused')
    expect(schedule.tasks.find(task => task.id === 'guardian-helper')!.status).toBe('active')
    expect(schedule.tasks.find(task => task.id === 'legacy-other')!.status).toBe('active')
    expect(schedule.created).toEqual([])
  })

  it('keeps the stored memory policy when an update omits it', async () => {
    const created = await callRoute(routes, 'create', {
      ...draft('Helper'), memoryPolicy: { proactive: false, taskIds: [] },
    })
    const bot = created.json.bot as BotWire
    const updated = await callRoute(routes, 'update', { id: bot.id, ...draft('Renamed') })
    expect((updated.json.bot as BotWire).memoryPolicy).toEqual({ proactive: false, taskIds: [] })
  })

  it('edits a task without scheduling and cleans its legacy automation on deletion', async () => {
    const task = (await callRoute(routes, 'memory-task-create', {
      name: '自定义抽取', kind: 'extract', dims: [], types: ['fact'], prompt: '第一版提示词',
    })).json.task as MemoryTaskWire
    const created = await callRoute(routes, 'create', {
      ...draft('Helper'), memoryPolicy: { proactive: true, taskIds: [task.id] },
    })
    const bot = created.json.bot as BotWire
    expect(schedule.created).toEqual([])
    schedule.tasks.push({
      id: 'legacy-task', title: `记忆任务:${task.id} · Helper`, prompt: '第一版提示词',
      timing: {}, status: 'active', target: { kind: 'new_once', create: { agentId: bot.id } },
    })

    await callRoute(routes, 'memory-task-update', {
      id: task.id, name: '自定义抽取', kind: 'extract', dims: [], types: ['fact'], prompt: '第二版提示词',
    })
    const listed = (await callRoute(routes, 'memory-task-list')).json.tasks as MemoryTaskWire[]
    expect(listed.find(item => item.id === task.id)?.prompt).toBe('第二版提示词')
    expect(schedule.created).toEqual([])

    await callRoute(routes, 'memory-task-delete', { id: task.id })
    expect(schedule.tasks.some(item => item.id === 'legacy-task')).toBe(false)
    const stored = (await callRoute(routes, 'get', { id: bot.id })).json.bot as BotWire
    expect(stored.memoryPolicy?.taskIds).toEqual([])
  })

  it('pauses legacy per-task automations on boot and leaves proactive schedules untouched', async () => {
    await ctx.fiber.dispose()
    const bootSchedule = scheduleStub()
    bootSchedule.tasks.push(
      {
        id: 'legacy-legacy', title: '记忆任务:proactive-14 · Legacy', prompt: 'p', timing: {},
        status: 'active', target: { kind: 'new_once', create: { agentId: 'bot-legacy' } },
      },
      {
        id: 'proactive-heartbeat', title: 'proactive:heartbeat', prompt: 'p', timing: {},
        status: 'active', target: { kind: 'session', sessionId: 'session-proactive' },
      },
    )
    const booted = await harness(async (child) => {
      child.provide('schedule', bootSchedule.service as never)
      const domain = await child.storageDomain.open(agentsDomain)
      const legacy = botSchema.parse({
        id: brandString<BotId>('bot-legacy'), name: 'Legacy', avatar: 'robot',
        preset: { identity: '', duties: '', workStyle: '', replyStyle: '' }, createdAt: 1,
      })
      await domain.table('bots').put(legacy.id, legacy)
      await domain.close()
    })
    ctx = booted.ctx
    routes = booted.routes
    await vi.waitFor(() => {
      expect(bootSchedule.tasks.find(task => task.id === 'legacy-legacy')!.status).toBe('paused')
    }, { timeout: 8_000 })
    expect(bootSchedule.created).toEqual([])
    expect(bootSchedule.tasks.find(task => task.id === 'proactive-heartbeat')!.status).toBe('active')
    const bot = (await callRoute(routes, 'get', { id: 'bot-legacy' })).json.bot as BotWire
    expect(bot.memoryPolicy).toEqual({ proactive: true, taskIds: [...DEFAULT_MEMORY_POLICY_TASK_IDS] })
  })
})
