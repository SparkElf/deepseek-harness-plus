/**
 * The Relate graph-store contract: round-trip fidelity, transactional writes,
 * operation serialization, and the idempotent graph.json → graph.rl migration
 * with its backup/rollback path. Every case runs against the real engine in a
 * unique temporary directory (the single-writer lease is per store path).
 */
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { GraphManifest } from '../src/graphModel.ts'
import {
  GRAPH_JSON_BACKUP_SUFFIX,
  GRAPH_STORE_FILE,
  GraphStoreError,
  createManifest,
  deleteGraphStore,
  exportGraphJson,
  graphStoreExists,
  migrateGraphJson,
  migrateScopeGraphs,
  readManifest,
  rollbackGraphMigration,
  transact,
  writeManifest,
  type GraphManifestRecord,
} from '../src/graphStore.ts'

const CLI = fileURLToPath(new URL('../scripts/migrate-graph-store.mjs', import.meta.url))
const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url))

const roots: string[] = []
async function tempRoot(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'kb-graph-store-'))
  roots.push(directory)
  return directory
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

/** A manifest exercising every optional field, CJK ids/paths and array order. */
function fullManifest(overrides: Partial<GraphManifest> = {}): GraphManifest {
  return {
    schemaVersion: 1,
    id: 'g1',
    name: '采购制度图谱',
    description: 'fixture',
    scope: 'department:OPS',
    version: 3,
    status: 'published',
    owner: 'u1',
    createdAt: '2026-11-12T05:00:00.000Z',
    updatedAt: '2026-11-12T06:00:00.000Z',
    publishedAt: '2026-11-12T06:00:00.000Z',
    tags: ['采购', '制度'],
    visibility: 'department',
    defaultView: { layout: 'hierarchy', direction: 'TB' },
    topics: [{ id: 't1', title: '制度', description: '制度分组' }],
    nodes: [
      { id: 'memory-个人记忆图谱-偏好', path: '个人记忆图谱/偏好.md' },
      { id: 'node-policy', path: '制度/采购制度.md' },
    ],
    edges: [
      { id: 'edge-1', from: 'node-policy', to: 'memory-个人记忆图谱-偏好', type: 'depends_on', doc: '.graphs/g1/links/edge-1.md' },
      { id: 'edge-2', from: 'memory-个人记忆图谱-偏好', to: 'node-policy', type: 'relates_to' },
    ],
    ...overrides,
  }
}

function recordOf(manifest: GraphManifest, extra: Record<string, unknown> = {}): GraphManifestRecord {
  return { manifest, raw: { ...manifest, ...extra } }
}

async function writeJsonManifest(root: string, value: unknown, id = 'g1'): Promise<string> {
  const directory = join(root, '.graphs', id)
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, 'graph.json'), `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  return directory
}

describe('manifest round-trip', () => {
  it('persists every manifest field, unknown extras and array order losslessly', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'g1')
    const manifest = fullManifest()
    const extra = { commit: 'abc123', sourceCommit: 'def456' }

    await createManifest(directory, recordOf(manifest, extra))
    const read = await readManifest(directory)
    expect(read?.manifest).toEqual(manifest)
    expect(read?.raw).toMatchObject(extra)
    expect(await exportGraphJson(directory)).toBe(`${JSON.stringify(read!.raw, null, 2)}\n`)
  })

  it('returns undefined for an absent store without creating any file', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'ghost')
    expect(await readManifest(directory)).toBeUndefined()
    expect(await graphStoreExists(directory)).toBe(false)
    expect(await readdir(root).catch(() => [])).toEqual([])
  })

  it('round-trips the node display cache and keeps it absent on legacy nodes', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'g1')
    const manifest = fullManifest({
      nodes: [
        { id: 'n1', path: '个人记忆图谱/fact/mem-1.md', title: '事实标题', summary: '一句话摘要。' },
        { id: 'n2', path: '个人记忆图谱/lesson/mem-2.md' },
      ],
      edges: [],
    })

    await createManifest(directory, recordOf(manifest))
    const read = await readManifest(directory)

    expect(read?.manifest.nodes).toEqual([
      { id: 'n1', path: '个人记忆图谱/fact/mem-1.md', title: '事实标题', summary: '一句话摘要。' },
      { id: 'n2', path: '个人记忆图谱/lesson/mem-2.md' },
    ])
    // A rewrite without the cache drops it again (no stale display survives).
    await writeManifest(directory, recordOf(fullManifest({
      nodes: [{ id: 'n1', path: '个人记忆图谱/fact/mem-1.md' }],
      edges: [],
    })))
    expect((await readManifest(directory))?.manifest.nodes).toEqual([
      { id: 'n1', path: '个人记忆图谱/fact/mem-1.md' },
    ])
  })

  it('refuses to create over an existing store and replaces topology on write', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'g1')
    await createManifest(directory, recordOf(fullManifest()))
    await expect(createManifest(directory, recordOf(fullManifest()))).rejects.toMatchObject({
      name: 'GraphStoreError',
      code: 'exists',
    } satisfies Partial<GraphStoreError>)

    const next = fullManifest({
      version: 4,
      nodes: [{ id: 'node-only', path: '制度/唯一.md' }],
      edges: [],
    })
    await writeManifest(directory, recordOf(next))
    const read = await readManifest(directory)
    expect(read?.manifest).toEqual(next)
  })

  it('rejects an edge whose endpoint node is missing instead of dropping it silently', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'g1')
    await createManifest(directory, recordOf(fullManifest()))
    const broken = fullManifest({
      edges: [{ id: 'edge-x', from: 'node-policy', to: 'ghost', type: 'depends_on' }],
    })
    await expect(writeManifest(directory, recordOf(broken))).rejects.toMatchObject({
      name: 'GraphStoreError',
      code: 'round-trip',
    } satisfies Partial<GraphStoreError>)
    // The failed write rolled back: the original topology is intact.
    expect((await readManifest(directory))?.manifest).toEqual(fullManifest())
  })

  it('recreates a store at the same path after deleteGraphStore', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'g1')
    await createManifest(directory, recordOf(fullManifest()))
    await deleteGraphStore(directory)
    expect(await graphStoreExists(directory)).toBe(false)
    await createManifest(directory, recordOf(fullManifest({ version: 9 })))
    expect((await readManifest(directory))?.manifest.version).toBe(9)
  })

  it('surfaces a corrupt store file as an open failure', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'g1')
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, GRAPH_STORE_FILE), 'this is not a Relate store', 'utf8')
    await expect(readManifest(directory)).rejects.toMatchObject({
      name: 'GraphStoreError',
      code: 'open-failed',
    } satisfies Partial<GraphStoreError>)
  })
})

describe('transactions and serialization', () => {
  it('rolls the whole transaction back when the callback throws after a write', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'g1')
    await createManifest(directory, recordOf(fullManifest()))

    await expect(transact(directory, async session => {
      await session.writeManifest(recordOf(fullManifest({ version: 99 })))
      // The session sees the uncommitted replacement…
      expect((await session.readManifest())?.manifest.version).toBe(99)
      throw new Error('validation failed')
    })).rejects.toThrow('validation failed')

    // …and the committed state is still the original.
    expect((await readManifest(directory))?.manifest.version).toBe(3)
  })

  it('serializes concurrent read-modify-write transactions without lost updates', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'g1')
    await createManifest(directory, recordOf(fullManifest({ version: 1 })))

    const bump = (): Promise<void> => transact(directory, async session => {
      const record = await session.readManifest()
      const manifest = { ...record!.manifest, version: record!.manifest.version + 1 }
      await session.writeManifest({ manifest, raw: { ...record!.raw, ...manifest } })
    })
    await Promise.all([bump(), bump(), bump()])

    expect((await readManifest(directory))?.manifest.version).toBe(4)
  })
})

describe('graph.json → Relate migration', () => {
  it('migrates once, verifies the round-trip and keeps the source as a backup', async () => {
    const root = await tempRoot()
    const source = { ...fullManifest(), commit: 'abc123' }
    const directory = await writeJsonManifest(root, source)

    const result = await migrateGraphJson(directory)
    expect(result.outcome).toBe('migrated')
    expect(result.backupPath).toBe(join(directory, `graph.json${GRAPH_JSON_BACKUP_SUFFIX}`))
    expect(await graphStoreExists(directory)).toBe(true)
    expect(await readFile(join(directory, 'graph.json'), 'utf8').catch(() => undefined)).toBeUndefined()
    expect(JSON.parse(await readFile(result.backupPath!, 'utf8'))).toEqual(source)

    const read = await readManifest(directory)
    expect(read?.manifest).toEqual(fullManifest())
    expect(read?.raw).toMatchObject({ commit: 'abc123' })

    const again = await migrateGraphJson(directory)
    expect(again.outcome).toBe('already')
    expect(again.backupPath).toBeUndefined()
  })

  it('completes an interrupted migration by backing up the leftover JSON', async () => {
    const root = await tempRoot()
    const directory = await writeJsonManifest(root, fullManifest())
    await createManifest(directory, recordOf(fullManifest()))

    const result = await migrateGraphJson(directory)
    expect(result.outcome).toBe('already')
    expect(result.backupPath).toBe(join(directory, `graph.json${GRAPH_JSON_BACKUP_SUFFIX}`))
    expect(await readFile(join(directory, 'graph.json'), 'utf8').catch(() => undefined)).toBeUndefined()
  })

  it('blocks on invalid JSON or an error-level manifest and touches nothing', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'g1')
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, 'graph.json'), '{ not json', 'utf8')
    const invalid = await migrateGraphJson(directory)
    expect(invalid.outcome).toBe('blocked')
    expect(await graphStoreExists(directory)).toBe(false)
    expect(await readFile(join(directory, 'graph.json'), 'utf8')).toBe('{ not json')

    await writeFile(join(directory, 'graph.json'), JSON.stringify({ ...fullManifest(), schemaVersion: 2 }), 'utf8')
    const wrongSchema = await migrateGraphJson(directory)
    expect(wrongSchema.outcome).toBe('blocked')
    expect(await graphStoreExists(directory)).toBe(false)
  })

  it('reports no-source for a directory without either manifest', async () => {
    const root = await tempRoot()
    const directory = join(root, '.graphs', 'empty')
    await mkdir(directory, { recursive: true })
    expect((await migrateGraphJson(directory)).outcome).toBe('no-source')
  })

  it('migrates a whole scope and reports a blocked graph without aborting the rest', async () => {
    const root = await tempRoot()
    await writeJsonManifest(root, fullManifest(), 'good')
    await writeJsonManifest(root, fullManifest({ id: 'bad' }), 'bad')
    await writeFile(join(root, '.graphs', 'bad', 'graph.json'), '{ not json', 'utf8')
    await mkdir(join(root, '.graphs', 'empty'), { recursive: true })

    const results = await migrateScopeGraphs(root)
    expect(results.map(result => [result.graphDir.split('/').pop(), result.outcome])).toEqual([
      ['bad', 'blocked'],
      ['empty', 'no-source'],
      ['good', 'migrated'],
    ])
    expect(await graphStoreExists(join(root, '.graphs', 'good'))).toBe(true)
    expect(await graphStoreExists(join(root, '.graphs', 'bad'))).toBe(false)
  })
})

describe('rollback', () => {
  it('refuses while this process holds the store handle', async () => {
    const root = await tempRoot()
    const directory = await writeJsonManifest(root, fullManifest())
    await migrateGraphJson(directory)
    // The migration opened the handle in this process; rollback must refuse.
    const result = await rollbackGraphMigration(directory)
    expect(result.rolledBack).toBe(false)
    expect(result.reason).toMatch(/holds the store handle/)
    expect(await graphStoreExists(directory)).toBe(true)
  })

  it('restores the backup and removes the store from a fresh process (CLI)', async () => {
    const root = await tempRoot()
    const source = { ...fullManifest(), commit: 'abc123' }
    const directory = await writeJsonManifest(root, source)
    // Migrate in a child process so no handle survives in this one: rollback is
    // an offline operation, exactly like an operator running it with the host
    // stopped.
    const migrated = spawnSync(process.execPath, [CLI, '--root', root, '--apply', '--json'], {
      cwd: PACKAGE_ROOT,
      encoding: 'utf8',
    })
    expect(migrated.status).toBe(0)
    expect(JSON.parse(migrated.stdout).results[0].outcome).toBe('migrated')

    const result = spawnSync(process.execPath, [CLI, '--root', root, '--rollback', '--apply', '--json'], {
      cwd: PACKAGE_ROOT,
      encoding: 'utf8',
    })
    expect(result.status).toBe(0)
    const report = JSON.parse(result.stdout) as { results: Array<{ rolledBack: boolean }> }
    expect(report.results[0]?.rolledBack).toBe(true)

    expect(await graphStoreExists(directory)).toBe(false)
    expect(JSON.parse(await readFile(join(directory, 'graph.json'), 'utf8'))).toEqual(source)
    // The backup is kept, not consumed.
    expect(await readFile(join(directory, `graph.json${GRAPH_JSON_BACKUP_SUFFIX}`), 'utf8')).toBeDefined()
  })
})

describe('migrate-graph-store CLI', () => {
  it('dry-runs without opening stores and applies idempotently', async () => {
    const root = await tempRoot()
    await writeJsonManifest(root, fullManifest())

    const dry = spawnSync(process.execPath, [CLI, '--root', root, '--json'], { cwd: PACKAGE_ROOT, encoding: 'utf8' })
    expect(dry.status).toBe(0)
    expect(JSON.parse(dry.stdout).results[0].outcome).toBe('would-migrate')
    expect(await graphStoreExists(join(root, '.graphs', 'g1'))).toBe(false)

    const applied = spawnSync(process.execPath, [CLI, '--root', root, '--apply', '--json'], { cwd: PACKAGE_ROOT, encoding: 'utf8' })
    expect(applied.status).toBe(0)
    expect(JSON.parse(applied.stdout).results[0].outcome).toBe('migrated')

    const again = spawnSync(process.execPath, [CLI, '--root', root, '--apply', '--json'], { cwd: PACKAGE_ROOT, encoding: 'utf8' })
    expect(again.status).toBe(0)
    expect(JSON.parse(again.stdout).results[0].outcome).toBe('already')
  })

  it('exports the stored manifest as graph.json text without touching the store', async () => {
    const root = await tempRoot()
    const directory = await writeJsonManifest(root, fullManifest())
    const migrated = spawnSync(process.execPath, [CLI, '--root', root, '--apply', '--json'], {
      cwd: PACKAGE_ROOT,
      encoding: 'utf8',
    })
    expect(migrated.status).toBe(0)
    const out = join(root, 'export')
    const result = spawnSync(process.execPath, [CLI, '--root', root, '--export', '--out', out], { cwd: PACKAGE_ROOT, encoding: 'utf8' })
    expect(result.status).toBe(0)
    const exported = JSON.parse(await readFile(join(out, 'g1.graph.json'), 'utf8')) as GraphManifest
    expect(exported).toEqual(fullManifest())
    expect(await graphStoreExists(directory)).toBe(true)
  })
})
