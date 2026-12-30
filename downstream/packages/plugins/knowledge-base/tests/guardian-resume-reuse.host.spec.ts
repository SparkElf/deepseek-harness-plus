// @ts-nocheck
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, type Config } from '../src/index.ts'
import { GUARDIAN_SESSION_TITLE } from '../src/guardianSession.ts'
import { fakeContextServices } from './helpers/fakeContextServices.ts'

const BASE: Config = {
  baseUrl: '',
  credentialRef: 'DATAOPS_ACCESS_TOKEN',
  timeoutMs: 1_000,
  storageMode: 'local',
  storageProtocol: 'sshfs',
  mountPoint: '/tmp/kb-not-used',
  actualRoot: '/tmp/kb-not-used',
  viewRoot: '/tmp/kb-not-used',
  permitted: '',
  nfsServer: '',
  sshHost: '',
  sshUser: '',
  sshPort: 22,
  sshKeyRef: '',
  sshRemotePath: '',
  sshMountOptions: '',
  mineruTier: 'basic',
  mineruBackend: 'onnx',
  mineruPort: 8000,
  mineruBaseUrl: '',
  mineruMemoryMaxMiB: 4096,
  publishDir: '',
}

const fakeAgent = id => ({
  id,
  session: { id },
  status: 'idle',
  followup() {},
})

// Boot the real plugin wiring with a drifting workspace head: the durable
// guardian cwd (/root/projects) differs from resolveGuardianCwd()'s anchor
// (/drifted-ws), and the persisted header still reports /root/projects. Before
// the fix resumeAgent rejected that mismatch and forked a new guardian; after
// the fix it resumes by sessionId.
const boot = async (usersRoot, { live = false, resumeFails = false } = {}) => {
  const tools = []
  const disposers = []
  const resumed = []
  const created = []
  const liveAgents = new Map()
  if (live) liveAgents.set('session-g1', fakeAgent('session-g1'))
  const registry = {
    // No stable default and the launch dir is unregistered, so the anchor falls
    // to the registry head — which has drifted away from the guardian cwd.
    defaultWorkspace: undefined,
    environments: { mainDirectory: id => id },
    resolveByPath: async () => undefined,
    list: () => [{ id: 'ws-drift', defaultEnvironmentId: '/drifted-ws', title: 'Drifted' }],
    pinSession: async () => {},
  }
  const schedule = {
    list: async () => ({ items: [{ id: 'task-1', title: GUARDIAN_SESSION_TITLE, target: { kind: 'session', sessionId: 'session-g1' } }] }),
    create: async () => ({ id: 'task-1', target: { kind: 'session', sessionId: 'session-g1' } }),
    edit: async () => ({}),
    run: async () => ({}),
  }
  const ctx = {
    ...fakeContextServices({
      workspaceRegistry: registry,
      schedule,
      // The persisted guardian header reports the original cwd; the old
      // resumeAgent probed this and rejected the resume on the anchor mismatch.
      sessionPersistence: { open: async () => ({ header: { cwd: '/root/projects' }, close: async () => {} }) },
    }),
    effect(factory) { disposers.push(factory()) },
    inject() {},
    credentials: { async resolve() { return { value: 'token' } } },
    webServer: {
      // `inject` waits for the listener, so the real service always answers an
      // origin here; the stand-in mirrors that contract.
      getOrigin: () => 'http://127.0.0.1:3080',
      register(route) { return () => undefined },
    },
    tools: { register(definition) { tools.push(definition); return () => undefined } },
    logger: { warn() {}, info() {} },
    agents: {
      get: id => liveAgents.get(id),
      create: async (input) => { created.push(input.sessionId); return { agent: fakeAgent(input.sessionId) } },
      resume: async (input) => {
        resumed.push(input.resumeSessionId)
        if (resumeFails) throw new Error('session persistence was deleted')
        return { agent: fakeAgent(input.resumeSessionId) }
      },
    },
    sessionTitle: { rename() {} },
    agentPresets: { composedPreset: () => 'standard' },
    agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
  }
  apply(ctx, { ...BASE, actualRoot: usersRoot, memoryUsersRoot: usersRoot })
  const tool = tools.find(item => item.name === 'memory_guardian_send')
  expect(tool).toBeDefined()
  return { tool, resumed, created, disposers }
}

const seedBinding = async (usersRoot, sessionId) => {
  const dir = join(usersRoot, 'local')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ version: 2, memoryEnabled: true, consolidationIntervalMinutes: 60 }))
  await writeFile(join(dir, 'guardian.json'), JSON.stringify({
    version: 1, userId: 'local', sessionId, title: GUARDIAN_SESSION_TITLE,
    createdAt: '2026-12-07T00:00:00.000Z', updatedAt: '2026-12-07T00:00:00.000Z',
  }))
}

const readBinding = async usersRoot =>
  JSON.parse(await readFile(join(usersRoot, 'local', 'guardian.json'), 'utf8')).sessionId

const cleanup = async (root, disposers = []) => {
  for (const dispose of disposers) { try { dispose() } catch {} }
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
}

afterEach(() => { vi.unstubAllGlobals() })

describe('guardian resume reuse by bound sessionId (cwd anchor drift)', () => {
  it('resumes the bound guardian despite a drifted cwd anchor instead of forking a new session', async () => {
    const root = await mkdtemp(join(tmpdir(), 'kb-guardian-reuse-'))
    let disposers = []
    try {
      await seedBinding(root, 'session-g1')
      const { tool, resumed, created, disposers: d } = await boot(root)
      disposers = d
      const result = await tool.execute({ reason: 'idle', sessionId: 'session-source' }, {})
      expect(result).toMatchObject({ ok: true, sessionId: 'session-g1', created: false })
      expect(resumed).toEqual(['session-g1'])
      expect(created).toEqual([])
      expect(await readBinding(root)).toBe('session-g1')
    } finally {
      await cleanup(root, disposers)
    }
  })

  it('reuses a live bound guardian without resuming or creating', async () => {
    const root = await mkdtemp(join(tmpdir(), 'kb-guardian-reuse-'))
    let disposers = []
    try {
      await seedBinding(root, 'session-g1')
      const { tool, resumed, created, disposers: d } = await boot(root, { live: true })
      disposers = d
      const result = await tool.execute({ reason: 'idle', sessionId: 'session-source' }, {})
      expect(result).toMatchObject({ ok: true, sessionId: 'session-g1', created: false })
      expect(resumed).toEqual([])
      expect(created).toEqual([])
      expect(await readBinding(root)).toBe('session-g1')
    } finally {
      await cleanup(root, disposers)
    }
  })

  it('creates and writes back a new binding only when the bound session is gone', async () => {
    const root = await mkdtemp(join(tmpdir(), 'kb-guardian-reuse-'))
    let disposers = []
    try {
      await seedBinding(root, 'session-g1')
      const { tool, created, disposers: d } = await boot(root, { resumeFails: true })
      disposers = d
      const result = await tool.execute({ reason: 'idle', sessionId: 'session-source' }, {})
      expect(result).toMatchObject({ ok: true, created: true })
      expect(created).toHaveLength(1)
      expect(result.sessionId).toBe(created[0])
      expect(result.sessionId).not.toBe('session-g1')
      expect(await readBinding(root)).toBe(result.sessionId)
    } finally {
      await cleanup(root, disposers)
    }
  })
})
