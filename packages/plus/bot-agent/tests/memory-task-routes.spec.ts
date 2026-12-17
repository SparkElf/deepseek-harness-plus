import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { brandString } from '@deepseek-ai/dsh-brand'
import { callRoute, harness } from './harness.ts'
import { BUILTIN_BOT_ID } from '../src/builtin.ts'
import { DEFAULT_MEMORY_POLICY_TASK_IDS, type BotWire, type MemoryTaskWire } from '../src/api.ts'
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
    const bot = (await callRoute(routes, 'get', { id: BUILTIN_BOT_ID })).json.bot as BotWire
    expect(bot.memoryPolicy).toEqual({ proactive: true, taskIds: [...DEFAULT_MEMORY_POLICY_TASK_IDS] })
  })

  it('creates, updates, and deletes a user memory task', async () => {
    const created = await callRoute(routes, 'memory-task-create', {
      name: '我的整理', kind: 'organize', dims: [], types: ['fact'], prompt: '整理事实',
      trigger: { kind: 'daily', time: '04:00' },
    })
    expect(created.status).toBe(200)
    const task = created.json.task as MemoryTaskWire
    expect(task).toMatchObject({ builtin: false, name: '我的整理', enabled: true })
    expect(task.id).toMatch(/^task-/)

    const updated = await callRoute(routes, 'memory-task-update', {
      id: task.id, name: '我的整理 2', kind: 'organize', dims: [], types: ['fact', 'sop'],
      prompt: '整理事实与 SOP', trigger: { kind: 'weekly', weekday: 1, time: '04:30' }, enabled: false,
    })
    expect(updated.status).toBe(200)
    expect((updated.json.task as MemoryTaskWire)).toMatchObject({
      name: '我的整理 2', enabled: false, trigger: { kind: 'weekly', weekday: 1, time: '04:30' },
    })

    const removed = await callRoute(routes, 'memory-task-delete', { id: task.id })
    expect(removed.status).toBe(200)
    const list = (await callRoute(routes, 'memory-task-list')).json.tasks as MemoryTaskWire[]
    expect(list.some(item => item.id === task.id)).toBe(false)
  })

  it('refuses a built-in update/delete and copies a built-in into an editable user task', async () => {
    expect((await callRoute(routes, 'memory-task-update', {
      id: 'memory-guardian', name: 'x', kind: 'organize', dims: [], types: ['fact'], prompt: 'p',
      trigger: { kind: 'daily', time: '03:00' },
    })).status).toBe(403)
    expect((await callRoute(routes, 'memory-task-delete', { id: 'memory-guardian' })).status).toBe(403)
    const copied = await callRoute(routes, 'memory-task-copy', { id: 'memory-guardian' })
    expect(copied.status).toBe(200)
    const task = copied.json.task as MemoryTaskWire
    expect(task.builtin).toBe(false)
    expect(task.id).not.toBe('memory-guardian')
    expect(task.name).toBe('记忆守护（整理）')
    expect((await callRoute(routes, 'memory-task-update', {
      ...task, name: '我的守护', kind: task.kind, dims: task.dims, types: task.types, prompt: task.prompt, trigger: task.trigger,
    })).status).toBe(200)
  })

  it('validates a bad draft with a 400 error message', async () => {
    const response = await callRoute(routes, 'memory-task-create', {
      name: '', kind: 'perception', dims: [], types: [], prompt: 'p', trigger: { kind: 'daily', time: '08:00' },
    })
    expect(response.status).toBe(400)
    expect(String(response.json.error)).toMatch(/name/)
  })
})

describe('bot policy reconciliation through routes', () => {
  it('creates bound automations on bot create and reconciles on policy update', async () => {
    const created = await callRoute(routes, 'create', {
      ...draft('Helper'),
      memoryPolicy: { proactive: true, taskIds: ['memory-guardian', 'proactive-heartbeat'] },
    })
    expect(created.status).toBe(200)
    const bot = created.json.bot as BotWire
    expect(bot.memoryPolicy).toEqual({ proactive: true, taskIds: ['memory-guardian', 'proactive-heartbeat'] })
    expect(schedule.created.map(task => task.title.split(' · ')[0]).sort()).toEqual([
      '记忆任务:memory-guardian', '记忆任务:proactive-heartbeat',
    ])

    const updated = await callRoute(routes, 'update', {
      id: bot.id, ...draft('Helper'), memoryPolicy: { proactive: false, taskIds: ['proactive-heartbeat'] },
    })
    expect(updated.status).toBe(200)
    const heartbeat = schedule.tasks.find(task => task.title.startsWith('记忆任务:proactive-heartbeat'))!
    expect(heartbeat.status).toBe('paused')
    const guardian = schedule.tasks.find(task => task.title.startsWith('记忆任务:memory-guardian'))!
    expect(guardian.status).toBe('paused')
  })

  it('keeps the stored memory policy when an update omits it', async () => {
    const created = await callRoute(routes, 'create', {
      ...draft('Helper'), memoryPolicy: { proactive: false, taskIds: [] },
    })
    const bot = created.json.bot as BotWire
    const updated = await callRoute(routes, 'update', { id: bot.id, ...draft('Renamed') })
    expect((updated.json.bot as BotWire).memoryPolicy).toEqual({ proactive: false, taskIds: [] })
  })

  it('syncs a task edit to bound automations and unbinds/cleans on deletion', async () => {
    const task = (await callRoute(routes, 'memory-task-create', {
      name: '自定义抽取', kind: 'extract', dims: [], types: ['fact'], prompt: '第一版提示词',
      trigger: { kind: 'daily', time: '05:00' },
    })).json.task as MemoryTaskWire
    const created = await callRoute(routes, 'create', {
      ...draft('Helper'), memoryPolicy: { proactive: true, taskIds: [task.id] },
    })
    const bot = created.json.bot as BotWire
    const automation = schedule.tasks.find(item => item.title.startsWith(`记忆任务:${task.id}`))!
    expect(automation.prompt).toBe('第一版提示词')
    expect(automation.timing).toEqual({ kind: 'daily', daily: { time: '05:00:00', time_zone: 'Asia/Shanghai' } })

    await callRoute(routes, 'memory-task-update', {
      id: task.id, name: '自定义抽取', kind: 'extract', dims: [], types: ['fact'], prompt: '第二版提示词',
      trigger: { kind: 'daily', time: '06:00' },
    })
    expect(automation.prompt).toBe('第二版提示词')
    expect(automation.timing).toEqual({ kind: 'daily', daily: { time: '06:00:00', time_zone: 'Asia/Shanghai' } })

    await callRoute(routes, 'memory-task-delete', { id: task.id })
    expect(schedule.tasks.some(item => item.title.startsWith(`记忆任务:${task.id}`))).toBe(false)
    const stored = (await callRoute(routes, 'get', { id: bot.id })).json.bot as BotWire
    expect(stored.memoryPolicy?.taskIds).toEqual([])
  })

  it('reconciles an existing bot missing memoryPolicy on boot with the default policy', async () => {
    await ctx.fiber.dispose()
    const bootSchedule = scheduleStub()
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
      expect(bootSchedule.created.some(task => task.target.create?.agentId === 'bot-legacy')).toBe(true)
    }, { timeout: 8_000 })
    const titles = bootSchedule.created
      .filter(task => task.target.create?.agentId === 'bot-legacy')
      .map(task => task.title.split(' · ')[0])
    expect(titles.sort()).toEqual([
      '记忆任务:memory-guardian',
      '记忆任务:proactive-14',
      '记忆任务:proactive-a1',
      '记忆任务:proactive-a2',
      '记忆任务:proactive-b1',
      '记忆任务:proactive-heartbeat',
    ])
  })
})
