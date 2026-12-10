import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { vi } from 'vitest'
import { GUARDIAN_SESSION_TITLE, GuardianSessionStore, type GuardianSessionState } from '../src/guardianSession.ts'
import { reconcileGuardianScheduleBinding, type GuardianScheduleFace } from '../src/guardianSchedule.ts'
import { apply, LOCAL_USER_ID } from '../src/index.ts'
import { fakeContextServices } from './helpers/fakeContextServices.ts'

interface FakeItem { id: string; title: string; target: { kind: string; sessionId?: string; create?: { cwd: string } } }

class FakeSchedule implements GuardianScheduleFace {
  items: FakeItem[] = []
  readonly creates: Array<{ target: { kind: string; sessionId?: string; create?: { cwd: string } } }> = []
  readonly edits: Array<{ id: string; patch: { target: { kind: string; sessionId: string } } }> = []
  editRefusal: string | undefined
  readonly runs: string[] = []

  async run(request: { id: string }): Promise<unknown> {
    this.runs.push(request.id)
    return {}
  }

  async list(): Promise<{ items: FakeItem[] }> {
    return { items: this.items }
  }

  async create(request: {
    title: string
    prompt: string
    timing: { kind: 'daily'; daily: { time: string; time_zone: string } }
    target: { kind: 'new_once'; create: { cwd: string } } | { kind: 'session'; sessionId: string }
  }): Promise<{ id: string; target: { kind: string; sessionId?: string } }> {
    this.creates.push({ target: request.target })
    const id = `task-${this.creates.length}`
    const target = request.target.kind === 'session'
      ? { kind: 'session', sessionId: request.target.sessionId }
      : { kind: 'new_once', sessionId: 'session-reserved', create: request.target.create }
    this.items.push({ id, title: request.title, target })
    return { id, target }
  }

  async edit(request: { id: string; action: 'update'; patch: { target: { kind: 'session'; sessionId: string } } }): Promise<{ id?: string; code?: string; target?: { kind: string; sessionId?: string } }> {
    this.edits.push({ id: request.id, patch: request.patch })
    if (this.editRefusal !== undefined) return { id: request.id, code: this.editRefusal }
    const item = this.items.find(entry => entry.id === request.id)
    if (item === undefined) return { id: request.id, code: 'schedule_not_found' }
    item.target = { kind: 'session', sessionId: request.patch.target.sessionId }
    return { id: request.id, target: item.target }
  }
}

function state(userId: string, sessionId: string): GuardianSessionState {
  return {
    version: 1,
    userId,
    sessionId,
    title: GUARDIAN_SESSION_TITLE,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }
}

describe('reconcileGuardianScheduleBinding — guardian.json is the binding authority', () => {
  let root: string
  let store: GuardianSessionStore
  let schedule: FakeSchedule
  let logs: { info: string[]; warn: string[] }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'kb-guardian-binding-'))
    store = new GuardianSessionStore(root)
    schedule = new FakeSchedule()
    logs = { info: [], warn: [] }
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  const reconcile = () => reconcileGuardianScheduleBinding({
    store,
    userId: 'u1',
    schedule,
    cwd: '/workspace',
    prompt: 'dream prompt',
    logger: { info: message => logs.info.push(message), warn: message => logs.warn.push(message) },
  })

  it('orphan schedule target follows the live guardian.json; the binding file is never rewritten', async () => {
    await store.write(state('u1', 'session-real'))
    const rawBefore = await readFile(store.filePath('u1'), 'utf8')
    schedule.items = [{ id: 'task-1', title: GUARDIAN_SESSION_TITLE, target: { kind: 'session', sessionId: 'session-orphan' } }]

    const result = await reconcile()

    expect(result.sessionId).toBe('session-real')
    expect(result.taskId).toBe('task-1')
    expect(result.sessionExists).toBe(true)
    expect(schedule.edits).toEqual([{ id: 'task-1', patch: { target: { kind: 'session', sessionId: 'session-real' } } }])
    expect(schedule.creates).toHaveLength(0)
    expect(await readFile(store.filePath('u1'), 'utf8')).toBe(rawBefore)
    expect(logs.info.join('\n')).toContain('session-real')
  })

  it('orphan new_once reservation is retargeted without delivering the prompt again', async () => {
    await store.write(state('u1', 'session-real'))
    const rawBefore = await readFile(store.filePath('u1'), 'utf8')
    schedule.items = [{ id: 'task-1', title: GUARDIAN_SESSION_TITLE, target: { kind: 'new_once', sessionId: 'session-orphan', create: { cwd: '/workspace' } } }]

    const result = await reconcile()

    expect(result.sessionId).toBe('session-real')
    expect(result.sessionExists).toBe(true)
    expect(schedule.edits).toHaveLength(1)
    expect(await readFile(store.filePath('u1'), 'utf8')).toBe(rawBefore)
  })

  it('missing guardian.json falls back to the schedule target and records an audit', async () => {
    schedule.items = [{ id: 'task-1', title: GUARDIAN_SESSION_TITLE, target: { kind: 'session', sessionId: 'session-orphan' } }]

    const result = await reconcile()

    expect(result.sessionId).toBe('session-orphan')
    expect(result.action).toBe('adopted')
    expect((await store.read('u1'))?.sessionId).toBe('session-orphan')
    expect(schedule.edits).toHaveLength(0)
    expect(logs.warn.join('\n')).toContain('guardian.json')
    expect(logs.warn.join('\n')).toContain('session-orphan')
  })

  it('corrupt guardian.json falls back to the schedule target and records an audit', async () => {
    await mkdir(join(root, 'u1'), { recursive: true })
    await writeFile(store.filePath('u1'), '{corrupt', 'utf8')
    schedule.items = [{ id: 'task-1', title: GUARDIAN_SESSION_TITLE, target: { kind: 'session', sessionId: 'session-orphan' } }]

    const result = await reconcile()

    expect(result.sessionId).toBe('session-orphan')
    expect((await store.read('u1'))?.sessionId).toBe('session-orphan')
    expect(logs.warn.join('\n')).toContain('guardian.json')
  })

  it('consistent binding performs zero writes', async () => {
    await store.write(state('u1', 'session-real'))
    const rawBefore = await readFile(store.filePath('u1'), 'utf8')
    schedule.items = [{ id: 'task-1', title: GUARDIAN_SESSION_TITLE, target: { kind: 'session', sessionId: 'session-real' } }]

    const result = await reconcile()

    expect(result).toMatchObject({ taskId: 'task-1', sessionId: 'session-real', sessionExists: true, action: 'consistent' })
    expect(schedule.edits).toHaveLength(0)
    expect(schedule.creates).toHaveLength(0)
    expect(await readFile(store.filePath('u1'), 'utf8')).toBe(rawBefore)
    expect(logs.info.join('\n')).toContain('consistent')
    expect(logs.info.join('\n')).toContain('no writes')
  })

  it('no schedule yet: creates one targeting the authoritative guardian session', async () => {
    await store.write(state('u1', 'session-real'))
    const rawBefore = await readFile(store.filePath('u1'), 'utf8')

    const result = await reconcile()

    expect(result.sessionId).toBe('session-real')
    expect(result.sessionExists).toBe(true)
    expect(schedule.creates).toEqual([{ target: { kind: 'session', sessionId: 'session-real' } }])
    expect(await readFile(store.filePath('u1'), 'utf8')).toBe(rawBefore)
  })

  it('no schedule and no binding: reserves new_once and adopts it with an audit', async () => {
    const result = await reconcile()

    expect(result.sessionId).toBe('session-reserved')
    expect(result.sessionExists).toBe(false)
    expect(result.action).toBe('adopted')
    expect(schedule.creates).toEqual([{ target: { kind: 'new_once', create: { cwd: '/workspace' } } }])
    expect((await store.read('u1'))?.sessionId).toBe('session-reserved')
    expect(logs.warn.join('\n')).toContain('guardian.json')
  })

  it('a refused retarget surfaces as an error and never rewrites guardian.json', async () => {
    await store.write(state('u1', 'session-real'))
    const rawBefore = await readFile(store.filePath('u1'), 'utf8')
    schedule.items = [{ id: 'task-1', title: GUARDIAN_SESSION_TITLE, target: { kind: 'session', sessionId: 'session-orphan' } }]
    schedule.editRefusal = 'session_not_found'

    await expect(reconcile()).rejects.toThrow('session_not_found')
    expect(await readFile(store.filePath('u1'), 'utf8')).toBe(rawBefore)
  })
})

describe('startup wiring: apply schedules the guardian reconciliation', () => {
  it('startup retargets an orphan schedule to guardian.json and logs the authoritative binding', async () => {
    vi.useFakeTimers()
    const bootRoot = await mkdtemp(join(tmpdir(), 'kb-guardian-boot-'))
    const disposers: Array<() => unknown> = []
    try {
      const usersRoot = join(bootRoot, 'users')
      const bootStore = new GuardianSessionStore(usersRoot)
      await bootStore.write(state(LOCAL_USER_ID, 'session-real'))
      await writeFile(join(usersRoot, LOCAL_USER_ID, 'settings.json'), JSON.stringify({ memoryEnabled: true }), 'utf8')
      const rawBefore = await readFile(bootStore.filePath(LOCAL_USER_ID), 'utf8')
      const bootSchedule = new FakeSchedule()
      bootSchedule.items = [{ id: 'task-1', title: GUARDIAN_SESSION_TITLE, target: { kind: 'session', sessionId: 'session-orphan' } }]
      const bootLogs = { info: [] as string[], warn: [] as string[] }
      const ctx = {
        ...fakeContextServices({
          schedule: bootSchedule,
          workspaceRegistry: { list: () => [{ path: bootRoot }], pinSession: async () => {} },
        }),
        inject() {},
        effect(factory: () => () => unknown) { disposers.push(factory()) },
        credentials: { resolve: async () => undefined },
        webServer: {
          // `inject` waits for the listener, so the real service always answers an
          // origin here; the stand-in mirrors that contract.
          getOrigin: () => 'http://127.0.0.1:3080',
          register: () => () => {},
        },
        systemPrompt: { section: () => () => {} },
        tools: { register: () => () => {} },
        logger: {
          info: (message: string) => bootLogs.info.push(message),
          warn: (message: string) => bootLogs.warn.push(message),
        },
      }
      const config = {
        baseUrl: '',
        credentialRef: 'DATAOPS_ACCESS_TOKEN',
        timeoutMs: 1000,
        mountPoint: join(bootRoot, 'views', 'current'),
        actualRoot: join(bootRoot, 'actual'),
        viewRoot: join(bootRoot, 'views'),
        indexDir: join(bootRoot, 'index'),
        permitted: '10.0.0.5',
        nfsServer: 'nas.example',
        mineruTier: 'basic',
        mineruBackend: 'onnx',
        mineruPort: 8000,
        mineruMemoryMaxMiB: 4096,
        storageMode: 'local',
        storageProtocol: 'sshfs',
        sshHost: 'storage.example',
        sshUser: 'kb',
        sshPort: 22,
        sshKeyRef: 'KB_SSH_KEY',
        sshRemotePath: '/srv/kb',
        sshMountOptions: 'defaults',
        memoryUsersRoot: usersRoot,
      }
      apply(ctx as never, config as never)
      await vi.advanceTimersByTimeAsync(3100)
      await vi.waitFor(() => expect(bootSchedule.edits).toHaveLength(1))
      expect(bootSchedule.edits).toEqual([{ id: 'task-1', patch: { target: { kind: 'session', sessionId: 'session-real' } } }])
      expect(await readFile(bootStore.filePath(LOCAL_USER_ID), 'utf8')).toBe(rawBefore)
      expect(bootLogs.info.join('\n')).toContain('guardian.json authoritative and unchanged')
      expect(bootSchedule.runs).toHaveLength(0)
    } finally {
      for (const dispose of disposers) await dispose()
      vi.useRealTimers()
      await rm(bootRoot, { recursive: true, force: true })
    }
  })
})
