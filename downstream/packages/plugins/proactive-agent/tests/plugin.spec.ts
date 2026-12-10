/**
 * Plugin wiring: the enable-switch linkage (pause/resume + skill flag + write
 * gating + toggle summary), the settings watch, tool gating, and the
 * return-briefing trigger on the first user message after ≥6h silence.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, isSessionCwdConflict, type Config, type ToggleResult } from '../src/index.ts'
import { ProactiveDirectory } from '../src/directory.ts'

interface FakeTask {
  id: string
  title: string
  status: 'active' | 'paused'
  target: { kind: string; sessionId?: string }
}

interface RegisteredTool {
  name: string
  execute: (args: Record<string, unknown>, exec?: { agent?: { id: string } }) => Promise<unknown>
}

interface RegisteredProvider {
  name: string
  list: () => Promise<Array<Record<string, unknown>>>
  get: () => Promise<Record<string, unknown> & { content: string }>
}

function makeHost(settingsValue: { enabled: boolean }, options: { lazyServices?: boolean; lazyController?: boolean } = {}) {
  const tasks: FakeTask[] = []
  let nextId = 1
  let nextSession = 1
  // The real host starts optional services lazily; this variant reproduces the
  // F1 deployment where schedule/sessionController/sessions are absent at apply.
  let servicesReady = !options.lazyServices
  // sessionController can lag the schedule service even after it appears.
  let controllerReady = !options.lazyController
  // The real host surface is sessionController.create (SessionCreateRequest):
  // the reserved id is a request field and the answer names the effective id.
  const sessionCreate = vi.fn(async (request: { sessionId?: string; cwd?: string; agentPreset?: string }) => ({
    sessionId: request.sessionId ?? 'session-created',
  }))
  const followup = vi.fn()
  const flush = vi.fn(async () => true)
  const warns: Array<{ message: string; error?: unknown }> = []
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const disposers: Array<() => void> = []
  const tools: RegisteredTool[] = []
  const providers: RegisteredProvider[] = []
  const provided = new Map<string, unknown>()
  const schedule = {
    list: async () => ({ items: tasks.map(task => ({ ...task })) }),
    create: vi.fn(async (request: { title: string; target: { kind: string; sessionId?: string } }) => {
      const id = `sch-${nextId++}`
      const target = request.target.kind === 'new_once'
        ? { kind: 'new_once', sessionId: `session-heartbeat-${nextSession++}` }
        : { kind: 'session', sessionId: request.target.sessionId }
      tasks.push({ id, title: request.title, status: 'active', target })
      return { id, target }
    }),
    edit: vi.fn(async (request: { id: string; patch: { active?: boolean; target?: { kind: string; sessionId: string } } }) => {
      const task = tasks.find(candidate => candidate.id === request.id)
      if (task === undefined) return { code: 'schedule_not_found' }
      if (request.patch.active !== undefined) task.status = request.patch.active ? 'active' : 'paused'
      if (request.patch.target !== undefined) task.target = { ...request.patch.target }
      return { id: task.id }
    }),
  }
  const ctx = {
    get(name: string): unknown {
      switch (name) {
        case 'schedule': return servicesReady ? schedule : undefined
        case 'sessionController':
          return servicesReady && controllerReady ? {
            create: sessionCreate,
            resolveAgent: async () => ({ agent: { status: 'idle', followup, session: { id: 'target' } } }),
          } : undefined
        case 'agents':
          return { get: () => undefined, withoutInitiator: <T,>(operation: () => T): T => operation() }
        case 'sessions': return servicesReady ? { flush } : undefined
        case 'settings': return { describe: () => [{ ns: 'proactive', value: { ...settingsValue } }] }
        case 'agentPresets': return { composedPreset: () => 'standard' }
        default: return undefined
      }
    },
    on(name: string, fn: (...args: unknown[]) => void) {
      const list = listeners.get(name) ?? []
      list.push(fn)
      listeners.set(name, list)
      return () => { listeners.set(name, (listeners.get(name) ?? []).filter(candidate => candidate !== fn)) }
    },
    effect(setup: () => () => void) { disposers.push(setup()) },
    provide(name: string, value: unknown) { provided.set(name, value) },
    skills: { registerProvider: (create: () => RegisteredProvider) => { providers.push(create()); return () => undefined } },
    tools: { register: (tool: RegisteredTool) => { tools.push(tool); return () => undefined } },
    logger: { info: () => {}, warn: (message: unknown, error?: unknown) => { warns.push({ message: String(message), error }) } },
  }
  const fire = (name: string, ...args: unknown[]): void => {
    for (const fn of listeners.get(name) ?? []) fn(...args)
  }
  const dispose = (): void => { for (const disposer of disposers) disposer() }
  const tool = (name: string): RegisteredTool => {
    const found = tools.find(candidate => candidate.name === name)
    if (found === undefined) throw new Error(`tool ${name} not registered`)
    return found
  }
  const activateServices = (): void => { servicesReady = true }
  const activateController = (): void => { controllerReady = true }
  return { ctx, tasks, schedule, sessionCreate, followup, flush, fire, dispose, tool, providers, provided, settingsValue, warns, activateServices, activateController }
}

type Host = ReturnType<typeof makeHost>

/** Real-timer settle: only Date is faked, so fs and the event loop stay live. */
const settle = (ms = 80): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

let root: string
let host: Host
let config: Config
let directory: ProactiveDirectory

const service = (h: Host): {
  applyEnabled(enabled: boolean): Promise<ToggleResult>
  isEnabled(): boolean
  heartbeatSessionId(): string | undefined
  listScheduleIds(): Promise<string[]>
} => h.provided.get('proactiveAgent') as never

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'))
  root = await mkdtemp(join(tmpdir(), 'proactive-plugin-'))
  host = makeHost({ enabled: true })
  config = { enabled: true, usersRoot: root, userId: 'local', cwd: '/workspace', enabledTasks: ['A1', 'A2', 'B1', '14'], archiveDays: 90 }
  directory = new ProactiveDirectory(join(root, 'local', 'proactive-agent'))
})

afterEach(async () => {
  host.dispose()
  vi.useRealTimers()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
})

async function mount(h: Host = host, c: Config = config): Promise<void> {
  apply(h.ctx as never, c)
  await settle()
}

describe('startup reconciliation', () => {
  it('creates five proactive schedules on one claimed resident session', async () => {
    await mount()
    expect(host.tasks).toHaveLength(5)
    const sessionId = service(host).heartbeatSessionId()
    expect(sessionId).toMatch(/^session-heartbeat-/)
    expect(host.sessionCreate).toHaveBeenCalledWith(expect.objectContaining({ sessionId, cwd: '/workspace' }))
    for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId })
    expect(await service(host).listScheduleIds()).toHaveLength(5)
  })

  it('registers the skill and both tools', async () => {
    await mount()
    expect(host.providers.map(provider => provider.name)).toEqual(['proactive-agent'])
    const entry = (await host.providers[0].list())[0]
    expect(entry.name).toBe('proactive-agent')
    expect((entry.invocation as { modelInvocable: boolean }).modelInvocable).toBe(true)
    expect((await host.providers[0].get()).content).toContain('# proactive-agent')
    expect(() => host.tool('proactive_deliver')).not.toThrow()
    expect(() => host.tool('proactive_ledger')).not.toThrow()
  })
})

describe('enable-switch linkage', () => {
  it('off pauses every proactive schedule, disables the skill, gates writes, and records the toggle', async () => {
    await mount()
    await directory.ensureLayout()
    const proposal = await directory.writeProposal({ task: 'B1', type: 'design', threadRef: 't', slug: 'kept', body: '保留' })
    const result = await service(host).applyEnabled(false)
    expect(result.changed).toBe(true)
    expect(result.paused).toHaveLength(5)
    expect(host.tasks.every(task => task.status === 'paused')).toBe(true)
    expect(service(host).isEnabled()).toBe(false)
    const entry = (await host.providers[0].list())[0]
    expect((entry.invocation as { modelInvocable: boolean }).modelInvocable).toBe(false)
    // Writes refused.
    await expect(host.tool('proactive_ledger').execute({ action: 'summary', task: 'B1', received: 'r', did: 'd', delivery: 'n/a' }))
      .rejects.toThrow('disabled')
    await expect(host.tool('proactive_ledger').execute({ action: 'proposal', task: 'B1', type: 'design', thread_ref: 't', slug: 'new', body: 'b' }))
      .rejects.toThrow('disabled')
    await expect(host.tool('proactive_deliver').execute({ session_id: 'user-1', text: 'x' }, { agent: { id: 'heartbeat' } }))
      .rejects.toThrow('disabled')
    // Existing proposals stay queryable; user feedback still records.
    const active = JSON.parse((await host.tool('proactive_ledger').execute({ action: 'active' }) as { result: string }).result) as Array<{ id: string }>
    expect(active.map(item => item.id)).toEqual([proposal.frontmatter.id])
    await host.tool('proactive_ledger').execute({ action: 'feedback', id: proposal.frontmatter.id, feedback: 'adopted' })
    // The toggle itself is recorded in summary.
    const summaries = await directory.listSummaries()
    expect(summaries.some(record => record.meta.task === 'toggle' && record.meta.outcome === 'toggle')).toBe(true)
  })

  it('on resumes schedules, re-enables the skill, and restores writes', async () => {
    await mount()
    await service(host).applyEnabled(false)
    const result = await service(host).applyEnabled(true)
    expect(result.changed).toBe(true)
    expect(result.resumed).toHaveLength(5)
    expect(host.tasks.every(task => task.status === 'active')).toBe(true)
    const entry = (await host.providers[0].list())[0]
    expect((entry.invocation as { modelInvocable: boolean }).modelInvocable).toBe(true)
    const written = await host.tool('proactive_ledger').execute({ action: 'summary', task: 'B1', received: 'r', did: 'd', delivery: 'n/a' }) as { result: string }
    expect(written.result).toMatch(/^summary\//)
  })

  it('is idempotent: applying the same state changes nothing and writes no summary', async () => {
    await mount()
    const before = (await directory.listSummaries()).length
    const result = await service(host).applyEnabled(true)
    expect(result.changed).toBe(false)
    expect((await directory.listSummaries()).length).toBe(before)
  })

  it('same-day same-direction toggles keep distinct audit files (no overwrite)', async () => {
    await mount()
    await service(host).applyEnabled(false)
    vi.setSystemTime(new Date('2026-12-09T12:00:05Z'))
    await service(host).applyEnabled(true)
    vi.setSystemTime(new Date('2026-12-09T12:00:10Z'))
    await service(host).applyEnabled(false)
    const toggles = (await directory.listSummaries()).filter(record => record.meta.task === 'toggle')
    expect(toggles).toHaveLength(3)
    const paths = toggles.map(record => record.relPath)
    expect(new Set(paths).size).toBe(3)
    expect(paths.every(path => /^summary\/2026-12-09-toggle-(on|off)-\d{6}\.md$/.test(path))).toBe(true)
    const index = await readFile(directory.path('summary', 'index.md'), 'utf8')
    const rows = index.split('\n').filter(line => line.includes('| toggle |'))
    expect(rows).toHaveLength(3)
  })

  it('follows the settings document-updated event without a manual call', async () => {
    await mount()
    host.settingsValue.enabled = false
    host.fire('settings/document-updated', 'proactive', 2)
    await settle()
    expect(service(host).isEnabled()).toBe(false)
    expect(host.tasks.every(task => task.status === 'paused')).toBe(true)
    host.settingsValue.enabled = true
    host.fire('settings/document-updated', 'proactive', 3)
    await settle()
    expect(host.tasks.every(task => task.status === 'active')).toBe(true)
  })

  it('a disabled startup pauses leftovers without creating the directory', async () => {
    host.settingsValue.enabled = false
    host.tasks.push({ id: 'sch-left', title: 'proactive:heartbeat', status: 'active', target: { kind: 'session', sessionId: 'session-old' } })
    await mount()
    expect(host.tasks[0].status).toBe('paused')
    expect(host.schedule.create).not.toHaveBeenCalled()
    await expect(readFile(join(root, 'local', 'proactive-agent', 'summary', 'index.md'), 'utf8')).rejects.toThrow()
  })
})

describe('lazy host services (F1 regression)', () => {
  it('toggle off→on creates the five proactive schedules when services started after apply', async () => {
    host = makeHost({ enabled: true }, { lazyServices: true })
    await mount()
    expect(host.tasks).toHaveLength(0)
    await service(host).applyEnabled(false)
    host.activateServices()
    const result = await service(host).applyEnabled(true)
    expect(result.changed).toBe(true)
    expect(host.tasks).toHaveLength(5)
    expect(host.tasks.every(task => task.title.startsWith('proactive:'))).toBe(true)
    expect(host.tasks.every(task => task.status === 'active')).toBe(true)
    const sessionId = service(host).heartbeatSessionId()
    expect(sessionId).toMatch(/^session-heartbeat-/)
    for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId })
    expect(host.sessionCreate).toHaveBeenCalledWith(expect.objectContaining({ sessionId, cwd: '/workspace' }))
  })

  it('startup retry reconciles once the late schedule service appears, without any toggle', async () => {
    host = makeHost({ enabled: true }, { lazyServices: true })
    await mount()
    expect(host.tasks).toHaveLength(0)
    setTimeout(() => host.activateServices(), 100)
    await settle(2400)
    expect(host.tasks).toHaveLength(5)
    expect(service(host).heartbeatSessionId()).toMatch(/^session-heartbeat-/)
  })

  it('a toggle while services are still absent warns instead of failing silently, and still records the toggle', async () => {
    host = makeHost({ enabled: true }, { lazyServices: true })
    await mount()
    await service(host).applyEnabled(false)
    expect(host.warns.some(entry => entry.message.includes('schedule service unavailable'))).toBe(true)
    const summaries = await directory.listSummaries()
    expect(summaries.some(record => record.meta.task === 'toggle')).toBe(true)
  })

  it('delivery resolves services lazily too: refused before readiness, working after', async () => {
    host = makeHost({ enabled: true }, { lazyServices: true })
    await mount()
    await expect(host.tool('proactive_deliver').execute({ session_id: 'user-1', text: 'x' }, { agent: { id: 'heartbeat' } }))
      .rejects.toThrow('requires sessionController and sessions services')
    host.activateServices()
    await service(host).applyEnabled(false)
    await service(host).applyEnabled(true)
    const delivered = await host.tool('proactive_deliver').execute({ session_id: 'user-1', text: 'x' }, { agent: { id: 'heartbeat' } }) as { outcome: string }
    expect(delivered.outcome).toBe('delivered')
    expect(host.followup).toHaveBeenCalledTimes(1)
  })

  it('a failing schedule.create surfaces a warn, never a silent no-op', async () => {
    host.schedule.create.mockRejectedValue(new Error('schedule store down'))
    await mount()
    expect(host.tasks).toHaveLength(0)
    expect(host.warns.some(entry => entry.message.includes('schedule reconciliation failed'))).toBe(true)
    await service(host).applyEnabled(false)
    await service(host).applyEnabled(true)
    expect(host.warns.filter(entry => entry.message.includes('schedule reconciliation failed')).length).toBeGreaterThanOrEqual(2)
    const summaries = await directory.listSummaries()
    expect(summaries.some(record => record.meta.task === 'toggle')).toBe(true)
  })

  it('guardian and ordinary schedules are never touched by the toggle', async () => {
    await mount()
    host.tasks.push(
      { id: 'sch-guardian', title: '记忆守护 dream', status: 'active', target: { kind: 'session', sessionId: 's-guardian' } },
      { id: 'sch-user', title: '我的提醒', status: 'active', target: { kind: 'session', sessionId: 's-user' } },
    )
    await service(host).applyEnabled(false)
    expect(host.tasks.filter(task => task.title.startsWith('proactive:')).every(task => task.status === 'paused')).toBe(true)
    expect(host.tasks.find(task => task.id === 'sch-guardian')?.status).toBe('active')
    expect(host.tasks.find(task => task.id === 'sch-user')?.status).toBe('active')
    await service(host).applyEnabled(true)
    expect(host.tasks.filter(task => task.title.startsWith('proactive:')).every(task => task.status === 'active')).toBe(true)
    expect(host.tasks.find(task => task.id === 'sch-guardian')?.status).toBe('active')
    expect(host.tasks.find(task => task.id === 'sch-user')?.status).toBe('active')
  })

  it('a failed session claim warns on both sinks, keeps the reservation, and the retry builds all five', async () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      host.sessionCreate.mockRejectedValue(new Error('session store refused'))
      await mount()
      // Heartbeat exists on its new_once reservation; nothing targets a missing session.
      expect(host.tasks).toHaveLength(1)
      expect(host.tasks[0].target.kind).toBe('new_once')
      expect(service(host).heartbeatSessionId()).toBeUndefined()
      expect(host.warns.some(entry => entry.message.includes('claiming heartbeat session'))).toBe(true)
      // The console sink carries the same warn into runtime.log.
      expect(consoleWarn.mock.calls.some(call => String(call[0]).includes('[proactive-agent]') && String(call[1]).includes('claiming heartbeat session'))).toBe(true)
      host.sessionCreate.mockImplementation(async request => ({ sessionId: request.sessionId ?? 'session-created' }))
      await settle(2400)
      expect(host.tasks).toHaveLength(5)
      const sessionId = service(host).heartbeatSessionId()
      expect(sessionId).toMatch(/^session-heartbeat-/)
      for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId })
    } finally {
      consoleWarn.mockRestore()
    }
  })

  it('startup reconciles in stages when sessionController lags the schedule service', async () => {
    host = makeHost({ enabled: true }, { lazyController: true })
    await mount()
    expect(host.tasks).toHaveLength(1)
    expect(host.tasks[0].target.kind).toBe('new_once')
    expect(host.warns.some(entry => entry.message.includes('sessionController unavailable'))).toBe(true)
    host.activateController()
    await settle(2400)
    expect(host.tasks).toHaveLength(5)
    const sessionId = service(host).heartbeatSessionId()
    for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId })
  })

  it('one failing task create leaves the other four built and names the failure', async () => {
    const create = host.schedule.create as ReturnType<typeof vi.fn>
    const original = create.getMockImplementation()!
    create.mockImplementation(async (request: { title: string }) => {
      if (request.title === 'proactive:digest') throw new Error('schedule store down')
      return original(request)
    })
    await mount()
    expect(host.tasks.map(task => task.title)).toEqual([
      'proactive:heartbeat', 'proactive:friction', 'proactive:idle-planner', 'proactive:A2',
    ])
    expect(host.warns.some(entry => entry.message.includes('proactive:digest reconcile failed'))).toBe(true)
  })
})

describe('cross-release resident replacement', () => {
  const PROACTIVE_TITLES = ['proactive:heartbeat', 'proactive:digest', 'proactive:friction', 'proactive:idle-planner', 'proactive:A2']
  const staleRows = (sessionId = 'session-old-release'): void => {
    for (const title of PROACTIVE_TITLES) {
      host.tasks.push({ id: `sch-${title}`, title, status: 'active', target: { kind: 'session', sessionId } })
    }
  }
  // The real refusal: RemoteError session/conflict from ApiSessionCwdConflict.
  const conflictCreate = (freshId = 'session-fresh-release'): void => {
    host.sessionCreate.mockImplementation(async (request: { sessionId?: string; cwd?: string }) => {
      if (request.sessionId === 'session-old-release') {
        throw Object.assign(
          new Error('session "session-old-release" belongs to "/root/.dsh/releases/plus/plus-183", not "/root/.dsh/releases/plus/plus-184"'),
          { code: 'session/conflict' },
        )
      }
      return { sessionId: request.sessionId ?? freshId }
    })
  }
  const freshClaims = (): unknown[][] => host.sessionCreate.mock.calls.filter(([request]) => (request as { sessionId?: string }).sessionId === undefined)

  it('boot: a stale cross-release reservation is abandoned, a fresh resident claimed, all five rows retargeted, old id archived in summary', async () => {
    staleRows()
    conflictCreate()
    await mount()
    expect(host.tasks).toHaveLength(5)
    for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId: 'session-fresh-release' })
    expect(service(host).heartbeatSessionId()).toBe('session-fresh-release')
    // The fresh claim carries the current cwd and no stale sessionId.
    expect(freshClaims()).toHaveLength(1)
    expect(host.sessionCreate).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/workspace' }))
    expect(host.warns.some(entry => entry.message.includes('claiming a fresh resident session'))).toBe(true)
    // The replacement is persisted: old id archived (留档不删), refusal on disk.
    const replacements = (await directory.listSummaries()).filter(record => record.meta.task === 'resident')
    expect(replacements).toHaveLength(1)
    const body = await readFile(directory.path(replacements[0].relPath), 'utf8')
    expect(body).toContain('session-old-release')
    expect(body).toContain('session-fresh-release')
    expect(body).toContain('belongs to')
    expect(body).toContain('留档不删')
  })

  it('ownership match reuses the resident: no fresh claim, no replacement summary, no retarget', async () => {
    staleRows('session-mine')
    conflictCreate()
    await mount()
    expect(host.tasks).toHaveLength(5)
    for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId: 'session-mine' })
    expect(service(host).heartbeatSessionId()).toBe('session-mine')
    expect(freshClaims()).toHaveLength(0)
    expect(host.schedule.edit).not.toHaveBeenCalled()
    expect((await directory.listSummaries()).some(record => record.meta.task === 'resident')).toBe(false)
  })

  it('a failed retarget retry reuses the replacement instead of leaking another fresh session', async () => {
    staleRows()
    conflictCreate()
    const edit = host.schedule.edit as ReturnType<typeof vi.fn>
    const originalEdit = edit.getMockImplementation()!
    let refusedOnce = false
    edit.mockImplementation(async (request: { id: string; patch: { target?: { sessionId: string } } }) => {
      if (!refusedOnce && request.id === 'sch-proactive:heartbeat' && request.patch.target !== undefined) {
        refusedOnce = true
        return { code: 'store_down' }
      }
      return originalEdit(request)
    })
    await mount()
    // First pass claimed one fresh resident; the heartbeat retarget was refused.
    expect(freshClaims()).toHaveLength(1)
    await settle(2400)
    expect(host.tasks).toHaveLength(5)
    for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId: 'session-fresh-release' })
    // The retry reused the remembered replacement — still exactly one fresh claim.
    expect(freshClaims()).toHaveLength(1)
  })

  it('the off→on path replaces the stale resident the same way', async () => {
    host.settingsValue.enabled = false
    staleRows()
    conflictCreate()
    await mount()
    expect(host.tasks.every(task => task.status === 'paused')).toBe(true)
    host.settingsValue.enabled = true
    host.fire('settings/document-updated', 'proactive', 2)
    await settle()
    expect(host.tasks).toHaveLength(5)
    for (const task of host.tasks) {
      expect(task.target).toEqual({ kind: 'session', sessionId: 'session-fresh-release' })
      expect(task.status).toBe('active')
    }
    expect(service(host).heartbeatSessionId()).toBe('session-fresh-release')
    expect((await directory.listSummaries()).some(record => record.meta.task === 'resident')).toBe(true)
  })

  it('isSessionCwdConflict recognizes the code and message shapes, not generic failures', () => {
    expect(isSessionCwdConflict(Object.assign(new Error('x'), { code: 'session/conflict' }))).toBe(true)
    expect(isSessionCwdConflict(new Error('session "s" belongs to "/a", not "/b"'))).toBe(true)
    expect(isSessionCwdConflict(new Error('session "s" records no cwd and cannot be adopted for "/b"'))).toBe(true)
    expect(isSessionCwdConflict(new Error('session store refused'))).toBe(false)
    expect(isSessionCwdConflict(Object.assign(new Error('busy'), { code: 'session/agent-busy' }))).toBe(false)
    expect(isSessionCwdConflict(undefined)).toBe(false)
  })
})

describe('ledger tool', () => {
  it('writes proposals and summaries, reads the cursor, and dedupes by task/thread', async () => {
    await mount()
    const created = JSON.parse((await host.tool('proactive_ledger').execute({
      action: 'proposal', task: 'B1', type: 'design', thread_ref: 'thread-1', slug: 'draft', body: '# 草案',
    }) as { result: string }).result) as { id: string; path: string }
    expect(created.path).toMatch(/^proposals\/design\//)
    const dupes = JSON.parse((await host.tool('proactive_ledger').execute({ action: 'active', task: 'B1', thread_ref: 'thread-1' }) as { result: string }).result) as unknown[]
    expect(dupes).toHaveLength(1)
    await host.tool('proactive_ledger').execute({ action: 'cursor_write', timestamp: '2026-12-09T11:30:00.000Z' })
    const cursor = JSON.parse((await host.tool('proactive_ledger').execute({ action: 'cursor_read' }) as { result: string }).result) as { cursor: string }
    expect(cursor.cursor).toBe('2026-12-09T11:30:00.000Z')
    await host.tool('proactive_ledger').execute({ action: 'summary', task: 'heartbeat', received: 'r', did: 'd', delivery: 'n/a', tokens: 5 })
    const summaries = JSON.parse((await host.tool('proactive_ledger').execute({ action: 'summaries', since: '2026-12-09T00:00:00.000Z' }) as { result: string }).result) as Array<{ task: string }>
    expect(summaries.map(record => record.task)).toContain('heartbeat')
  })
})

describe('return briefing', () => {
  const userMessage = (sessionId: string): void => {
    host.fire('session/event', { id: sessionId, header: {} }, { type: 'user/message', data: { source: { kind: 'user' } } })
  }

  it('delivers one aggregated page on the first user message after ≥6h silence', async () => {
    await mount()
    await directory.writeProposal({ task: 'B1', type: 'design', threadRef: 't', slug: 'waiting', body: '等拍板' })
    userMessage('user-session')
    await settle()
    expect(host.followup).not.toHaveBeenCalled()
    vi.setSystemTime(new Date('2026-12-09T19:30:00Z'))
    userMessage('user-session')
    await settle()
    expect(host.followup).toHaveBeenCalledTimes(1)
    const message = host.followup.mock.calls[0][0] as { source: { kind: string; senderSessionId: string }; content: Array<{ text: string }> }
    expect(message.source.kind).toBe('agent-message')
    expect(message.source.senderSessionId).toBe(service(host).heartbeatSessionId())
    expect(message.content[0].text).toContain('回归简报')
    expect(message.content[0].text).toContain('waiting')
    const summaries = await directory.listSummaries()
    expect(summaries.some(record => record.meta.task === 'briefing')).toBe(true)
  })

  it('a same-day second return merges instead of delivering another page', async () => {
    await mount()
    await directory.writeProposal({ task: 'B1', type: 'design', threadRef: 't', slug: 'waiting', body: '等拍板' })
    vi.setSystemTime(new Date('2026-12-09T00:30:00Z'))
    userMessage('user-session')
    await settle()
    vi.setSystemTime(new Date('2026-12-09T08:00:00Z'))
    userMessage('user-session')
    await settle()
    expect(host.followup).toHaveBeenCalledTimes(1)
    vi.setSystemTime(new Date('2026-12-09T15:00:00Z'))
    userMessage('user-session')
    await settle()
    expect(host.followup).toHaveBeenCalledTimes(1)
  })

  it('no active proposals means no empty briefing', async () => {
    await mount()
    userMessage('user-session')
    vi.setSystemTime(new Date('2026-12-09T19:30:00Z'))
    userMessage('user-session')
    await settle()
    expect(host.followup).not.toHaveBeenCalled()
  })

  it('disabled proactive never briefs', async () => {
    await mount()
    await directory.writeProposal({ task: 'B1', type: 'design', threadRef: 't', slug: 'waiting', body: '等拍板' })
    await service(host).applyEnabled(false)
    userMessage('user-session')
    vi.setSystemTime(new Date('2026-12-09T19:30:00Z'))
    userMessage('user-session')
    await settle()
    expect(host.followup).not.toHaveBeenCalled()
  })

  it('ignores non-user sources and the heartbeat session itself', async () => {
    await mount()
    await directory.writeProposal({ task: 'B1', type: 'design', threadRef: 't', slug: 'waiting', body: '等拍板' })
    host.fire('session/event', { id: 'user-session', header: {} }, { type: 'user/message', data: { source: { kind: 'schedule' } } })
    vi.setSystemTime(new Date('2026-12-09T19:30:00Z'))
    host.fire('session/event', { id: 'user-session', header: {} }, { type: 'user/message', data: { source: { kind: 'schedule' } } })
    await settle()
    expect(host.followup).not.toHaveBeenCalled()
  })
})
