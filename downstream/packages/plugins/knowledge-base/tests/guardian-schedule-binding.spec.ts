import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GUARDIAN_SESSION_TITLE, GuardianSessionStore, type GuardianSessionState } from '../src/guardianSession.ts'
import {
  isGuardianTaskTitle,
  listAgentGuardianTasks,
  resolveAgentGuardianTask,
  syncAgentGuardianBindings,
  type GuardianScheduleFace,
  type GuardianScheduleTask,
} from '../src/guardianSchedule.ts'
import { apply, LOCAL_USER_ID } from '../src/index.ts'
import { fakeContextServices } from './helpers/fakeContextServices.ts'

function scheduleTask(overrides: Partial<GuardianScheduleTask> & { target: GuardianScheduleTask['target'] }): GuardianScheduleTask {
  return {
    id: overrides.id ?? 'task-1',
    title: overrides.title ?? `${GUARDIAN_SESSION_TITLE} · Helper`,
    target: overrides.target,
  }
}

function state(userId: string, sessionId: string, agentId?: string): GuardianSessionState {
  return {
    version: 1,
    userId,
    sessionId,
    title: GUARDIAN_SESSION_TITLE,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...(agentId === undefined ? {} : { agentId }),
  }
}

class FakeSchedule implements GuardianScheduleFace {
  items: GuardianScheduleTask[] = []
  readonly creates: unknown[] = []
  readonly edits: unknown[] = []
  readonly runs: string[] = []

  async list(): Promise<{ items: GuardianScheduleTask[]; total: number }> {
    return { items: this.items, total: this.items.length }
  }

  async create(request: unknown): Promise<unknown> {
    this.creates.push(request)
    throw new Error('legacy user-level guardian schedule must not be created')
  }

  async edit(request: unknown): Promise<unknown> {
    this.edits.push(request)
    throw new Error('legacy user-level guardian schedule must not be edited')
  }

  async run(request: { id: string }): Promise<unknown> {
    this.runs.push(request.id)
    throw new Error('legacy user-level guardian schedule must not be run')
  }
}

describe('per-agent guardian schedule task resolution', () => {
  it('matches a new_once guardian task by title plus explicit target.create.agentId', async () => {
    const schedule = new FakeSchedule()
    schedule.items = [
      scheduleTask({
        id: 'task-a',
        title: `${GUARDIAN_SESSION_TITLE} · Helper`,
        target: { kind: 'new_once', sessionId: 'session-guardian-a', create: { cwd: '/workspace', agentId: 'bot-a' } },
      }),
      scheduleTask({
        id: 'task-b',
        title: `${GUARDIAN_SESSION_TITLE} · Other`,
        target: { kind: 'new_once', sessionId: 'session-guardian-b', create: { cwd: '/workspace', agentId: 'bot-b' } },
      }),
    ]
    const resolved = await resolveAgentGuardianTask(schedule, 'bot-a')
    expect(resolved).toEqual({
      taskId: 'task-a',
      sessionId: 'session-guardian-a',
      agentId: 'bot-a',
      title: `${GUARDIAN_SESSION_TITLE} · Helper`,
      cwd: '/workspace',
      sessionExists: false,
    })
    expect(await resolveAgentGuardianTask(schedule, 'bot-c')).toBeUndefined()
  })

  it('follows a delivered session target through its Session header agentId', async () => {
    const schedule = new FakeSchedule()
    schedule.items = [scheduleTask({
      id: 'task-delivered',
      title: `${GUARDIAN_SESSION_TITLE} · Helper`,
      target: { kind: 'session', sessionId: 'session-delivered' },
    })]
    const lookups: string[] = []
    const resolved = await resolveAgentGuardianTask(schedule, 'bot-a', async (sessionId) => {
      lookups.push(sessionId)
      return sessionId === 'session-delivered' ? 'bot-a' : undefined
    })
    expect(lookups).toEqual(['session-delivered'])
    expect(resolved).toMatchObject({
      taskId: 'task-delivered',
      sessionId: 'session-delivered',
      agentId: 'bot-a',
      sessionExists: true,
    })
  })

  it('does not treat a guardian title alone or a non-guardian title as a guardian binding', async () => {
    const schedule = new FakeSchedule()
    schedule.items = [
      scheduleTask({ id: 'title-only', title: GUARDIAN_SESSION_TITLE, target: { kind: 'session', sessionId: 'session-unbound' } }),
      scheduleTask({ id: 'other-work', title: '每日备份', target: { kind: 'new_once', sessionId: 'session-backup', create: { agentId: 'bot-a' } } }),
    ]
    expect(await resolveAgentGuardianTask(schedule, 'bot-a')).toBeUndefined()
    expect(await listAgentGuardianTasks(schedule)).toEqual([])
    expect(isGuardianTaskTitle(`${GUARDIAN_SESSION_TITLE} · Helper`)).toBe(true)
    expect(isGuardianTaskTitle(GUARDIAN_SESSION_TITLE)).toBe(true)
    expect(isGuardianTaskTitle(`${GUARDIAN_SESSION_TITLE}规则`)).toBe(false)
  })
})

describe('syncAgentGuardianBindings — per-agent guardian.json files', () => {
  let root: string
  let store: GuardianSessionStore

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'kb-guardian-binding-'))
    store = new GuardianSessionStore(root)
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('writes per-agent bindings, recognises them, and is idempotent', async () => {
    const schedule = new FakeSchedule()
    schedule.items = [scheduleTask({
      id: 'task-a',
      target: { kind: 'new_once', sessionId: 'session-guardian-a', create: { cwd: '/workspace', agentId: 'bot-a' } },
    })]
    const logs: string[] = []
    const first = await syncAgentGuardianBindings({
      store, userId: 'u1', schedule, logger: { info: message => logs.push(message) },
    })
    expect(first.written).toBe(1)
    expect(store.agentFilePath('u1', 'bot-a')).toBe(join(root, 'u1', 'agents', 'bot-a', 'guardian.json'))
    expect((await store.readAgent('u1', 'bot-a'))?.sessionId).toBe('session-guardian-a')
    expect(await store.isGuardianSession('session-guardian-a')).toBe(true)
    expect(await store.listSessionIds()).toContain('session-guardian-a')
    expect(logs.join('\n')).toContain('session-guardian-a')

    const rawBefore = await readFile(store.agentFilePath('u1', 'bot-a'), 'utf8')
    const second = await syncAgentGuardianBindings({ store, userId: 'u1', schedule })
    expect(second.written).toBe(0)
    expect(await readFile(store.agentFilePath('u1', 'bot-a'), 'utf8')).toBe(rawBefore)
  })

  it('updates the binding when the guardian task target changes and keeps legacy bindings recognised', async () => {
    await store.write(state('u1', 'session-legacy'))
    const schedule = new FakeSchedule()
    schedule.items = [scheduleTask({
      id: 'task-a',
      target: { kind: 'new_once', sessionId: 'session-old', create: { agentId: 'bot-a' } },
    })]
    await syncAgentGuardianBindings({ store, userId: 'u1', schedule })
    const createdAt = (await store.readAgent('u1', 'bot-a'))?.createdAt

    schedule.items = [scheduleTask({
      id: 'task-a',
      target: { kind: 'session', sessionId: 'session-new' },
    })]
    await syncAgentGuardianBindings({
      store,
      userId: 'u1',
      schedule,
      sessionAgentId: async sessionId => sessionId === 'session-new' ? 'bot-a' : undefined,
    })
    const updated = await store.readAgent('u1', 'bot-a')
    expect(updated?.sessionId).toBe('session-new')
    expect(updated?.createdAt).toBe(createdAt)
    expect(await store.isGuardianSession('session-legacy')).toBe(true)
    expect(await store.isGuardianSession('session-old')).toBe(false)
    expect(await store.isGuardianSession('session-new')).toBe(true)
  })
})

describe('startup wiring: legacy guardian schedule retires and per-agent bindings sync on boot', () => {
  const boot = async (bootRoot: string) => {
    const usersRoot = join(bootRoot, 'users')
    const bootSchedule = new FakeSchedule()
    bootSchedule.items = [scheduleTask({
      id: 'task-agent',
      title: `${GUARDIAN_SESSION_TITLE} · Helper`,
      target: { kind: 'new_once', sessionId: 'session-guardian-a', create: { cwd: bootRoot, agentId: 'bot-a' } },
    })]
    const bootLogs = { info: [] as string[], warn: [] as string[] }
    const disposers: Array<() => unknown> = []
    const ctx = {
      ...fakeContextServices({ schedule: bootSchedule }),
      inject() {},
      effect(factory: () => () => unknown) { disposers.push(factory()) },
      credentials: { resolve: async () => undefined },
      webServer: {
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
    return { usersRoot, bootSchedule, bootLogs, disposers }
  }

  it('never creates or edits a legacy user-level guardian schedule and syncs per-agent bindings', async () => {
    vi.useFakeTimers()
    const bootRoot = await mkdtemp(join(tmpdir(), 'kb-guardian-boot-'))
    let disposers: Array<() => unknown> = []
    try {
      const usersRoot = join(bootRoot, 'users')
      const bootStore = new GuardianSessionStore(usersRoot)
      await bootStore.write(state(LOCAL_USER_ID, 'session-legacy-guardian'))
      const rawBefore = await readFile(bootStore.filePath(LOCAL_USER_ID), 'utf8')
      const run = await boot(bootRoot)
      disposers = run.disposers
      await vi.advanceTimersByTimeAsync(3100)
      await vi.waitFor(async () => {
        expect((await bootStore.readAgent(LOCAL_USER_ID, 'bot-a'))?.sessionId).toBe('session-guardian-a')
      })
      expect(run.bootSchedule.creates).toEqual([])
      expect(run.bootSchedule.edits).toEqual([])
      expect(run.bootSchedule.runs).toEqual([])
      expect(await readFile(bootStore.filePath(LOCAL_USER_ID), 'utf8')).toBe(rawBefore)
      expect(await bootStore.isGuardianSession('session-guardian-a')).toBe(true)
      expect(run.bootLogs.info.join('\n')).toContain('session-guardian-a')
    } finally {
      for (const dispose of disposers) await dispose()
      vi.useRealTimers()
      await rm(bootRoot, { recursive: true, force: true })
    }
  })

  it('migrates the legacy user memory tree into bot-super on boot with a backup and is idempotent', async () => {
    const bootRoot = await mkdtemp(join(tmpdir(), 'kb-migration-boot-'))
    let disposers: Array<() => unknown> = []
    try {
      const actualRoot = join(bootRoot, 'actual')
      const legacyMemory = join(actualRoot, 'personal', LOCAL_USER_ID, '个人记忆图谱')
      const legacyGraph = join(actualRoot, 'personal', LOCAL_USER_ID, '.graphs', 'personal-memory')
      await mkdir(join(legacyMemory, 'preference'), { recursive: true })
      await writeFile(join(legacyMemory, 'preference', 'mem-1.md'), 'legacy body\n')
      await mkdir(legacyGraph, { recursive: true })
      await writeFile(join(legacyGraph, 'graph.rl'), 'graph data\n')

      const first = await boot(bootRoot)
      disposers = first.disposers
      const targetMemory = join(actualRoot, 'personal', LOCAL_USER_ID, 'agents', 'bot-super', '个人记忆图谱', 'preference', 'mem-1.md')
      const targetGraph = join(actualRoot, 'personal', LOCAL_USER_ID, 'agents', 'bot-super', '.graphs', 'personal-memory', 'graph.rl')
      await vi.waitFor(async () => {
        expect(existsSync(targetMemory)).toBe(true)
        expect(existsSync(targetGraph)).toBe(true)
      })
      await expect(stat(legacyMemory)).rejects.toThrow()
      const backupRoot = join(actualRoot, '.memory', 'migration-backups')
      expect(existsSync(backupRoot)).toBe(true)
      const backupDirs = await import('node:fs/promises').then(fs => fs.readdir(backupRoot))
      expect(backupDirs.some(name => name.startsWith(`legacy-${LOCAL_USER_ID}-`))).toBe(true)
      expect(first.bootLogs.info.join('\n')).toContain('migrated legacy personal memory')

      for (const dispose of disposers) await dispose()
      disposers = []
      const backupCount = backupDirs.length
      const second = await boot(bootRoot)
      disposers = second.disposers
      await new Promise(resolve => setTimeout(resolve, 50))
      const backupDirsAfter = await import('node:fs/promises').then(fs => fs.readdir(backupRoot))
      expect(backupDirsAfter.length).toBe(backupCount)
      expect(existsSync(targetMemory)).toBe(true)
    } finally {
      for (const dispose of disposers) await dispose()
      await rm(bootRoot, { recursive: true, force: true })
    }
  })
})