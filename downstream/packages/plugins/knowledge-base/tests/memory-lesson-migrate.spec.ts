import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MemoryStore, memoryEntryRelPath } from '../src/memoryStore.ts'
import { SqliteMemoryMetaStore } from '../src/memoryMetaStore.ts'
import { indexPathFor, syncIndex } from '../src/ftsIndex.ts'
import { parseMemoryEntries, serializeMemoryEntry, normalizeMemoryType, type Lesson } from '../src/memoryTypes.ts'

const roots: string[] = []
const NOW = new Date('2026-12-03T10:00:00+08:00')
async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'kb-lesson-migrate-'))
  roots.push(root)
  return root
}
afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true })
})

const legacyLesson = (id: string, signature: string): Lesson => ({
  // The legacy value still parses; the store normalizes it to lesson.
  type: 'pitfall',
  id,
  createdAt: '2026-12-01T00:00:00.000Z',
  privacy: 'private',
  errorSignature: signature,
  context: '大表查询连接被重置',
  solution: '降低单次扫描行数',
} as unknown as Lesson)

/** Raw legacy document bytes (type: pitfall), as found on disk before the rename. */
const rawLegacyText = (id: string, signature: string, extra = ''): string => [
  '<!-- memory:entry -->',
  '---',
  `id: ${id}`,
  'type: pitfall',
  'createdAt: "2026-12-01T00:00:00.000Z"',
  'privacy: private',
  `errorSignature: ${signature}`,
  'context: 大表查询连接被重置',
  'solution: 降低单次扫描行数',
  extra,
  '---',
  '',
].filter(line => line !== '').join('\n')

describe('pitfall → lesson rename', () => {
  it('normalizeMemoryType maps the legacy value and parses legacy documents as lesson', () => {
    expect(normalizeMemoryType('pitfall')).toBe('lesson')
    expect(normalizeMemoryType('lesson')).toBe('lesson')
    expect(normalizeMemoryType('rule')).toBeUndefined()
    const parsed = parseMemoryEntries(rawLegacyText('mem-x', 'ECONNRESET'))
    expect(parsed.issues).toEqual([])
    expect(parsed.entries[0]!.type).toBe('lesson')
    // Write-side normalization: serializing a legacy entry emits type: lesson.
    expect(serializeMemoryEntry(legacyLesson('mem-x', 'ECONNRESET'))).toContain('type: lesson')
  })

  it('dual-reads the legacy pitfall/ directory as lesson before migration and merges without duplicating', async () => {
    const root = await tempRoot()
    const store = new MemoryStore(root, { now: () => NOW })
    await mkdir(join(root, 'pitfall'), { recursive: true })
    await writeFile(join(root, 'pitfall', 'mem-legacy.md'), rawLegacyText('mem-legacy', 'ECONNRESET'))

    const listed = await store.listEntries()
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ id: 'mem-legacy', type: 'lesson', path: 'pitfall/mem-legacy.md' })

    // An upsert with the same signature merges into the legacy entry (no second file);
    // the merge write lands at the canonical lesson/ path and removes the legacy copy.
    const merged = await store.upsertLesson({ type: 'lesson', errorSignature: 'econnreset', context: 'c2', solution: '分页重试' })
    expect(merged.merged).toBe(true)
    expect(merged.id).toBe('mem-legacy')
    expect(merged.path).toBe('lesson/mem-legacy.md')
    await expect(readFile(join(root, 'pitfall', 'mem-legacy.md'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('migration moves pitfall/ files to lesson/, rewrites the type, backs up and rolls back', async () => {
    const root = await tempRoot()
    const store = new MemoryStore(root, { now: () => NOW })
    await mkdir(join(root, 'pitfall'), { recursive: true })
    await writeFile(join(root, 'pitfall', 'mem-legacy.md'), rawLegacyText('mem-legacy', 'ECONNRESET'))

    const result = await store.migrateToPerEntry()
    expect(result.perType.lesson).toBe(1)
    expect(result.backupDir).toBeDefined()
    // Canonical path now holds the entry; the legacy file is gone.
    const text = await readFile(join(root, 'lesson', 'mem-legacy.md'), 'utf8')
    expect(parseMemoryEntries(text).entries[0]).toMatchObject({ id: 'mem-legacy', type: 'lesson' })
    await expect(readdir(join(root, 'pitfall'))).rejects.toMatchObject({ code: 'ENOENT' })
    // Backup keeps the original bytes for rollback.
    const backup = await readFile(join(root, result.backupDir!, 'pitfall', 'mem-legacy.md'), 'utf8')
    expect(backup).toContain('type: pitfall')

    // Idempotent: a second run moves nothing.
    const again = await store.migrateToPerEntry()
    expect(again.migrated).toBe(0)
    expect(again.backupDir).toBeUndefined()

    // Rollback restores the legacy file and removes the created lesson file.
    const rolled = await store.rollbackMigration(result.backupDir!)
    expect(rolled.restored).toBeGreaterThanOrEqual(1)
    expect(rolled.removed).toBeGreaterThanOrEqual(1)
    await expect(readFile(join(root, 'pitfall', 'mem-legacy.md'), 'utf8')).resolves.toContain('type: pitfall')
    await expect(readFile(join(root, 'lesson', 'mem-legacy.md'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('migration carries superseded rows along and keeps them out of recall', async () => {
    const root = await tempRoot()
    const store = new MemoryStore(root, { now: () => NOW })
    // A superseded row still sitting in the legacy directory: migration must
    // move it too (includeInactive), keeping its lifecycle markers.
    await mkdir(join(root, 'pitfall'), { recursive: true })
    await writeFile(join(root, 'pitfall', 'mem-old.md'), rawLegacyText('mem-old', 'E1', 'status: superseded\nsupersededBy: mem-other'))

    const result = await store.migrateToPerEntry()
    expect(result.perType.lesson).toBeGreaterThanOrEqual(1)
    const moved = await readFile(join(root, 'lesson', 'mem-old.md'), 'utf8')
    expect(parseMemoryEntries(moved).entries[0]).toMatchObject({ type: 'lesson', status: 'superseded', supersededBy: 'mem-other' })
    expect((await store.listEntries()).some(entry => entry.id === 'mem-old')).toBe(false)
  })

  it('SQLite authority: migration upgrades the row path/type in place and the index follows', async () => {
    const root = await tempRoot()
    const actual = join(root, 'actual')
    const memoryRoot = join(actual, 'personal', 'u1', '个人记忆图谱')
    await mkdir(join(memoryRoot, 'pitfall'), { recursive: true })
    const indexPath = indexPathFor(join(root, 'index'))
    const meta = new SqliteMemoryMetaStore({ indexPath, ownerId: 'u1', actualRoot: actual, memoryRoot })
    const store = new MemoryStore(memoryRoot, { meta, now: () => NOW })
    // A clean (zero-frontmatter) legacy pitfall file + populated authority row.
    const entry = legacyLesson('mem-clean', 'ECONNRESET')
    await writeFile(join(memoryRoot, 'pitfall', 'mem-clean.md'), '# 踩坑记录\n\nerror: ECONNRESET\n')
    await meta.putEntry(entry, 'pitfall/mem-clean.md')
    await syncIndex({ actualRoot: actual, indexPath })

    const result = await store.migrateToPerEntry()
    expect(result.perType.lesson).toBe(1)
    await syncIndex({ actualRoot: actual, indexPath })
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const row = db.prepare('SELECT entry_id, type, path, status FROM kb_memory_meta WHERE entry_id = ?').get('mem-clean') as { entry_id: string; type: string; path: string; status: string }
      expect(row).toMatchObject({ type: 'lesson', status: 'active' })
      expect(row.path.endsWith('lesson/mem-clean.md')).toBe(true)
      // The old pitfall document is gone from the index; the lesson document is searchable.
      const docs = db.prepare("SELECT path FROM kb_docs WHERE path LIKE '%个人记忆图谱%'").all() as Array<{ path: string }>
      expect(docs.some(doc => doc.path.includes('/pitfall/'))).toBe(false)
      expect(docs.some(doc => doc.path.endsWith('lesson/mem-clean.md'))).toBe(true)
    } finally {
      db.close()
    }
    expect(memoryEntryRelPath('lesson', 'mem-clean')).toBe('lesson/mem-clean.md')
  })
})
