import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { GraphViewer } from '../src/graphPolicy.ts'
import { MemoryStore } from '../src/memoryStore.ts'
import { MemoryGraphWriter } from '../src/memoryGraphWriter.ts'
import type { MemoryRecordToolHost } from '../src/memoryRecordTool.ts'
import { createMemoryRecordTools } from '../src/memoryRecordTool.ts'
import type { MemoryContextToolResult, MemoryToolHost } from '../src/memoryTools.ts'
import { createMemoryTools } from '../src/memoryTools.ts'
import {
  agentIdFromExecContext,
  agentScopeRoot,
  canWriteAgentMemory,
  isSafeAgentId,
  memoryAccessConfigPath,
  parseMemoryAccessConfig,
  personalMemoryRootFor,
  readAgentMemoryAccess,
  resolveMemoryAccessTargets,
} from '../src/memoryAgentScope.ts'
import { migrateLegacyPersonalMemoryToAgent } from '../src/memoryAgentMigration.ts'

const roots: string[] = []
async function tempRoot(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'kb-agent-scope-'))
  roots.push(directory)
  return directory
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

const viewer = (agentId?: string): GraphViewer => ({
  userId: 'u1',
  isAdmin: false,
  isSuperAdmin: false,
  visibleDepartmentCodes: [],
  ...(agentId === undefined ? {} : { agentId }),
})

async function seedFact(scopeRoot: string, agentId: string | undefined, key: string, statement: string): Promise<string> {
  const store = new MemoryStore(personalMemoryRootFor(scopeRoot, agentId))
  const written = await store.upsertFact({
    type: 'fact',
    factKind: 'clarification',
    key,
    statement,
    privacy: 'normal',
  })
  return written.id
}

async function writeAccessConfig(scopeRoot: string, agentId: string, value: unknown): Promise<void> {
  const path = memoryAccessConfigPath(scopeRoot, agentId)
  await mkdir(join(scopeRoot, 'agents', agentId), { recursive: true })
  await writeFile(path, JSON.stringify(value))
}

function searchTool(host: MemoryToolHost) {
  const found = createMemoryTools(host).find(definition => definition.name === 'memory_search')
  if (found === undefined) throw new Error('missing memory_search')
  return found as unknown as {
    execute(args: Record<string, unknown>, exec?: unknown): Promise<MemoryContextToolResult>
  }
}

function recordTool(host: MemoryRecordToolHost, name = 'memory_record') {
  const found = createMemoryRecordTools(host).find(definition => definition.name === name)
  if (found === undefined) throw new Error('missing ' + name)
  return found as unknown as {
    execute(args: Record<string, unknown>, exec?: unknown): Promise<Record<string, unknown>>
  }
}

describe('memory agent path helpers', () => {
  it('keeps the legacy personal memory path without an agent id', () => {
    const scope = join('/kb', 'personal', 'u1')
    expect(agentScopeRoot(scope)).toBe(scope)
    expect(agentScopeRoot(scope, '')).toBe(scope)
    expect(agentScopeRoot(scope, '   ')).toBe(scope)
    expect(personalMemoryRootFor(scope)).toBe(join(scope, '个人记忆图谱'))
  })

  it('places an agent-bound tree under agents/<agentId>/个人记忆图谱', () => {
    const scope = join('/kb', 'personal', 'u1')
    expect(agentScopeRoot(scope, 'bot-a')).toBe(join(scope, 'agents', 'bot-a'))
    expect(personalMemoryRootFor(scope, 'bot-a')).toBe(join(scope, 'agents', 'bot-a', '个人记忆图谱'))
    expect(memoryAccessConfigPath(scope, 'bot-a')).toBe(join(scope, 'agents', 'bot-a', 'memory-access.json'))
  })

  it('rejects unsafe agent ids instead of falling back to the legacy tree', () => {
    const scope = join('/kb', 'personal', 'u1')
    for (const unsafe of ['../bot', 'a/b', 'a\\b', '.', '..', 'a\0b']) {
      expect(isSafeAgentId(unsafe)).toBe(false)
      expect(() => personalMemoryRootFor(scope, unsafe)).toThrow(/unsafe agent id/i)
    }
  })

  it('extracts agentId explicitly from exec.agent.session.header.agentId only', () => {
    expect(agentIdFromExecContext({
      agent: { id: 'session-1', session: { header: { agentId: 'bot-a' } } },
    })).toBe('bot-a')
    expect(agentIdFromExecContext({ agent: { id: 'session-1' } })).toBeUndefined()
    expect(agentIdFromExecContext({ agent: { id: 'session-1', session: { header: { agentPreset: 'bot-a' } } } })).toBeUndefined()
    expect(agentIdFromExecContext(undefined)).toBeUndefined()
  })
})

describe('memory access grants', () => {
  it('accepts both { memoryAccess: [...] } and a bare array, merging duplicate agents to shared', () => {
    expect(parseMemoryAccessConfig({ memoryAccess: [] })).toEqual([])
    expect(parseMemoryAccessConfig([
      { agentId: 'a', mode: 'read' },
      { agentId: 'a', mode: 'shared' },
      { agentId: 'b', mode: 'shared' },
      { agentId: 'b', mode: 'read' },
    ])).toEqual([
      { agentId: 'a', mode: 'shared' },
      { agentId: 'b', mode: 'shared' },
    ])
  })

  it('rejects malformed grant files loudly', () => {
    expect(() => parseMemoryAccessConfig({})).toThrow(/memoryAccess/i)
    expect(() => parseMemoryAccessConfig([{ agentId: '../x', mode: 'read' }])).toThrow(/agentId/i)
    expect(() => parseMemoryAccessConfig([{ agentId: 'a', mode: 'write' }])).toThrow(/mode/i)
  })

  it('treats a missing config file as own-memory-only and rejects invalid JSON', async () => {
    const root = await tempRoot()
    const scope = join(root, 'personal', 'u1')
    expect(await readAgentMemoryAccess(scope, 'bot-a')).toEqual([])
    expect(await readAgentMemoryAccess(scope)).toEqual([])

    await writeAccessConfig(scope, 'bot-a', { memoryAccess: [{ agentId: 'bot-b', mode: 'read' }] })
    expect(await readAgentMemoryAccess(scope, 'bot-a')).toEqual([{ agentId: 'bot-b', mode: 'read' }])

    await writeFile(memoryAccessConfigPath(scope, 'bot-a'), '{not json')
    await expect(readAgentMemoryAccess(scope, 'bot-a')).rejects.toThrow(/not valid JSON/i)
  })

  it('resolves extra read roots excluding the caller itself', () => {
    const scope = join('/kb', 'personal', 'u1')
    const targets = resolveMemoryAccessTargets(scope, 'bot-a', [
      { agentId: 'bot-a', mode: 'shared' },
      { agentId: 'bot-b', mode: 'read' },
      { agentId: 'bot-c', mode: 'shared' },
    ])
    expect(targets).toEqual([
      { agentId: 'bot-b', mode: 'read', memoryRoot: personalMemoryRootFor(scope, 'bot-b') },
      { agentId: 'bot-c', mode: 'shared', memoryRoot: personalMemoryRootFor(scope, 'bot-c') },
    ])
  })

  it('allows writes to own namespace and only shared grants elsewhere', () => {
    expect(canWriteAgentMemory('bot-a', 'bot-a', [])).toBe(true)
    expect(canWriteAgentMemory(undefined, undefined, [])).toBe(true)
    expect(canWriteAgentMemory('bot-a', 'bot-b', [])).toBe(false)
    expect(canWriteAgentMemory('bot-a', 'bot-b', [{ agentId: 'bot-b', mode: 'read' }])).toBe(false)
    expect(canWriteAgentMemory('bot-a', 'bot-b', [{ agentId: 'bot-b', mode: 'shared' }])).toBe(true)
    expect(canWriteAgentMemory(undefined, 'bot-b', [{ agentId: 'bot-b', mode: 'shared' }])).toBe(false)
  })
})

describe('memory_search agent scoping', () => {
  it('reads own agent tree plus granted read/shared trees and omits ungranted agents', async () => {
    const root = await tempRoot()
    const scope = join(root, 'personal', 'u1')
    const ownId = await seedFact(scope, 'bot-a', 'own', 'alpha own memory')
    const readId = await seedFact(scope, 'bot-b', 'read', 'beta shared-read memory')
    await seedFact(scope, 'bot-c', 'hidden', 'gamma hidden memory')
    await writeAccessConfig(scope, 'bot-a', {
      memoryAccess: [
        { agentId: 'bot-b', mode: 'read' },
        { agentId: 'bot-a', mode: 'shared' },
      ],
    })

    const resolved: Array<string | undefined> = []
    const host: MemoryToolHost = {
      resolveCaller: async agentId => {
        resolved.push(agentId)
        return viewer(agentId)
      },
      usersRoot: join(root, 'users'),
      personalMemoryRoot: current => personalMemoryRootFor(scope, current.agentId),
      extraMemoryRoots: async current => {
        if (current.agentId === undefined) return []
        return resolveMemoryAccessTargets(scope, current.agentId, await readAgentMemoryAccess(scope, current.agentId))
      },
      loadGraphs: async () => [],
      canManage: async () => false,
      isMemoryEnabled: async () => true,
      isProactiveEnabled: async () => true,
    }

    const result = await searchTool(host).execute({}, {
      agent: { id: 'session-1', session: { header: { agentId: 'bot-a' } } },
    })
    expect(resolved).toEqual(['bot-a'])
    const personal = result.context.entries.filter(entry => entry.mode === 'personal')
    expect(personal.map(entry => entry.sourceId).sort()).toEqual([ownId, readId].sort())
    const fromBotB = personal.find(entry => entry.sourceId === readId)
    expect(fromBotB?.agentId).toBe('bot-b')
    expect(personal.find(entry => entry.sourceId === ownId)?.agentId).toBeUndefined()
    expect(result.rendered).toContain('- agent: bot-b')
  })

  it('query recall runs inside each granted root', async () => {
    const root = await tempRoot()
    const scope = join(root, 'personal', 'u1')
    await seedFact(scope, 'bot-a', 'own', 'alpha own memory')
    const readId = await seedFact(scope, 'bot-b', 'read', 'beta shared-read memory')
    await seedFact(scope, 'bot-c', 'hidden', 'gamma hidden memory')
    await writeAccessConfig(scope, 'bot-a', {
      memoryAccess: [{ agentId: 'bot-b', mode: 'read' }],
    })
    const host: MemoryToolHost = {
      resolveCaller: async agentId => viewer(agentId),
      usersRoot: join(root, 'users'),
      personalMemoryRoot: current => personalMemoryRootFor(scope, current.agentId),
      extraMemoryRoots: async current => current.agentId === undefined
        ? []
        : resolveMemoryAccessTargets(scope, current.agentId, await readAgentMemoryAccess(scope, current.agentId)),
      loadGraphs: async () => [],
      canManage: async () => false,
      isMemoryEnabled: async () => true,
      isProactiveEnabled: async () => true,
    }
    const result = await searchTool(host).execute({ query: 'beta' }, {
      agent: { id: 'session-1', session: { header: { agentId: 'bot-a' } } },
    })
    const personal = result.context.entries.filter(entry => entry.mode === 'personal')
    expect(personal.map(entry => entry.sourceId)).toEqual([readId])
    expect(personal[0]?.agentId).toBe('bot-b')
  })

  it('keeps the legacy user-wide tree when the session has no agentId', async () => {
    const root = await tempRoot()
    const scope = join(root, 'personal', 'u1')
    const legacyId = await seedFact(scope, undefined, 'legacy', 'legacy memory')
    await seedFact(scope, 'bot-a', 'agent', 'agent memory')
    const resolved: Array<string | undefined> = []
    const host: MemoryToolHost = {
      resolveCaller: async agentId => {
        resolved.push(agentId)
        return viewer(agentId)
      },
      usersRoot: join(root, 'users'),
      personalMemoryRoot: current => personalMemoryRootFor(scope, current.agentId),
      loadGraphs: async () => [],
      canManage: async () => false,
      isMemoryEnabled: async () => true,
      isProactiveEnabled: async () => true,
    }
    const result = await searchTool(host).execute({}, { agent: { id: 'session-1' } })
    expect(resolved).toEqual([undefined])
    expect(result.context.entries.filter(entry => entry.mode === 'personal').map(entry => entry.sourceId))
      .toEqual([legacyId])
  })
})

describe('memory_record agent scoping and shared writes', () => {
  async function recordFixture(): Promise<{
    root: string
    scope: string
    host: MemoryRecordToolHost
    scopesRequested: Array<{ userId: string; agentId?: string }>
  }> {
    const root = await tempRoot()
    const scope = join(root, 'personal', 'u1')
    const stores = new Map<string, MemoryStore>()
    const writers = new Map<string, MemoryGraphWriter>()
    const scopesRequested: Array<{ userId: string; agentId?: string }> = []
    const host: MemoryRecordToolHost = {
      resolveCaller: async agentId => ({ userId: 'u1', ...(agentId === undefined ? {} : { agentId }) }),
      isGuardianSession: async sessionId => sessionId === 'guardian-1',
      storeFor: async (userId, agentId) => {
        scopesRequested.push({ userId, ...(agentId === undefined ? {} : { agentId }) })
        const key = agentId ?? '(legacy)'
        let store = stores.get(key)
        if (store === undefined) {
          store = new MemoryStore(personalMemoryRootFor(scope, agentId))
          stores.set(key, store)
        }
        return store
      },
      graphWriterFor: (userId, agentId) => {
        const key = agentId ?? '(legacy)'
        let writer = writers.get(key)
        if (writer === undefined) {
          writer = new MemoryGraphWriter({ scopeRoot: agentScopeRoot(scope, agentId) })
          writers.set(key, writer)
        }
        return writer
      },
      canWriteAgentMemory: async (caller, targetAgentId) => {
        if (caller.agentId === undefined) return false
        const grants = await readAgentMemoryAccess(scope, caller.agentId)
        return canWriteAgentMemory(caller.agentId, targetAgentId, grants)
      },
      skillsRootFor: async () => join(root, 'skills'),
    }
    return { root, scope, host, scopesRequested }
  }

  it('writes to the caller agent namespace by default', async () => {
    const fixture = await recordFixture()
    const result = await recordTool(fixture.host).execute({
      type: 'preference',
      topic: '输出风格',
      value: '结论先行',
      privacy: 'normal',
      aliases: ['conclusion first'],
    }, { agent: { id: 'guardian-1', session: { header: { agentId: 'bot-a' } } } })
    expect(result.ok).toBe(true)
    expect(fixture.scopesRequested).toEqual([{ userId: 'u1', agentId: 'bot-a' }])
    const path = join(fixture.scope, 'agents', 'bot-a', '个人记忆图谱', 'preference', `${result.id as string}.md`)
    expect(await readFile(path, 'utf8')).toContain('结论先行')
  })

  it('writes another agent namespace only with a shared grant and tracks the target', async () => {
    const fixture = await recordFixture()
    await writeAccessConfig(fixture.scope, 'bot-a', {
      memoryAccess: [
        { agentId: 'bot-b', mode: 'shared' },
        { agentId: 'bot-c', mode: 'read' },
      ],
    })
    const result = await recordTool(fixture.host).execute({
      type: 'preference',
      topic: '共享风格',
      value: '结论先行',
      privacy: 'normal',
      aliases: ['conclusion first'],
      targetAgentId: 'bot-b',
    }, { agent: { id: 'guardian-1', session: { header: { agentId: 'bot-a' } } } })
    expect(result.ok).toBe(true)
    expect(fixture.scopesRequested).toEqual([{ userId: 'u1', agentId: 'bot-b' }])
    const path = join(fixture.scope, 'agents', 'bot-b', '个人记忆图谱', 'preference', `${result.id as string}.md`)
    expect(await readFile(path, 'utf8')).toContain('结论先行')

    await expect(recordTool(fixture.host).execute({
      type: 'preference',
      topic: '不可写',
      value: '结论先行',
      privacy: 'normal',
      aliases: ['conclusion first'],
      targetAgentId: 'bot-c',
    }, { agent: { id: 'guardian-1', session: { header: { agentId: 'bot-a' } } } }))
      .rejects.toThrow(/may not write into agent "bot-c"/i)
    expect(fixture.scopesRequested).toEqual([{ userId: 'u1', agentId: 'bot-b' }])
  })

  it('refuses cross-agent writes from a legacy no-agent session', async () => {
    const fixture = await recordFixture()
    await writeAccessConfig(fixture.scope, 'bot-b', {
      memoryAccess: [{ agentId: 'bot-c', mode: 'shared' }],
    })
    await expect(recordTool(fixture.host).execute({
      type: 'preference',
      topic: 'x',
      value: '结论先行',
      privacy: 'normal',
      aliases: ['conclusion first'],
      targetAgentId: 'bot-c',
    }, { agent: { id: 'guardian-1' } })).rejects.toThrow(/may not write/i)
    expect(fixture.scopesRequested).toEqual([])
  })
})

describe('legacy personal memory migration helper', () => {
  async function seedLegacy(root: string): Promise<{ legacyMemory: string; legacyGraph: string }> {
    const scope = join(root, 'personal', 'u1')
    const legacyMemory = join(scope, '个人记忆图谱')
    const legacyGraph = join(scope, '.graphs', 'personal-memory')
    await mkdir(join(legacyMemory, 'preference'), { recursive: true })
    await writeFile(join(legacyMemory, 'preference', 'mem-1.md'), 'legacy body\n')
    await mkdir(legacyGraph, { recursive: true })
    await writeFile(join(legacyGraph, 'graph.rl'), 'graph data\n')
    return { legacyMemory, legacyGraph }
  }

  it('defaults to dry-run and reports planned moves without touching files', async () => {
    const root = await tempRoot()
    const { legacyMemory, legacyGraph } = await seedLegacy(root)
    const result = await migrateLegacyPersonalMemoryToAgent({ actualRoot: root, userId: 'u1', agentId: 'super' })
    expect(result.applied).toBe(false)
    expect(result.moves.map(move => move.action)).toEqual(['planned', 'planned'])
    expect(result.agentScopeRoot).toBe(join(root, 'personal', 'u1', 'agents', 'super'))
    expect(result.backupDir).toBeUndefined()
    expect(await readFile(join(legacyMemory, 'preference', 'mem-1.md'), 'utf8')).toContain('legacy body')
    expect(await stat(legacyGraph)).toBeDefined()
  })

  it('moves the legacy memory tree and personal graph into the super agent namespace', async () => {
    const root = await tempRoot()
    await seedLegacy(root)
    const result = await migrateLegacyPersonalMemoryToAgent({
      actualRoot: root, userId: 'u1', agentId: 'super', apply: true,
    })
    expect(result.applied).toBe(true)
    expect(result.moves.map(move => move.action)).toEqual(['moved', 'moved'])
    expect(result.backupDir).toBeDefined()
    expect(await readFile(join(result.backupDir!, '个人记忆图谱', 'preference', 'mem-1.md'), 'utf8')).toContain('legacy body')
    expect(await readFile(join(result.backupDir!, '.graphs', 'personal-memory', 'graph.rl'), 'utf8')).toContain('graph data')
    const agentScope = join(root, 'personal', 'u1', 'agents', 'super')
    expect(await readFile(join(agentScope, '个人记忆图谱', 'preference', 'mem-1.md'), 'utf8')).toContain('legacy body')
    expect(await readFile(join(agentScope, '.graphs', 'personal-memory', 'graph.rl'), 'utf8')).toContain('graph data')
    await expect(stat(join(root, 'personal', 'u1', '个人记忆图谱'))).rejects.toThrow()
    const rerun = await migrateLegacyPersonalMemoryToAgent({
      actualRoot: root, userId: 'u1', agentId: 'super', apply: true,
    })
    expect(rerun.moves.map(move => move.action)).toEqual(['skip-missing', 'skip-missing'])
    expect(rerun.backupDir).toBeUndefined()
  })

  it('refuses to overwrite an existing agent target', async () => {
    const root = await tempRoot()
    await seedLegacy(root)
    const targetMemory = join(root, 'personal', 'u1', 'agents', 'super', '个人记忆图谱')
    await mkdir(targetMemory, { recursive: true })
    const dry = await migrateLegacyPersonalMemoryToAgent({ actualRoot: root, userId: 'u1', agentId: 'super' })
    expect(dry.moves[0]?.action).toBe('conflict')
    await expect(migrateLegacyPersonalMemoryToAgent({
      actualRoot: root, userId: 'u1', agentId: 'super', apply: true,
    })).rejects.toThrow(/already exists/i)
    // Nothing was moved by the refused run.
    expect(await readFile(join(root, 'personal', 'u1', '个人记忆图谱', 'preference', 'mem-1.md'), 'utf8'))
      .toContain('legacy body')
    await expect(stat(join(root, 'personal', 'u1', '.graphs', 'personal-memory'))).resolves.toBeDefined()
  })
})
