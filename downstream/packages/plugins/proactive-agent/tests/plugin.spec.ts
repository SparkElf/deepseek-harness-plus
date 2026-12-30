/**
 * Plugin wiring: the enable-switch linkage (pause/resume + skill flag + write
 * gating + toggle summary), the settings watch, tool gating, and the
 * return-briefing trigger on the first user message after ≥6h silence.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, RESIDENT_PRESET, RESIDENT_SESSION_TITLE, type Config, type ToggleResult } from '../src/index.ts'
import { ProactiveDirectory } from '../src/directory.ts'

interface FakeTask {
  id: string
  title: string
  status: 'active' | 'paused'
  target: { kind: string; sessionId?: string }
}

interface RegisteredTool {
  name: string
  execute: (args: Record<string, unknown>, exec?: { agent?: { id: string; session?: { header?: { agentId?: string } } } }) => Promise<unknown>
}

interface RegisteredProvider {
  name: string
  list: () => Promise<Array<Record<string, unknown>>>
  get: () => Promise<Record<string, unknown> & { content: string }>
}

function makeHost(settingsValue: { enabled: boolean }, options: { lazyServices?: boolean; lazyController?: boolean; noWorkspaceRegistry?: boolean } = {}) {
  const tasks: FakeTask[] = []
  let nextId = 1
  let nextSession = 1
  // The real host starts optional services lazily; this variant reproduces the
  // F1 deployment where schedule/sessionController/sessions are absent at apply.
  let servicesReady = !options.lazyServices
  // sessionController can lag the schedule service even after it appears.
  let controllerReady = !options.lazyController
  const followup = vi.fn()
  const flush = vi.fn(async () => true)
  // Host-faithful session store: create stores under the requested id (or mints
  // one when absent); resolveAgent resumes stored ids regardless of cwd and
  // answers session/not-found for unknown ids. The delivery targets used across
  // this suite start stored.
  const storedSessions = new Set<string>(['user-1', 'user-session'])
  const sessionCwds = new Map<string, string>([['user-1', '/workspace'], ['user-session', '/workspace']])
  const liveAgents = new Map<string, { status: string; session: { id: string }; followup: typeof followup }>()
  const sessionCreate = vi.fn(async (request: { sessionId?: string; cwd?: string; agentPreset?: string; agentId?: string }) => {
    const sessionId = request.sessionId ?? 'session-created'
    storedSessions.add(sessionId)
    sessionCwds.set(sessionId, request.cwd ?? process.cwd())
    liveAgents.set(sessionId, { status: 'idle', session: { id: sessionId }, followup })
    return { sessionId }
  })
  const resolveAgent = vi.fn(async (sessionId: string) => {
    if (!storedSessions.has(sessionId)) {
      return { error: Object.assign(new Error(`session "${sessionId}" not found`), { code: 'session/not-found' }) }
    }
    const agent = { status: 'idle', session: { id: sessionId }, followup }
    liveAgents.set(sessionId, agent)
    return { agent }
  })
  // Workspace registry fake: attachSession admits only a session whose recorded
  // cwd equals the workspace path (the host's membership validation).
  const workspaceMembers = new Map<string, string[]>()
  const pinnedSessionIds: string[] = []
  const registry = {
    workspaces: [{ defaultEnvironmentId: '/stable/projects', title: 'projects' }] as Array<{ defaultEnvironmentId: string; title: string }>,
    defaultWorkspace: { defaultEnvironmentId: '/stable/projects' } as { defaultEnvironmentId: string } | undefined,
    archivedSessionIds: [] as string[],
    environments: { mainDirectory: (id: string): string => id },
    list(): Array<{ defaultEnvironmentId: string; title: string }> { return this.workspaces },
    resolveByPath: vi.fn(async (path: string) => {
      if (!registry.workspaces.some(workspace => workspace.defaultEnvironmentId === path)) return undefined
      return {
        defaultEnvironmentId: path,
        attachSession: async (sessionId: string): Promise<void> => {
          const cwd = sessionCwds.get(sessionId)
          if (cwd !== path) throw new Error(`cannot attach session '${sessionId}' to workspace '${path}': its cwd resolves to '${String(cwd)}'`)
          const members = workspaceMembers.get(path) ?? []
          if (!members.includes(sessionId)) workspaceMembers.set(path, [sessionId, ...members])
        },
      }
    }),
    pinSession: vi.fn(async (sessionId: string): Promise<void> => {
      if (registry.archivedSessionIds.includes(sessionId)) throw new Error('archived session cannot be pinned')
      if (!pinnedSessionIds.includes(sessionId)) pinnedSessionIds.unshift(sessionId)
    }),
  }
  const sessionTitles = new Map<string, { title: string; source: { kind: string } }>()
  const sessionTitle = {
    get: (session: unknown): { title: string; source: { kind: string } } | undefined => sessionTitles.get((session as { id: string }).id),
    rename: vi.fn((session: unknown, title: string) => {
      const snapshot = { title, source: { kind: 'user' } }
      sessionTitles.set((session as { id: string }).id, snapshot)
      return snapshot
    }),
  }
  // Preset binding fake: a session runs the deployment default ('standard')
  // until select records a choice; presetForSession reads the recorded choice.
  const presetState = new Map<string, string | null>()
  const presetConfig = { defaultId: 'standard' as string | undefined }
  const selectPreset = vi.fn(async (agent: unknown, agentPreset: string) => {
     presetState.set((agent as { session: { id: string } }).session.id, agentPreset)
     return agentPreset
  })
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
            resolveAgent,
          } : undefined
        case 'agents':
          return { get: (id: string) => liveAgents.get(id), withoutInitiator: <T,>(operation: () => T): T => operation() }
        case 'sessions': return servicesReady ? { flush } : undefined
        case 'settings': return { describe: () => [{ ns: 'proactive', value: { ...settingsValue } }] }
        case 'agentPresets': return {
          // The plugin ctx is not mounted under a preset generation in production,
          // so its composed preset is undefined even when sessions run 'standard'.
          composedPreset: () => undefined,
          get defaultId() { return presetConfig.defaultId },
          presetForSession: (session: unknown) => {
            const id = (session as { id: string }).id
            return presetState.has(id) ? presetState.get(id) ?? null : presetConfig.defaultId ?? null
          },
          select: selectPreset,
        }
        case 'workspaceRegistry': return options.noWorkspaceRegistry === true ? undefined : registry
        case 'sessionTitle': return sessionTitle
        case 'botAgent': return provided.get('botAgent')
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
  return {
    ctx, tasks, schedule, sessionCreate, resolveAgent, followup, flush, fire, dispose, tool, providers, provided, settingsValue, warns,
    activateServices, activateController, storedSessions, sessionCwds, liveAgents, registry, workspaceMembers, pinnedSessionIds, sessionTitle, sessionTitles, presetState, selectPreset, presetConfig,
  }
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

describe('per-agent memory policy mode', () => {
  it('creates one consolidated schedule per agent when botAgent supplies proactive agents', async () => {
    host.provided.set('botAgent', {
      memoryPolicyFor: (agentId: string) => agentId === 'bot-super' ? { proactive: true } : { proactive: false },
      listProactiveAgents: () => [{
        id: 'bot-super',
        name: '超级助手',
        proactive: true,
        tasks: [
          { id: 'proactive-heartbeat', name: '主动感知心跳', prompt: '巡检提示词' },
          { id: 'proactive-14', name: '晨间简报', prompt: '晨间简报提示词' },
        ],
      }],
    })
    await mount()
    expect(host.tasks).toHaveLength(1)
    expect(host.tasks[0]!.title).toBe('proactive:agent:bot-super')
    expect(host.tasks[0]!.target).toMatchObject({ kind: 'new_once' })
    const createRequest = (host.schedule.create as unknown as { mock: { calls: Array<[Record<string, unknown>]> } }).mock.calls[0]![0]
    expect(createRequest).toMatchObject({
      title: 'proactive:agent:bot-super',
      target: { kind: 'new_once', create: { cwd: '/workspace', agentId: 'bot-super' } },
    })
    expect(String(createRequest.prompt)).toContain('巡检提示词')
    expect(String(createRequest.prompt)).toContain('晨间简报提示词')
    expect(service(host).heartbeatSessionId()).toBeUndefined()
  })

  it('keeps reconciling proactive schedules when bot-agent is mounted', async () => {
    host.provided.set('botAgent', {
      memoryPolicyFor: (agentId: string) => agentId === 'bot-on' ? { proactive: true } : { proactive: false },
    })
    host.tasks.push({ id: 'legacy-1', title: 'proactive:heartbeat', status: 'active', target: { kind: 'session', sessionId: 'old' } })
    await mount()
    expect(host.tasks).toHaveLength(5)
    expect(host.tasks.every(task => task.title.startsWith('proactive:'))).toBe(true)
    expect(host.tasks.find(task => task.title === 'proactive:heartbeat')!.status).toBe('active')
  })

  it('gates proactive tool writes by the calling agent proactive switch', async () => {
    host.provided.set('botAgent', {
      memoryPolicyFor: (agentId: string) => agentId === 'bot-on' ? { proactive: true } : { proactive: false },
    })
    await mount()
    const ledger = host.tool('proactive_ledger')
    const onExec = { agent: { id: 's-on', session: { header: { agentId: 'bot-on' } } } }
    const offExec = { agent: { id: 's-off', session: { header: { agentId: 'bot-off' } } } }
    await expect(ledger.execute({ action: 'cursor_write', timestamp: '2026-12-09T00:00:00Z' }, offExec))
      .rejects.toThrow(/disabled/)
    await expect(ledger.execute({ action: 'cursor_write', timestamp: '2026-12-09T00:00:00Z' }, onExec))
      .resolves.toMatchObject({ ok: true })
    const deliver = host.tool('proactive_deliver')
    await expect(deliver.execute({ session_id: 'user-1', text: 'x' }, offExec)).rejects.toThrow(/disabled/)
  })
})

describe('ledger task guidance', () => {
  it('rejects a write missing task with actionable guidance instead of a raw segment error', async () => {
    await mount()
    await directory.ensureLayout()
    for (const action of ['summary', 'proposal', 'report']) {
      await expect(host.tool('proactive_ledger').execute({ action }))
        .rejects.toThrow(`task is required for ledger action "${action}"; pass task=<task-id>, e.g. task=patrol`)
    }
    // Nothing was written by the rejected attempts.
    expect(await directory.listSummaries()).toHaveLength(0)
  })

  it('keeps read actions task-free and accepts writes with an explicit task', async () => {
    await mount()
    await directory.ensureLayout()
    const active = await host.tool('proactive_ledger').execute({ action: 'active' }) as { ok: boolean }
    expect(active.ok).toBe(true)
    const cursor = await host.tool('proactive_ledger').execute({ action: 'cursor_read' }) as { ok: boolean }
    expect(cursor.ok).toBe(true)
    const written = await host.tool('proactive_ledger').execute({
      action: 'summary', task: 'patrol', received: 'r', did: 'd', delivery: 'n/a',
    }) as { ok: boolean; result: string }
    expect(written.ok).toBe(true)
    expect(written.result).toMatch(/^summary\//)
    expect(written.result).toContain('patrol')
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
      const originalCreate = host.sessionCreate.getMockImplementation()!
      host.sessionCreate.mockRejectedValue(new Error('session store refused'))
      await mount()
      // Heartbeat exists on its new_once reservation; nothing targets a missing session.
      expect(host.tasks).toHaveLength(1)
      expect(host.tasks[0].target.kind).toBe('new_once')
      expect(service(host).heartbeatSessionId()).toBeUndefined()
      expect(host.warns.some(entry => entry.message.includes('claiming heartbeat session'))).toBe(true)
      // The console sink carries the same warn into runtime.log.
      expect(consoleWarn.mock.calls.some(call => String(call[0]).includes('[proactive-agent]') && String(call[1]).includes('claiming heartbeat session'))).toBe(true)
      host.sessionCreate.mockImplementation(originalCreate)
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
    const create = host.schedule.create
    const original = create.getMockImplementation()!
    create.mockImplementation(async (request: { title: string; target: { kind: string; sessionId?: string } }) => {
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

describe('resident session identity and reuse', () => {
  const PROACTIVE_TITLES = ['proactive:heartbeat', 'proactive:digest', 'proactive:friction', 'proactive:idle-planner', 'proactive:A2']
  const staleRows = (sessionId: string): void => {
    for (const title of PROACTIVE_TITLES) {
      host.tasks.push({ id: `sch-${title}`, title, status: 'active', target: { kind: 'session', sessionId } })
    }
  }
  const storedResident = (sessionId: string, cwd: string): void => {
    host.storedSessions.add(sessionId)
    host.sessionCwds.set(sessionId, cwd)
  }
  const mintedClaims = (): unknown[][] => host.sessionCreate.mock.calls.filter(([request]) => (request as { sessionId?: string }).sessionId === undefined)

  it('restart: a started resident is resumed by id — no create, no retarget, no leak', async () => {
    storedResident('session-mine', '/workspace')
    staleRows('session-mine')
    await mount()
    expect(host.resolveAgent).toHaveBeenCalledWith('session-mine')
    expect(host.sessionCreate).not.toHaveBeenCalled()
    expect(host.schedule.edit).not.toHaveBeenCalled()
    expect(service(host).heartbeatSessionId()).toBe('session-mine')
    for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId: 'session-mine' })
    expect((await directory.listSummaries()).some(record => record.meta.task === 'resident')).toBe(false)
    // Dressed: named and pinned; grouping needs a workspace at the session cwd.
    expect(host.sessionTitles.get('session-mine')?.title).toBe(RESIDENT_SESSION_TITLE)
    expect(host.pinnedSessionIds).toContain('session-mine')
  })

  it('release switch: a resident recorded under the old release cwd is reused by id, never forked', async () => {
    storedResident('session-mine', '/root/.dsh/releases/plus/plus-183')
    staleRows('session-mine')
    config = { ...config, cwd: '' }
    await mount()
    expect(host.sessionCreate).not.toHaveBeenCalled()
    expect(service(host).heartbeatSessionId()).toBe('session-mine')
    for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId: 'session-mine' })
    // The legacy cwd cannot join the stable workspace: warned, not forked.
    expect(host.warns.some(entry => entry.message.includes('did not join the workspace'))).toBe(true)
    expect(host.sessionTitles.get('session-mine')?.title).toBe(RESIDENT_SESSION_TITLE)
  })

  it('a truly missing reservation is created under the stable cwd, named, grouped, and pinned', async () => {
    config = { ...config, cwd: '' }
    await mount()
    const sessionId = service(host).heartbeatSessionId()!
    expect(sessionId).toMatch(/^session-heartbeat-/)
    expect(host.sessionCreate).toHaveBeenCalledWith(expect.objectContaining({ sessionId, cwd: '/stable/projects' }))
    expect(host.sessionTitles.get(sessionId)?.title).toBe(RESIDENT_SESSION_TITLE)
    expect(host.workspaceMembers.get('/stable/projects')).toContain(sessionId)
    expect(host.pinnedSessionIds).toContain(sessionId)
  })

  it('the stable cwd chain falls back: registered launch dir, then first non-room workspace, then process cwd', async () => {
    config = { ...config, cwd: '' }
    host.registry.defaultWorkspace = undefined
    host.registry.workspaces = [
      { defaultEnvironmentId: '/group-chat/rooms/room-1', title: '群聊·房间' },
      { defaultEnvironmentId: '/registered/launch', title: 'launch' },
    ]
    // process.cwd() is not registered; the first non-room workspace wins.
    await mount()
    expect(host.sessionCreate).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/registered/launch' }))
  })

  it('without a workspace registry the launch directory anchors the resident', async () => {
    host = makeHost({ enabled: true }, { noWorkspaceRegistry: true })
    config = { ...config, cwd: '' }
    await mount()
    expect(host.sessionCreate).toHaveBeenCalledWith(expect.objectContaining({ cwd: process.cwd() }))
    expect(service(host).heartbeatSessionId()).toMatch(/^session-heartbeat-/)
  })

  it('an archived resident is replaced once under the stable cwd, audited, and the retry reuses the replacement', async () => {
    storedResident('session-archived', '/workspace')
    host.registry.archivedSessionIds.push('session-archived')
    staleRows('session-archived')
    config = { ...config, cwd: '' }
    const edit = host.schedule.edit
    const originalEdit = edit.getMockImplementation()!
    let refusedOnce = false
    edit.mockImplementation(async (request: { id: string; patch: { active?: boolean; target?: { kind: string; sessionId: string } } }) => {
      if (!refusedOnce && request.id === 'sch-proactive:heartbeat' && request.patch.target !== undefined) {
        refusedOnce = true
        return { code: 'store_down' }
      }
      return originalEdit(request)
    })
    await mount()
    // The archived id is never resolved or created under; one fresh mint.
    expect(host.resolveAgent).not.toHaveBeenCalledWith('session-archived')
    expect(mintedClaims()).toHaveLength(1)
    expect(host.sessionCreate).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/stable/projects' }))
    const fresh = service(host).heartbeatSessionId()!
    expect(fresh).not.toBe('session-archived')
    await settle(2400)
    for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId: fresh })
    // The retry reused the remembered replacement — still exactly one mint.
    expect(mintedClaims()).toHaveLength(1)
    // The replacement is persisted: old id archived (留档不删), new id authoritative.
    const replacements = (await directory.listSummaries()).filter(record => record.meta.task === 'resident')
    expect(replacements).toHaveLength(1)
    const body = await readFile(directory.path(replacements[0].relPath), 'utf8')
    expect(body).toContain('session-archived')
    expect(body).toContain(fresh)
    expect(body).toContain('留档不删')
    // The fresh resident is dressed under the stable workspace.
    expect(host.sessionTitles.get(fresh)?.title).toBe(RESIDENT_SESSION_TITLE)
    expect(host.workspaceMembers.get('/stable/projects')).toContain(fresh)
  })

  it('the off→on path replaces an archived resident the same way', async () => {
    host.settingsValue.enabled = false
    host.registry.archivedSessionIds.push('session-archived')
    staleRows('session-archived')
    await mount()
    expect(host.tasks.every(task => task.status === 'paused')).toBe(true)
    host.settingsValue.enabled = true
    host.fire('settings/document-updated', 'proactive', 2)
    await settle()
    const fresh = service(host).heartbeatSessionId()!
    expect(fresh).not.toBe('session-archived')
    for (const task of host.tasks) {
      expect(task.target).toEqual({ kind: 'session', sessionId: fresh })
      expect(task.status).toBe('active')
    }
    expect((await directory.listSummaries()).some(record => record.meta.task === 'resident')).toBe(true)
  })

  it('an exists-but-busy resident defers without minting a duplicate', async () => {
    storedResident('session-mine', '/workspace')
    staleRows('session-mine')
    host.resolveAgent.mockResolvedValue({ error: Object.assign(new Error('writer held'), { code: 'session/writer-held' }) })
    await mount()
    expect(host.sessionCreate).not.toHaveBeenCalled()
    expect(service(host).heartbeatSessionId()).toBeUndefined()
    // The heartbeat keeps its stored target; nothing is retargeted at a missing session.
    expect(host.tasks[0].target).toEqual({ kind: 'session', sessionId: 'session-mine' })
    expect(host.warns.some(entry => entry.message.includes('not resolvable yet'))).toBe(true)
  })

  it('a user-source title is never overwritten; an automatic title is replaced once', async () => {
    storedResident('session-mine', '/workspace')
    host.sessionTitles.set('session-mine', { title: '我的自定义名字', source: { kind: 'user' } })
    staleRows('session-mine')
    await mount()
    expect(host.sessionTitle.rename).not.toHaveBeenCalled()
    expect(host.sessionTitles.get('session-mine')?.title).toBe('我的自定义名字')
    // An automatic (provider/fallback) title yields to the resident name.
    host.sessionTitles.set('session-mine', { title: '加载 proactive-agent 技能…', source: { kind: 'provider' } })
    await service(host).applyEnabled(false)
    await service(host).applyEnabled(true)
    expect(host.sessionTitles.get('session-mine')?.title).toBe(RESIDENT_SESSION_TITLE)
  })

  it('a concurrent first delivery that started the reservation keeps the reserved id and audits the minted blank', async () => {
    config = { ...config, cwd: '' }
    const originalCreate = host.sessionCreate.getMockImplementation()!
    host.sessionCreate.mockImplementation(async (request: { sessionId?: string; cwd?: string }) => {
      // The host mints when the named session already started a turn.
      if (request.sessionId !== undefined) {
        host.storedSessions.add(request.sessionId)
        host.sessionCwds.set(request.sessionId, request.cwd ?? process.cwd())
        host.liveAgents.set(request.sessionId, { status: 'idle', session: { id: request.sessionId }, followup: host.followup })
        return { sessionId: 'session-minted-blank' }
      }
      return originalCreate(request)
    })
    await mount()
    const sessionId = service(host).heartbeatSessionId()!
    expect(sessionId).toMatch(/^session-heartbeat-/)
    for (const task of host.tasks) expect(task.target).toEqual({ kind: 'session', sessionId })
    const audits = (await directory.listSummaries()).filter(record => record.meta.task === 'resident')
    expect(audits).toHaveLength(1)
    const body = await readFile(directory.path(audits[0].relPath), 'utf8')
    expect(body).toContain('session-minted-blank')
    expect(body).toContain('留档待清理裁量')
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

describe('resident preset binding (super avatar)', () => {
  it('binds the resident preset so the row wears the super assistant avatar', async () => {
    await mount()
    const sessionId = service(host).heartbeatSessionId()!
    expect(host.sessionCreate).toHaveBeenCalledWith(expect.objectContaining({ agentId: RESIDENT_PRESET }))
    expect(host.selectPreset).toHaveBeenCalledWith(expect.objectContaining({ session: { id: sessionId } }), RESIDENT_PRESET)
    expect(host.presetState.get(sessionId)).toBe(RESIDENT_PRESET)
  })

  it('production composition: binds when the session runs the deployment default even though the plugin ctx composes no preset', async () => {
    // Regression: composedPreset(pluginCtx) is undefined; the deployment default
    // ('standard') is the registry defaultId, and the session runs it.
    host.presetConfig.defaultId = 'standard'
    host.presetState.set('session-heartbeat-1', 'standard')
    await mount()
    expect(host.selectPreset).toHaveBeenCalledWith(expect.objectContaining({ session: { id: 'session-heartbeat-1' } }), RESIDENT_PRESET)
    expect(host.presetState.get('session-heartbeat-1')).toBe(RESIDENT_PRESET)
  })

  it('preset=null (no recorded selection) binds the resident preset', async () => {
    host.presetState.set('session-heartbeat-1', null)
    await mount()
    expect(host.selectPreset).toHaveBeenCalledWith(expect.objectContaining({ session: { id: 'session-heartbeat-1' } }), RESIDENT_PRESET)
    expect(host.presetState.get('session-heartbeat-1')).toBe(RESIDENT_PRESET)
  })

  it('no deployment default configured (defaultId undefined) still binds a null-preset session', async () => {
    host.presetConfig.defaultId = undefined
    host.presetState.set('session-heartbeat-1', null)
    await mount()
    expect(host.selectPreset).toHaveBeenCalledWith(expect.objectContaining({ session: { id: 'session-heartbeat-1' } }), RESIDENT_PRESET)
  })

  it('does not overwrite a preset the user chose', async () => {
    host.presetState.set('session-heartbeat-1', 'bot-super')
    await mount()
    expect(host.selectPreset).not.toHaveBeenCalled()
    expect(host.presetState.get('session-heartbeat-1')).toBe('bot-super')
    expect(host.warns.some(entry => entry.message.includes('keeps the user-chosen preset'))).toBe(true)
  })

  it('does not re-select an already-bound resident preset', async () => {
    host.presetState.set('session-heartbeat-1', RESIDENT_PRESET)
    await mount()
    expect(host.selectPreset).not.toHaveBeenCalled()
    expect(host.presetState.get('session-heartbeat-1')).toBe(RESIDENT_PRESET)
  })

  it('a preset select failure warns without blocking naming/grouping', async () => {
    host.selectPreset.mockRejectedValue(new Error('preset not registered'))
    await mount()
    const sessionId = service(host).heartbeatSessionId()!
    expect(host.warns.some(entry => entry.message.includes('binding resident preset'))).toBe(true)
    // Naming and pinning still happened.
    expect(host.sessionTitles.get(sessionId)?.title).toBe(RESIDENT_SESSION_TITLE)
    expect(host.pinnedSessionIds).toContain(sessionId)
  })
})

describe('code-enforced round summary', () => {
  const residentEvent = (type: string, data: unknown, sessionId?: string): void => {
    const id = sessionId ?? service(host).heartbeatSessionId()!
    host.fire('session/event', { id, header: {} }, { type, data })
  }
  const scheduleRound = (turn: number, lastText: string, usage?: Record<string, number>): void => {
    residentEvent('turn/start', { turn })
    residentEvent('user/message', { source: { kind: 'schedule' } })
    residentEvent('assistant/message', { turn, step: 1, message: { content: [{ type: 'text', text: lastText }] }, ...(usage === undefined ? {} : { usage }) })
    residentEvent('turn/end', { turn, reason: { kind: 'completed' } })
  }
  const fallbacks = async (): Promise<Array<{ relPath: string; meta: { outcome: string }; body: string }>> => {
    const records = (await directory.listSummaries()).filter(record => record.relPath.includes('fallback'))
    return Promise.all(records.map(async record => ({ ...record, body: await readFile(directory.path(record.relPath), 'utf8') })))
  }

  it('a NO_ACTION early exit still leaves a fallback summary with tokens and the output excerpt', async () => {
    await mount()
    scheduleRound(1, 'NO_ACTION', { inputTokens: 10, outputTokens: 5 })
    await settle()
    const written = await fallbacks()
    expect(written).toHaveLength(1)
    expect(written[0].meta.outcome).toBe('no_action')
    expect(written[0].body).toContain('NO_ACTION')
    expect(written[0].body).toContain('## tokens\n15')
    expect(written[0].body).toContain('代码兜底登记')
  })

  it('SLEEP maps to sleep, a failed turn maps to failed, and totalTokens wins over the parts', async () => {
    await mount()
    scheduleRound(1, 'SLEEP', { inputTokens: 1, outputTokens: 2, totalTokens: 9 })
    await settle()
    residentEvent('turn/start', { turn: 2 })
    residentEvent('user/message', { source: { kind: 'schedule' } })
    residentEvent('turn/end', { turn: 2, reason: { kind: 'error', error: { message: 'boom' } } })
    await settle()
    const written = await fallbacks()
    expect(written.map(record => record.meta.outcome)).toEqual(['sleep', 'failed'])
    expect(written.some(record => record.meta.outcome === 'sleep' && record.body.includes('## tokens\n9'))).toBe(true)
  })

  it('a summary written through the ledger during the turn suppresses the fallback', async () => {
    await mount()
    residentEvent('turn/start', { turn: 1 })
    residentEvent('user/message', { source: { kind: 'schedule' } })
    await host.tool('proactive_ledger').execute({ action: 'summary', task: 'heartbeat', received: 'r', did: 'd', delivery: 'n/a' })
    residentEvent('turn/end', { turn: 1, reason: { kind: 'completed' } })
    await settle()
    expect(await fallbacks()).toHaveLength(0)
  })

  it('compaction and user-visit turns are not heartbeat rounds: no fallback', async () => {
    await mount()
    residentEvent('turn/start', { turn: 1 })
    residentEvent('user/message', { source: { kind: 'compaction' } })
    residentEvent('turn/end', { turn: 1, reason: { kind: 'completed' } })
    residentEvent('turn/start', { turn: 2 })
    residentEvent('user/message', { source: { kind: 'user' } })
    residentEvent('turn/end', { turn: 2, reason: { kind: 'completed' } })
    await settle()
    expect(await fallbacks()).toHaveLength(0)
  })

  it('disabled proactive writes no fallback; other sessions never trigger one', async () => {
    await mount()
    await service(host).applyEnabled(false)
    residentEvent('turn/start', { turn: 1 })
    residentEvent('user/message', { source: { kind: 'schedule' } })
    residentEvent('turn/end', { turn: 1, reason: { kind: 'completed' } })
    await settle()
    expect(await fallbacks()).toHaveLength(0)
    await service(host).applyEnabled(true)
    scheduleRound(2, 'NO_ACTION', undefined)
    // The same round on an ordinary session leaves no fallback.
    residentEvent('turn/start', { turn: 3 }, 'user-session')
    residentEvent('user/message', { source: { kind: 'schedule' } }, 'user-session')
    residentEvent('turn/end', { turn: 3, reason: { kind: 'completed' } }, 'user-session')
    await settle()
    const written = await fallbacks()
    expect(written).toHaveLength(1)
    expect(written[0].body).toContain('第 2 轮')
  })

  it('the crash-orphan interrupted closer writes no fallback', async () => {
    await mount()
    residentEvent('turn/start', { turn: 1 })
    residentEvent('user/message', { source: { kind: 'schedule' } })
    residentEvent('turn/end', { turn: 1, reason: { kind: 'interrupted' } })
    await settle()
    expect(await fallbacks()).toHaveLength(0)
  })
})
