// @ts-nocheck
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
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
  storageRoot: '',
  memoryUsersRoot: '',
  memorySkillsRoot: '',
  memoryAgentsMdPath: '',
  memoryIdleMinutes: 30,
  memoryDefaultEnabledPermission: '',
  ruleGovernance: { missThreshold: 1, violationThreshold: 1, windowDays: 30, halfLifeDays: 30 },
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

async function boot(root: string, indexDir: string) {
  const tools = []
  const disposers = []
  const listeners = new Map()
  const ctx = {
    ...fakeContextServices(),
    effect(factory) { disposers.push(factory()) },
    inject() {},
    on(event, handler) {
      const set = listeners.get(event) ?? new Set()
      set.add(handler)
      listeners.set(event, set)
      return () => set.delete(handler)
    },
    credentials: { async resolve() { return { value: 'token' } } },
    webServer: {
      getOrigin: () => 'http://127.0.0.1:3080',
      register: () => () => undefined,
    },
    tools: { register(definition) { tools.push(definition); return () => undefined } },
    logger: { warn() {}, info() {} },
    agents: {
      get: () => undefined,
      create: async () => { throw new Error('not used') },
      resume: async () => { throw new Error('not used') },
    },
    sessionTitle: { rename() {} },
    agentPresets: { composedPreset: () => 'standard' },
    agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
  }
  apply(ctx, {
    ...BASE,
    actualRoot: root,
    viewRoot: root,
    mountPoint: root,
    memoryUsersRoot: root,
    memorySkillsRoot: join(root, 'skills'),
    memoryAgentsMdPath: join(root, 'AGENTS.md'),
    indexDir,
  })
  return { listeners, disposers }
}

const roots = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })))
})

async function waitForFile(path: string): Promise<void> {
  const deadline = Date.now() + 3000
  for (;;) {
    try {
      await stat(path)
      return
    } catch {
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${path}`)
      await new Promise(resolve => setTimeout(resolve, 25))
    }
  }
}

describe('guardian turn-end scene sync follows the Session header agentId', () => {
  it('writes the scene graph under the guardian session agent namespace and falls back to legacy without agentId', async () => {
    const root = await mkdtemp(join(tmpdir(), 'kb-guardian-scene-agent-'))
    const indexDir = await mkdtemp(join(tmpdir(), 'kb-guardian-scene-index-'))
    roots.push(root, indexDir)
    const userDir = join(root, 'local')
    await mkdir(userDir, { recursive: true })
    await writeFile(join(userDir, 'settings.json'), JSON.stringify({
      version: 2, memoryEnabled: false, consolidationIntervalMinutes: 60,
    }))
    await writeFile(join(userDir, 'guardian.json'), JSON.stringify({
      version: 1, userId: 'local', sessionId: 'session-g1', title: GUARDIAN_SESSION_TITLE,
      createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    }))
    const { listeners, disposers } = await boot(root, indexDir)
    try {
      const handlers = [...(listeners.get('session/event') ?? [])]
      expect(handlers).toHaveLength(1)
      const emit = (session, event) => {
        for (const handler of handlers) handler(session, event)
      }

      emit({ id: 'session-g1', header: { agentId: 'bot-a' } }, { type: 'turn/end' })
      const agentGraph = join(root, 'personal', 'local', 'agents', 'bot-a', '.graphs', 'personal-memory', 'graph.rl')
      const legacyGraph = join(root, 'personal', 'local', '.graphs', 'personal-memory', 'graph.rl')
      await waitForFile(agentGraph)
      await expect(stat(legacyGraph)).rejects.toThrow()

      emit({ id: 'session-g1', header: {} }, { type: 'turn/end' })
      await waitForFile(legacyGraph)
    } finally {
      for (const dispose of disposers) { try { dispose() } catch {} }
    }
  }, 15_000)
})
