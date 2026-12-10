import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MemoryStore, entryIsActive } from '../src/memoryStore.ts'
import { SqliteMemoryMetaStore } from '../src/memoryMetaStore.ts'
import { indexPathFor, searchMemoryIndex, syncIndex } from '../src/ftsIndex.ts'
import { parseMemoryEntries } from '../src/memoryTypes.ts'
import { resolveMemoryContext } from '../src/memoryContext.ts'

const roots: string[] = []
const NOW = new Date('2026-12-03T10:00:00+08:00')
async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'kb-memory-status-'))
  roots.push(root)
  return root
}
afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true })
})

const viewer = () => ({ userId: 'u1', isAdmin: false, isSuperAdmin: false, visibleDepartmentCodes: [] as string[] })

describe('status / superseded_by (row lifecycle)', () => {
  it('entryIsActive treats absent status as active and filters superseded/archived', () => {
    expect(entryIsActive({})).toBe(true)
    expect(entryIsActive({ status: 'active' })).toBe(true)
    expect(entryIsActive({ status: 'superseded' })).toBe(false)
    expect(entryIsActive({ status: 'archived' })).toBe(false)
  })

  it('a superseded preference keeps its file with status+supersededBy and leaves recall', async () => {
    const root = await tempRoot()
    const store = new MemoryStore(root, { now: () => NOW })
    const first = await store.upsertPreference({ type: 'preference', topic: '输出风格', value: '先给结论' })
    const changed = await store.upsertPreference({ type: 'preference', topic: '输出风格', value: '先给结论，再给证据' })
    expect(changed.superseded).toBe(first.id)

    // The old file survives as an auditable tombstone row, marked superseded.
    const oldText = await readFile(join(root, ...first.path.split('/')), 'utf8')
    const parsed = parseMemoryEntries(oldText)
    expect(parsed.issues).toEqual([])
    expect(parsed.entries[0]).toMatchObject({ id: first.id, status: 'superseded', supersededBy: changed.id })

    // Recall surfaces only the active replacement.
    const listed = await store.listEntries()
    expect(listed.map(entry => entry.id)).toEqual([changed.id])
    const index = await store.readMemoryIndex()
    expect(index.preferences).toHaveLength(1)
    expect(index.preferences[0]!.id).toBe(changed.id)
    // The superseded row is still locatable for audit/title resolution.
    expect(await store.getEntry(first.id)).toBeUndefined()
    expect(await store.entryTitleById(first.id)).toBeDefined()
  })

  it('a fact conflict marks the old fact superseded instead of deleting it', async () => {
    const root = await tempRoot()
    const store = new MemoryStore(root, { now: () => NOW })
    const first = await store.upsertFact({ type: 'fact', factKind: 'decision', key: '导出格式', statement: '默认 CSV' })
    const replaced = await store.upsertFact({ type: 'fact', factKind: 'decision', key: '导出格式', statement: '默认 XLSX' })
    expect(replaced.conflict).toBe(true)
    expect(replaced.superseded).toBe(first.id)
    const oldText = await readFile(join(root, ...first.path.split('/')), 'utf8')
    expect(parseMemoryEntries(oldText).entries[0]).toMatchObject({ status: 'superseded', supersededBy: replaced.id })
    expect((await store.listEntries()).map(entry => entry.id)).toEqual([replaced.id])
  })

  it('an explicit supersedes names an old entry of another key and marks it superseded', async () => {
    const root = await tempRoot()
    const store = new MemoryStore(root, { now: () => NOW })
    const old = await store.upsertFact({ type: 'fact', factKind: 'decision', key: '旧口径', statement: '旧说法' })
    const next = await store.upsertFact({ type: 'fact', factKind: 'decision', key: '新口径', statement: '新说法', supersedes: old.id })
    // The explicit-supersede path replaces the named entry even across keys.
    expect(next.superseded).toBe(old.id)
    const oldText = await readFile(join(root, ...old.path.split('/')), 'utf8')
    expect(parseMemoryEntries(oldText).entries[0]).toMatchObject({ status: 'superseded', supersededBy: next.id })
    expect((await store.listEntries()).map(entry => entry.id)).toEqual([next.id])
  })

  it('updateEntry can archive a row; archived rows leave recall but stay on disk', async () => {
    const root = await tempRoot()
    const store = new MemoryStore(root, { now: () => NOW })
    const written = await store.upsertPreference({ type: 'preference', topic: '旧习惯', value: 'v' })
    await store.updateEntry(written.id, { status: 'archived' })
    expect(await store.listEntries()).toHaveLength(0)
    const text = await readFile(join(root, ...written.path.split('/')), 'utf8')
    expect(parseMemoryEntries(text).entries[0]).toMatchObject({ status: 'archived' })
  })

  it('resolveMemoryContext never returns superseded/archived personal entries', async () => {
    const root = await tempRoot()
    const usersRoot = join(root, 'users')
    const memoryRoot = join(root, 'personal', 'u1', '个人记忆图谱')
    const store = new MemoryStore(memoryRoot, { now: () => NOW })
    const first = await store.upsertPreference({ type: 'preference', topic: '输出风格', value: '先给结论', privacy: 'normal' })
    const changed = await store.upsertPreference({ type: 'preference', topic: '输出风格', value: '结论先行再证据', privacy: 'normal' })
    const result = await resolveMemoryContext({
      viewer: viewer(), usersRoot, userId: 'u1', graphs: [], personalMemoryRoot: memoryRoot,
    })
    expect(result.entries.map(entry => entry.sourceId)).toEqual([changed.id])
    expect(result.entries.some(entry => entry.sourceId === first.id)).toBe(false)
  })
})

describe('status in the SQLite authority and FTS recall', () => {
  async function sqliteFixture() {
    const root = await tempRoot()
    const actual = join(root, 'actual')
    const memoryRoot = join(actual, 'personal', 'u1', '个人记忆图谱')
    await mkdir(memoryRoot, { recursive: true })
    const indexPath = indexPathFor(join(root, 'index'))
    const meta = new SqliteMemoryMetaStore({ indexPath, ownerId: 'u1', actualRoot: actual, memoryRoot })
    const store = new MemoryStore(memoryRoot, { meta, now: () => NOW })
    return { root, actual, indexPath, memoryRoot, meta, store }
  }

  it('putMemoryEntryMeta materializes status/superseded_by; searchMemoryIndex reads active only', async () => {
    const { actual, indexPath, store } = await sqliteFixture()
    const first = await store.upsertPreference({ type: 'preference', topic: '住宿标准', value: '出差住宿每晚五百元' })
    const changed = await store.upsertPreference({ type: 'preference', topic: '住宿标准', value: '出差住宿每晚六百元' })
    await syncIndex({ actualRoot: actual, indexPath })

    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const rows = db.prepare('SELECT entry_id, status, superseded_by FROM kb_memory_meta ORDER BY created_at').all() as Array<{ entry_id: string; status: string; superseded_by: string | null }>
      const old = rows.find(row => row.entry_id === first.id)!
      const current = rows.find(row => row.entry_id === changed.id)!
      expect(old).toMatchObject({ status: 'superseded', superseded_by: changed.id })
      expect(current).toMatchObject({ status: 'active', superseded_by: null })
    } finally {
      db.close()
    }

    const hits = await searchMemoryIndex({ indexPath, query: '住宿标准', ownerId: 'u1', topK: 10 })
    expect(hits.hits.length).toBeGreaterThan(0)
    expect(hits.hits.every(hit => hit.entryId === changed.id)).toBe(true)
  })

  it('upgrades a legacy kb_memory_meta table in place, preserving rows and adding status columns', async () => {
    const { indexPath } = await sqliteFixture()
    await mkdir(join(indexPath, '..'), { recursive: true })
    const seed = new DatabaseSync(indexPath)
    // The pre-entry_json authority table: NOT NULL doc/chunk, no entry_json/status.
    seed.exec(`
      CREATE TABLE kb_memory_meta (
        entry_id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, doc_id INTEGER NOT NULL, chunk_id INTEGER NOT NULL,
        type TEXT NOT NULL, privacy TEXT NOT NULL, origin TEXT, source_session TEXT, source_seqs_json TEXT,
        source_time TEXT, created_at TEXT NOT NULL, updated_at TEXT, display_title TEXT, merge_key TEXT,
        tags_json TEXT, path TEXT NOT NULL
      );
      INSERT INTO kb_memory_meta(entry_id, owner_id, doc_id, chunk_id, type, privacy, created_at, path)
      VALUES ('mem-legacy', 'u1', 1, 1, 'pitfall', 'private', '2026-12-01T00:00:00.000Z', 'personal/u1/个人记忆图谱/pitfall/mem-legacy.md');
    `)
    seed.close()
    // Any authority read runs ensureSchema → the row-preserving upgrade.
    const db = new DatabaseSync(indexPath)
    try {
      const { ensureSchema } = await import('../src/ftsIndex.ts')
      ensureSchema(db)
      const columns = (db.prepare('PRAGMA table_info(kb_memory_meta)').all() as Array<{ name: string }>).map(row => row.name)
      expect(columns).toContain('entry_json')
      expect(columns).toContain('status')
      expect(columns).toContain('superseded_by')
      const row = db.prepare('SELECT entry_id, status, superseded_by FROM kb_memory_meta').get() as { entry_id: string; status: string; superseded_by: string | null }
      expect(row).toMatchObject({ entry_id: 'mem-legacy', status: 'active', superseded_by: null })
    } finally {
      db.close()
    }
  })
})
