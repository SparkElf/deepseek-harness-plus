// @ts-nocheck
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { apply, LOCAL_USER_ID, type Config } from '../src/index.ts'
import { personalMemoryRootFor } from '../src/memoryAgentScope.ts'
import { MemoryStore } from '../src/memoryStore.ts'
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

async function boot(root: string, indexDir: string, services: Record<string, unknown> = {}) {
  const routes = []
  const tools = []
  const disposers = []
  const ctx = {
    ...fakeContextServices(services),
    effect(factory) { disposers.push(factory()) },
    inject() {},
    credentials: { async resolve() { return { value: 'token' } } },
    webServer: {
      getOrigin: () => 'http://127.0.0.1:3080',
      register(route) { routes.push(route); return () => undefined },
    },
    tools: { register(definition) { tools.push(definition); return () => undefined } },
    logger: { warn() {}, info() {} },
    agents: { get: () => undefined, create: async () => { throw new Error('not used') }, resume: async () => { throw new Error('not used') } },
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
  const route = routes.find(item => item.path === '/knowledge-base/api')
  expect(route).toBeDefined()
  return { route, disposers }
}

async function call(route, methodWithQuery: string, body: Record<string, unknown> = {}) {
  let reply = {}
  let status = 0
  const req = {
    url: `/knowledge-base/api/${methodWithQuery}`,
    on(event, handler) {
      if (event === 'data') handler(Buffer.from(JSON.stringify(body)))
      if (event === 'end') handler()
      return req
    },
  }
  const res = {
    get statusCode() { return status },
    set statusCode(value) { status = value },
    setHeader: () => undefined,
    end: text => { reply = JSON.parse(text) },
  }
  await route.handler(req, res)
  return { status, body: reply }
}

async function seed(root: string, agentId: string | undefined, statement: string): Promise<string> {
  const store = new MemoryStore(personalMemoryRootFor(join(root, 'personal', LOCAL_USER_ID), agentId))
  const written = await store.upsertFact({
    type: 'fact',
    factKind: 'clarification',
    key: `${agentId ?? 'legacy'}-key`,
    statement,
    privacy: 'normal',
  })
  return written.id
}

async function waitForPath(path: string): Promise<void> {
  const deadline = Date.now() + 3000
  for (;;) {
    try {
      await stat(path)
      return
    } catch (error) {
      if (Date.now() > deadline) throw error
      await new Promise(resolve => setTimeout(resolve, 20))
    }
  }
}

const roots = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('memory HTTP routes scope to ?agentId=', () => {
  async function setup() {
    const root = await mkdtemp(join(tmpdir(), 'kb-memory-route-agent-'))
    const indexDir = await mkdtemp(join(tmpdir(), 'kb-memory-route-index-'))
    roots.push(root, indexDir)
    return { root, indexDir }
  }

  it('lists the requested agent namespace and migrates the legacy user tree to bot-super on boot', async () => {
    const { root, indexDir } = await setup()
    const legacyId = await seed(root, undefined, 'legacy user memory')
    const agentId = await seed(root, 'bot-a', 'agent a memory')
    const { route, disposers } = await boot(root, indexDir)
    try {
      await waitForPath(join(root, 'personal', LOCAL_USER_ID, 'agents', 'bot-super', '个人记忆图谱'))
      const superList = await call(route, 'memory.list?agentId=bot-super')
      expect(superList.status).toBe(200)
      expect((superList.body.entries ?? []).map(entry => entry.id)).toEqual([legacyId])

      const agentList = await call(route, 'memory.list?agentId=bot-a')
      expect(agentList.status).toBe(200)
      expect((agentList.body.entries ?? []).map(entry => entry.id)).toEqual([agentId])

      const legacyList = await call(route, 'memory.list')
      expect(legacyList.status).toBe(200)
      expect(legacyList.body.entries).toEqual([])

      const otherAgent = await call(route, 'memory.list?agentId=bot-b')
      expect(otherAgent.status).toBe(200)
      expect(otherAgent.body.entries).toEqual([])
    } finally {
      for (const dispose of disposers) { try { dispose() } catch {} }
    }
  })

  it('reports the visible bot namespaces from the optional botAgent service', async () => {
    const { root, indexDir } = await setup()
    const { route, disposers } = await boot(root, indexDir, {
      botAgent: {
        listAgents: () => [
          { id: 'bot-super', name: '超级助手' },
          { id: 'bot-a', name: '助手 A' },
          { id: '../escape', name: 'bad' },
          { id: 'bot-a', name: '重复' },
        ],
      },
    })
    try {
      const listed = await call(route, 'memory.agents')
      expect(listed.status).toBe(200)
      expect(listed.body.agents).toEqual([
        { id: 'bot-super', name: '超级助手' },
        { id: 'bot-a', name: '助手 A' },
      ])
      expect(listed.body.defaultAgentId).toBe('bot-super')
    } finally {
      for (const dispose of disposers) { try { dispose() } catch {} }
    }
  })

  it('answers an empty agent list when bot-agent is not mounted', async () => {
    const { root, indexDir } = await setup()
    const { route, disposers } = await boot(root, indexDir)
    try {
      const listed = await call(route, 'memory.agents')
      expect(listed.status).toBe(200)
      expect(listed.body.agents).toEqual([])
      expect(listed.body.defaultAgentId).toBeUndefined()
    } finally {
      for (const dispose of disposers) { try { dispose() } catch {} }
    }
  })

  it('updates and forgets inside the selected agent namespace only', async () => {
    const { root, indexDir } = await setup()
    const legacyId = await seed(root, undefined, 'legacy user memory')
    const agentId = await seed(root, 'bot-a', 'agent a memory')
    const { route, disposers } = await boot(root, indexDir)
    try {
      await waitForPath(join(root, 'personal', LOCAL_USER_ID, 'agents', 'bot-super', '个人记忆图谱'))
      const updated = await call(route, 'memory.update?agentId=bot-a', { id: agentId, content: 'agent a updated' })
      expect(updated.status).toBe(200)
      const get = await call(route, 'memory.get?agentId=bot-a', { id: agentId })
      expect(get.status).toBe(200)
      expect(get.body.content).toContain('agent a updated')

      // The legacy tree entry is not visible through the agent namespace.
      const missing = await call(route, 'memory.get?agentId=bot-a', { id: legacyId })
      expect(missing.status).toBe(404)

      const forgotten = await call(route, 'memory.forget?agentId=bot-a', { id: agentId })
      expect(forgotten.status).toBe(200)
      expect((await call(route, 'memory.get?agentId=bot-a', { id: agentId })).status).toBe(404)
      expect((await call(route, 'memory.get', { id: legacyId })).status).toBe(404)
      expect((await call(route, 'memory.get?agentId=bot-super', { id: legacyId })).status).toBe(200)
    } finally {
      for (const dispose of disposers) { try { dispose() } catch {} }
    }
  })

  it('refuses an unsafe agent id instead of escaping the personal tree', async () => {
    const { root, indexDir } = await setup()
    const { route, disposers } = await boot(root, indexDir)
    try {
      for (const agentId of ['../escape', 'a/b', 'a\\b']) {
        const result = await call(route, `memory.list?agentId=${encodeURIComponent(agentId)}`)
        expect(result.status).toBe(400)
        expect(result.body.error).toMatch(/unsafe agent id/i)
      }
    } finally {
      for (const dispose of disposers) { try { dispose() } catch {} }
    }
  })

  it('reads the promoted source entry from the selected agent namespace', async () => {
    const { root, indexDir } = await setup()
    const legacyId = await seed(root, undefined, 'legacy user memory')
    const agentId = await seed(root, 'bot-a', 'agent a memory')
    const { route, disposers } = await boot(root, indexDir)
    try {
      // Personal deployment can review its own promotion; use the request body
      // path check only to prove the source store selection (missing target id
      // in the legacy namespace must be 404, not a read from the agent tree).
      const promotedAgent = await call(route, 'memory.promote?agentId=bot-a', {
        id: legacyId, targetScope: 'global',
      })
      expect(promotedAgent.status).toBe(404)

      const promotedLegacy = await call(route, 'memory.promote', { id: agentId, targetScope: 'global' })
      expect(promotedLegacy.status).toBe(404)

      const promoted = await call(route, 'memory.promote?agentId=bot-a', { id: agentId, targetScope: 'global' })
      // The personal deployment has no DataOps write seam, so the submit itself
      // is accepted only up to validation; a non-404 answer proves the source
      // entry was read from the agent store.
      expect(promoted.status).not.toBe(404)
    } finally {
      for (const dispose of disposers) { try { dispose() } catch {} }
    }
  })
})
