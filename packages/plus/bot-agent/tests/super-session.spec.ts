import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { BUILTIN_BOT_ID, builtinBot } from '../src/builtin.ts'
import { readBaseDocument } from '../src/presets.ts'
import { agentsDomain, EMPTY_SUPER_SESSION, type SuperSessionMarker } from '../src/storage.ts'
import {
  ensureSuperSession,
  setupSuperSession,
  superSessionGreetingPrompt,
  superSessionTitle,
  type SuperSessionHost,
  type SuperSessionScheduleFace,
  type SuperSessionTask,
} from '../src/super-session.ts'
import { callRoute, harness } from './harness.ts'

type CreateRequest = Parameters<SuperSessionScheduleFace['create']>[0]

/** One recording schedule/registry/persistence stand-in for the pure setup rules. */
function fakeHost(options: {
  marker?: SuperSessionMarker
  tasks?: SuperSessionTask[]
  existing?: string[]
  archived?: string[]
  pinFailures?: number
  runResult?: { code?: string }
} = {}) {
  const marker = { value: options.marker ?? EMPTY_SUPER_SESSION }
  let tasks = [...options.tasks ?? []]
  const existing = new Set(options.existing ?? [])
  const calls = {
    created: [] as CreateRequest[],
    run: [] as string[],
    deleted: [] as string[],
    pinned: [] as string[],
    warnings: [] as string[],
  }
  let pinFailures = options.pinFailures ?? 0
  let seq = 0
  const host: SuperSessionHost = {
    bot: builtinBot(0),
    schedule: {
      list: async () => ({ items: tasks }),
      create: async (request) => {
        calls.created.push(request)
        seq += 1
        const task: SuperSessionTask = {
          id: `schedule-${String(seq)}`,
          title: request.title,
          target: { kind: 'new_once', sessionId: `session-created-${String(seq)}` },
        }
        tasks = [...tasks, task]
        return task
      },
      run: async ({ id }) => {
        calls.run.push(id)
        const task = tasks.find(item => item.id === id)
        if (task !== undefined && task.target.kind === 'new_once') {
          const sessionId = task.target.sessionId
          existing.add(sessionId)
          tasks = tasks.map(item => item.id === id
            ? { ...item, target: { kind: 'session' as const, sessionId } }
            : item)
        }
        return options.runResult ?? {}
      },
      edit: async ({ id, action }) => {
        if (action === 'delete') {
          calls.deleted.push(id)
          tasks = tasks.filter(item => item.id !== id)
        }
        return { id, deleted: true }
      },
    },
    registry: {
      list: () => [{ path: '/workspace/default' }],
      archivedSessionIds: options.archived ?? [],
      pinSession: async (sessionId) => {
        if (pinFailures > 0) {
          pinFailures -= 1
          throw new Error('session not stored yet')
        }
        calls.pinned.push(sessionId)
      },
    },
    sessionExists: async sessionId => existing.has(sessionId),
    marker: {
      read: () => marker.value,
      write: async (value) => { marker.value = value },
    },
    logger: { warn: (message) => { calls.warnings.push(message) } },
    sleep: async () => {},
  }
  return { host, calls, marker, tasks: () => tasks }
}

describe('superSessionGreetingPrompt', () => {
  it('is memory-first, introduces the learning super assistant, carries the bot name, and forbids a repeated greeting', () => {
    const prompt = superSessionGreetingPrompt(builtinBot(0))
    expect(prompt).toContain('超级助手')
    expect(prompt).toContain('不断学习、越来越懂你')
    expect(prompt).toContain('memory_search')
    expect(prompt).toContain('称呼')
    expect(prompt).toContain('默认友好称呼')
    expect(prompt).toContain('只发送这一次开场问候')
  })
})

describe('superSessionTitle', () => {
  it('trims and caps the bot name to the schedule title limit', () => {
    const long = builtinBot(0)
    long.name = `  ${'名'.repeat(200)}  `
    expect(superSessionTitle(long)).toBe('名'.repeat(120))
    expect(superSessionTitle(builtinBot(0))).toBe('超级助手')
  })
})

describe('setupSuperSession creation', () => {
  it('creates the preset-bound session, delivers the greeting once, marks it, removes the task, and pins', async () => {
    const { host, calls, marker } = fakeHost()
    const outcome = await setupSuperSession(host)
    expect(outcome.created).toBe(true)
    expect(calls.created).toHaveLength(1)
    expect(calls.created[0]).toMatchObject({
      title: '超级助手',
      timing: { kind: 'after' },
      target: { kind: 'new_once', create: { cwd: '/workspace/default', agentPreset: 'bot-super' } },
    })
    expect(calls.created[0]!.timing.after_seconds).toBeGreaterThan(0)
    expect(calls.created[0]!.prompt).toContain('memory_search')
    expect(calls.run).toEqual(['schedule-1'])
    expect(marker.value.sessionId).toBe(outcome.sessionId)
    expect(marker.value.greetedAt).not.toBe('')
    expect(calls.deleted).toEqual(['schedule-1'])
    expect(calls.pinned).toEqual([outcome.sessionId])
  })

  it('runs a leftover reserved task exactly once instead of creating another', async () => {
    const { host, calls, marker } = fakeHost({
      tasks: [{ id: 'schedule-left', title: '超级助手', target: { kind: 'new_once', sessionId: 'session-reserved' } }],
    })
    const outcome = await setupSuperSession(host)
    expect(outcome).toEqual({ sessionId: 'session-reserved', created: true })
    expect(calls.created).toHaveLength(0)
    expect(calls.run).toEqual(['schedule-left'])
    expect(marker.value.sessionId).toBe('session-reserved')
    expect(calls.deleted).toEqual(['schedule-left'])
  })

  it('adopts a leftover delivered task without re-greeting when the marker is lost', async () => {
    const { host, calls, marker } = fakeHost({
      tasks: [{ id: 'schedule-done', title: '超级助手', target: { kind: 'session', sessionId: 'session-adopted' } }],
      existing: ['session-adopted'],
    })
    const outcome = await setupSuperSession(host)
    expect(outcome).toEqual({ sessionId: 'session-adopted', created: false })
    expect(calls.created).toHaveLength(0)
    expect(calls.run).toHaveLength(0)
    expect(marker.value.sessionId).toBe('session-adopted')
    expect(marker.value.greetedAt).not.toBe('')
    expect(calls.deleted).toEqual(['schedule-done'])
    expect(calls.pinned).toEqual(['session-adopted'])
  })

  it('rejects a non-admitted delivery before writing the marker, so the setup retry re-runs it', async () => {
    const { host, calls, marker } = fakeHost({ runResult: { code: 'schedule_execution_pending' } })
    await expect(setupSuperSession(host)).rejects.toThrow('schedule_execution_pending')
    expect(marker.value).toEqual(EMPTY_SUPER_SESSION)
    expect(calls.deleted).toHaveLength(0)
    expect(calls.pinned).toHaveLength(0)
  })
})

describe('setupSuperSession idempotence', () => {
  it('only pins an existing marked session: no task, no delivery, greeting time unchanged', async () => {
    const greeted = '2026-01-01T00:00:00.000Z'
    const { host, calls, marker } = fakeHost({
      marker: { sessionId: 'session-live', greetedAt: greeted, createdAt: greeted, updatedAt: greeted },
      existing: ['session-live'],
    })
    const outcome = await setupSuperSession(host)
    expect(outcome).toEqual({ sessionId: 'session-live', created: false })
    expect(calls.created).toHaveLength(0)
    expect(calls.run).toHaveLength(0)
    expect(marker.value.greetedAt).toBe(greeted)
    expect(calls.pinned).toEqual(['session-live'])
  })

  it('removes a leftover creation task of the marked session on the upkeep path', async () => {
    const { host, calls } = fakeHost({
      marker: { sessionId: 'session-live', greetedAt: 'T', createdAt: 'T', updatedAt: 'T' },
      existing: ['session-live'],
      tasks: [{ id: 'schedule-leftover', title: '超级助手', target: { kind: 'session', sessionId: 'session-live' } }],
    })
    await setupSuperSession(host)
    expect(calls.deleted).toEqual(['schedule-leftover'])
    expect(calls.run).toHaveLength(0)
  })

  it('recreates a deleted marked session and removes the task targeting the dead id', async () => {
    const { host, calls, marker } = fakeHost({
      marker: { sessionId: 'session-dead', greetedAt: 'T', createdAt: 'T', updatedAt: 'T' },
      tasks: [{ id: 'schedule-dead', title: '超级助手', target: { kind: 'session', sessionId: 'session-dead' } }],
    })
    const outcome = await setupSuperSession(host)
    expect(outcome.created).toBe(true)
    expect(outcome.sessionId).not.toBe('session-dead')
    expect(calls.deleted).toContain('schedule-dead')
    expect(calls.run).toHaveLength(1)
    expect(marker.value.sessionId).toBe(outcome.sessionId)
  })

  it('leaves an archived marked session alone: no pin and no recreation', async () => {
    const { host, calls } = fakeHost({
      marker: { sessionId: 'session-archived', greetedAt: 'T', createdAt: 'T', updatedAt: 'T' },
      existing: ['session-archived'],
      archived: ['session-archived'],
    })
    const outcome = await setupSuperSession(host)
    expect(outcome).toEqual({ sessionId: 'session-archived', created: false })
    expect(calls.pinned).toHaveLength(0)
    expect(calls.created).toHaveLength(0)
  })
})

describe('setupSuperSession pin retry', () => {
  it('retries the pin while persistence catches up', async () => {
    const { host, calls } = fakeHost({ pinFailures: 2 })
    const outcome = await setupSuperSession(host)
    expect(calls.pinned).toEqual([outcome.sessionId])
    expect(calls.warnings.filter(message => message.includes('pin attempt'))).toHaveLength(2)
  })

  it('warns after the pin retries are exhausted and keeps the marked session', async () => {
    const { host, calls, marker } = fakeHost({ pinFailures: 99 })
    const outcome = await setupSuperSession(host)
    expect(outcome.created).toBe(true)
    expect(marker.value.sessionId).toBe(outcome.sessionId)
    expect(calls.pinned).toHaveLength(0)
    expect(calls.warnings.some(message => message.includes('was not pinned after retries'))).toBe(true)
  })
})

/** One recording schedule stub whose run models the session creation and delivery. */
function scheduleStub(stored: Set<string>) {
  const tasks: SuperSessionTask[] = []
  const created: CreateRequest[] = []
  const run: string[] = []
  const deleted: string[] = []
  let seq = 0
  const face: SuperSessionScheduleFace = {
    list: async () => ({ items: tasks }),
    create: async (request) => {
      created.push(request)
      seq += 1
      const task: SuperSessionTask = {
        id: `schedule-${String(seq)}`,
        title: request.title,
        target: { kind: 'new_once', sessionId: `session-stub-${String(seq)}` },
      }
      tasks.push(task)
      return task
    },
    run: async ({ id }) => {
      run.push(id)
      const index = tasks.findIndex(task => task.id === id)
      const task = tasks[index]
      if (task !== undefined && task.target.kind === 'new_once') {
        stored.add(task.target.sessionId)
        tasks[index] = { ...task, target: { kind: 'session', sessionId: task.target.sessionId } }
      }
      return {}
    },
    edit: async ({ id, action }) => {
      if (action === 'delete') {
        deleted.push(id)
        const index = tasks.findIndex(task => task.id === id)
        if (index >= 0) tasks.splice(index, 1)
      }
      return { id, deleted: true }
    },
  }
  return { face, created, run, deleted }
}

describe('ensureSuperSession over the real composition', () => {
  let ctx: Context
  let routes: WebRoute[]
  let stored: Set<string>
  let schedule: ReturnType<typeof scheduleStub>
  let pinned: string[]

  const mountServices = async (child: Context): Promise<void> => {
    child.provide('schedule', schedule.face as never)
    child.provide('workspaceRegistry', {
      list: () => [{ id: 'ws-1', path: '/workspace/default' }],
      archivedSessionIds: [],
      pinSession: async (sessionId: string) => { pinned.push(sessionId) },
    } as never)
    child.provide('sessionPersistence', {
      stat: async (sessionId: string) => stored.has(sessionId) ? { header: {} } : undefined,
    } as never)
  }

  const openDomain = (): Domain<typeof agentsDomain> =>
    ctx.storageDomain.get('agents') as unknown as Domain<typeof agentsDomain>

  beforeEach(async () => {
    stored = new Set()
    schedule = scheduleStub(stored)
    pinned = []
    ;({ ctx, routes } = await harness(mountServices))
    // Preset registration is the last boot step; waiting it out settles the boot.
    await readBaseDocument(ctx, BUILTIN_BOT_ID, 10_000)
  })
  afterEach(async () => { await ctx.fiber.dispose() })

  it('creates the preset-bound session once, persists the marker, and never re-greets on the next setup', async () => {
    const domain = openDomain()
    const first = await ensureSuperSession(ctx, domain)
    expect(first?.created).toBe(true)
    expect(schedule.created).toHaveLength(1)
    expect(schedule.created[0]).toMatchObject({
      title: '超级助手',
      target: { kind: 'new_once', create: { cwd: '/workspace/default', agentPreset: 'bot-super' } },
    })
    expect(schedule.created[0]!.prompt).toContain('memory_search')
    expect(schedule.run).toHaveLength(1)
    expect(schedule.deleted).toHaveLength(1)
    expect(pinned).toEqual([first!.sessionId])
    expect(domain.global.get().sessionId).toBe(first!.sessionId)
    expect(domain.global.get().greetedAt).not.toBe('')

    const second = await ensureSuperSession(ctx, domain)
    expect(second).toEqual({ sessionId: first!.sessionId, created: false })
    expect(schedule.created).toHaveLength(1)
    expect(schedule.run).toHaveLength(1)
  })

  it('reads a marker stored before boot and only pins the seeded session', async () => {
    await ctx.fiber.dispose()
    ;({ ctx } = await harness(async (child) => {
      const domain = await child.storageDomain.open(agentsDomain)
      await domain.global.set({
        sessionId: 'session-seeded',
        greetedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      })
      await domain.close()
      mountServices(child)
    }))
    await readBaseDocument(ctx, BUILTIN_BOT_ID, 10_000)
    stored.add('session-seeded')
    const outcome = await ensureSuperSession(ctx, openDomain())
    expect(outcome).toEqual({ sessionId: 'session-seeded', created: false })
    expect(schedule.created).toHaveLength(0)
    expect(schedule.run).toHaveLength(0)
    expect(pinned).toEqual(['session-seeded'])
  })

  it('creates no session for a custom bot; the one creation serves the built-in only', async () => {
    const created = await callRoute(routes, 'create', {
      name: 'Helper', avatar: 'robot', preset: { identity: 'I am Helper', duties: '', workStyle: '', replyStyle: '' },
    })
    expect(created.status).toBe(200)
    expect(schedule.created).toHaveLength(0)
    const outcome = await ensureSuperSession(ctx, openDomain())
    expect(outcome?.created).toBe(true)
    expect(schedule.created).toHaveLength(1)
    expect(schedule.created[0]!.target.create.agentPreset).toBe('bot-super')
  })

  it('returns undefined while the schedule or workspace service is absent', async () => {
    await ctx.fiber.dispose()
    ;({ ctx } = await harness())
    await readBaseDocument(ctx, BUILTIN_BOT_ID, 10_000)
    expect(await ensureSuperSession(ctx, openDomain())).toBeUndefined()
  })

  it('stops the deferred setup on dispose', async () => {
    await ctx.fiber.dispose()
    await new Promise((resolve) => { setTimeout(resolve, 3_200) })
    expect(schedule.created).toHaveLength(0)
    expect(schedule.run).toHaveLength(0)
  }, 10_000)
})
