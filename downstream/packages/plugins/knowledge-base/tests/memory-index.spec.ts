import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  indexStats,
  indexPathFor,
  searchIndex,
  searchMemoryIndex,
  syncIndex,
} from '../src/ftsIndex.ts'
import { MemoryStore } from '../src/memoryStore.ts'
import { serializeMemoryEntry } from '../src/memoryTypes.ts'

const roots: string[] = []
const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'kb-mem-index-'))
  roots.push(root)
  const actual = join(root, 'actual')
  const indexDir = join(root, 'index')
  await mkdir(join(actual, 'personal/u1/个人记忆图谱'), { recursive: true })
  await mkdir(join(actual, 'personal/u2/个人记忆图谱'), { recursive: true })
  return { root, actual, indexDir, indexPath: indexPathFor(indexDir) }
}
afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true })
})

const caller = { callerId: 'u1', departmentCodes: [], global: true }
const canRead = async () => true

describe('external-content FTS (P0-1)', () => {
  it('creates kb_chunks_fts as an external-content index over kb_chunks', async () => {
    const { actual, indexPath } = await fixture()
    await writeFile(join(actual, 'personal/u1/制度.md'), '# 制度\n\n出差住宿标准为每晚五百元。')
    await syncIndex({ actualRoot: actual, indexPath })
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const row = db.prepare("SELECT sql FROM sqlite_master WHERE name='kb_chunks_fts'").get() as { sql: string }
      expect(row.sql).toContain("content='kb_chunks'")
      expect(row.sql).toContain("content_rowid='id'")
    } finally {
      db.close()
    }
  })

  it('migrates a legacy content-copy FTS table by rebuilding from kb_chunks', async () => {
    const { indexPath } = await fixture()
    await mkdir(join(indexPath, '..'), { recursive: true })
    const seed = new DatabaseSync(indexPath)
    seed.exec(`
      CREATE TABLE kb_docs (id INTEGER PRIMARY KEY, path TEXT, mtime INTEGER, hash TEXT, title TEXT, scope TEXT, owner_id TEXT, department_code TEXT);
      CREATE TABLE kb_chunks (id INTEGER PRIMARY KEY, doc_id INTEGER, path TEXT, line INTEGER, ord INTEGER, chunk_key TEXT, heading TEXT, content TEXT);
      CREATE VIRTUAL TABLE kb_chunks_fts USING fts5(content, tokenize='trigram');
      INSERT INTO kb_docs VALUES (1, 'global/x.md', 1, 'h', 'x', 'global', NULL, NULL);
      INSERT INTO kb_chunks VALUES (1, 1, 'global/x.md', 1, 0, 'k', 'h', '出差住宿标准为每晚五百元');
      INSERT INTO kb_chunks_fts(rowid, content) VALUES (1, '出差住宿标准为每晚五百元');
    `)
    seed.close()
    // indexStats runs ensureSchema, which detects the legacy table and rebuilds it.
    await indexStats(indexPath)
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const row = db.prepare("SELECT sql FROM sqlite_master WHERE name='kb_chunks_fts'").get() as { sql: string }
      expect(row.sql).toContain("content='kb_chunks'")
      const hits = db.prepare("SELECT rowid FROM kb_chunks_fts WHERE kb_chunks_fts MATCH '住宿标准'").all()
      expect(hits).toHaveLength(1)
    } finally {
      db.close()
    }
    // kb_search behavior is unchanged after migration.
    const found = await searchIndex({ indexPath, query: '住宿标准', topK: 5, caller, canRead })
    expect(found.hits[0]).toMatchObject({ path: 'global/x.md' })
  })
})

describe('memory entry atomic chunks (P0-2/5)', () => {
  it('indexes each legacy aggregate entry as one atomic chunk with metadata', async () => {
    const { actual, indexPath } = await fixture()
    const memoryRoot = join(actual, 'personal/u1/个人记忆图谱')
    const a = serializeMemoryEntry({ type: 'preference', id: 'mem-a', createdAt: '2026-11-12T02:00:00.000Z', privacy: 'private', topic: '输出风格', value: '先给结论' } as never)
    const b = serializeMemoryEntry({ type: 'preference', id: 'mem-b', createdAt: '2026-11-12T02:00:00.000Z', privacy: 'private', topic: '日期格式', value: 'YYYY-MM-DD' } as never)
    await writeFile(join(memoryRoot, '偏好.md'), `# 偏好\n\n${a}\n${b}`)
    await syncIndex({ actualRoot: actual, indexPath })
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const chunks = db.prepare("SELECT chunk_key, content FROM kb_chunks WHERE path LIKE '%个人记忆图谱%' ORDER BY chunk_key").all() as Array<{ chunk_key: string; content: string }>
      expect(chunks.map(chunk => chunk.chunk_key)).toEqual(['mem-a', 'mem-b'])
      const meta = db.prepare('SELECT entry_id, owner_id, type, privacy FROM kb_memory_meta ORDER BY entry_id').all() as Array<{ entry_id: string; owner_id: string; type: string; privacy: string }>
      expect(meta).toEqual([
        { entry_id: 'mem-a', owner_id: 'u1', type: 'preference', privacy: 'private' },
        { entry_id: 'mem-b', owner_id: 'u1', type: 'preference', privacy: 'private' },
      ])
    } finally {
      db.close()
    }
  })

  it('does not double-index an entry present in both per-entry file and aggregate view', async () => {
    const { actual, indexPath } = await fixture()
    const store = new MemoryStore(join(actual, 'personal/u1/个人记忆图谱'))
    const written = await store.upsertPreference({ type: 'preference', topic: '输出风格', value: '先给结论' })
    // The store no longer writes aggregates; a LEGACY aggregate left on disk with
    // the same entry must still not produce a second chunk (skipIds dedup).
    const entry = await store.getEntry(written.id)
    await writeFile(
      join(actual, 'personal/u1/个人记忆图谱/偏好.md'),
      `# 偏好\n\n${serializeMemoryEntry(entry!)}`,
      'utf8',
    )
    await syncIndex({ actualRoot: actual, indexPath })
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const rows = db.prepare('SELECT entry_id FROM kb_memory_meta').all() as Array<{ entry_id: string }>
      expect(rows.map(row => row.entry_id)).toEqual([written.id])
      const chunks = db.prepare("SELECT id FROM kb_chunks WHERE chunk_key = ?").all(written.id)
      expect(chunks).toHaveLength(1)
    } finally {
      db.close()
    }
  })
})

describe('memory FTS recall (P0-3)', () => {
  it('searchMemoryIndex returns only the caller own entries, ranked, privacy-filtered', async () => {
    const { actual, indexPath } = await fixture()
    const u1 = new MemoryStore(join(actual, 'personal/u1/个人记忆图谱'))
    await u1.upsertPreference({ type: 'preference', topic: '住宿标准', value: '出差住宿每晚五百元' })
    await u1.upsertPreference({ type: 'preference', topic: '无关主题', value: '完全无关的内容' })
    await u1.upsertFact({ type: 'fact', factKind: 'decision', key: 'secret-key', statement: '敏感事实', privacy: 'sensitive', credentialRef: 'CRED_X' })
    const u2 = new MemoryStore(join(actual, 'personal/u2/个人记忆图谱'))
    await u2.upsertPreference({ type: 'preference', topic: '住宿标准', value: '别人的住宿记忆' })
    await syncIndex({ actualRoot: actual, indexPath })

    const result = await searchMemoryIndex({ indexPath, query: '住宿标准', ownerId: 'u1', topK: 10 })
    expect(result.hits.length).toBeGreaterThan(0)
    for (const hit of result.hits) {
      expect(hit.ownerId).toBe('u1')
      expect(['normal', 'private']).toContain(hit.privacy)
    }
    // The matching entry ranks first; the unrelated one is not returned.
    expect(result.hits[0]?.snippet).toContain('住宿')
    expect(result.hits.some(hit => hit.snippet.includes('完全无关'))).toBe(false)
    // Another user's memory is never returned.
    const other = await searchMemoryIndex({ indexPath, query: '住宿标准', ownerId: 'u2', topK: 10 })
    expect(other.hits.every(hit => hit.ownerId === 'u2')).toBe(true)
  })
})
