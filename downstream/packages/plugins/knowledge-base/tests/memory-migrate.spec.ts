import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MemoryStore,
  MEMORY_PREFERENCE_FILE,
  MEMORY_PITFALL_FILE,
  MEMORY_FACT_FILE,
  memoryEntryRelPath,
} from '../src/memoryStore.ts'
import { SqliteMemoryMetaStore } from '../src/memoryMetaStore.ts'
import { MEMORY_ENTRY_MARKER, serializeMemoryEntry } from '../src/memoryTypes.ts'
import { indexPathFor, searchMemoryIndex, syncIndex } from '../src/ftsIndex.ts'
import {
  RuleGovernanceStore,
  DEFAULT_RULE_GOVERNANCE_THRESHOLDS,
  readGovernanceSqlite,
  migrateGovernanceToSqlite,
} from '../src/ruleGovernance.ts'

const roots: string[] = []
const NOW = new Date('2026-11-12T10:00:00+08:00')
afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true })
})

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'kb-mem-migrate-'))
  roots.push(root)
  const actual = join(root, 'actual')
  const indexDir = join(root, 'index')
  const memoryRoot = join(actual, 'personal/u1/个人记忆图谱')
  await mkdir(memoryRoot, { recursive: true })
  const indexPath = indexPathFor(indexDir)
  const seam = new SqliteMemoryMetaStore({ indexPath, ownerId: 'u1', actualRoot: actual, memoryRoot })
  const store = new MemoryStore(memoryRoot, { meta: seam, now: () => NOW })
  return { root, actual, indexDir, indexPath, memoryRoot, seam, store }
}

const read = (path: string) => readFile(path, 'utf8')

describe('md 降噪 + SQLite 元信息权威（seam 模式）', () => {
  it('writes zero-frontmatter per-entry md (body + ## Sources) and populates SQLite on write', async () => {
    const { store, memoryRoot, indexPath } = await fixture()
    const written = await store.upsertPreference({ type: 'preference', topic: '输出风格', value: '先给结论', sourceSession: 'session-x', sourceSeqs: [7], tags: ['style'] })
    const text = await read(join(memoryRoot, memoryEntryRelPath('preference', written.id)))
    // 零 frontmatter / 零 entry marker：人读只有正文 + Sources。
    expect(text).not.toContain(MEMORY_ENTRY_MARKER)
    expect(text).not.toContain('createdAt:')
    expect(text).not.toContain('sourceSession:')
    expect(text).not.toContain('privacy:')
    expect(text).toContain('先给结论')
    expect(text).toContain('## Sources')
    // 纯 per-entry：不再写任何汇总文件。
    await expect(read(join(memoryRoot, MEMORY_PREFERENCE_FILE))).rejects.toMatchObject({ code: 'ENOENT' })
    // SQLite 权威 write 即 populated，承载完整元信息。
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const row = db.prepare('SELECT entry_json, owner_id, type, privacy, source_session FROM kb_memory_meta WHERE entry_id = ?').get(written.id) as { entry_json: string; owner_id: string; type: string; privacy: string; source_session: string }
      expect(row.owner_id).toBe('u1')
      expect(row.type).toBe('preference')
      expect(row.privacy).toBe('private')
      expect(row.source_session).toBe('session-x')
      const entry = JSON.parse(row.entry_json)
      expect(entry).toMatchObject({ id: written.id, topic: '输出风格', value: '先给结论', sourceSeqs: [7], tags: ['style'] })
    } finally {
      db.close()
    }
  })

  it('read path joins SQLite authority over clean md; metadata survives without frontmatter', async () => {
    const { store } = await fixture()
    const written = await store.upsertFact({ type: 'fact', factKind: 'decision', key: '导出格式', statement: '默认 CSV', app: 'data-query', scope: '导出', privacy: 'normal', sourceSession: 's1', sourceSeqs: [3] })
    const entry = await store.getEntry(written.id)
    expect(entry).toMatchObject({ id: written.id, type: 'fact', statement: '默认 CSV', app: 'data-query', scope: '导出', privacy: 'normal', sourceSession: 's1', sourceSeqs: [3] })
    expect(entry?.path).toBe(memoryEntryRelPath('fact', written.id))
  })

  it('leaves an unmigrated legacy aggregate unread until migration picks it up', async () => {
    const { store, memoryRoot } = await fixture()
    // 旧聚合带 frontmatter，尚未迁移：读取面已是纯 per-entry，不再双读旧聚合。
    const legacy = serializeMemoryEntry({ type: 'preference', id: 'mem-legacy', createdAt: '2026-11-12T02:00:00.000Z', privacy: 'private', topic: '旧偏好', value: '旧值' } as never)
    await writeFile(join(memoryRoot, MEMORY_PREFERENCE_FILE), `# 偏好\n\n${legacy}`, 'utf8')
    const entries = await store.listEntries()
    expect(entries.find(entry => entry.id === 'mem-legacy')).toBeUndefined()
    // 迁移最后一次读取旧聚合，把它搬进 per-entry 并删除汇总。
    const result = await store.migrateToPerEntry()
    expect(result.perType.preference).toBe(1)
    const migrated = await store.getEntry('mem-legacy')
    expect(migrated).toMatchObject({ topic: '旧偏好', value: '旧值' })
    await expect(read(join(memoryRoot, MEMORY_PREFERENCE_FILE))).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

describe('迁移：重写干净 + populate SQLite + 删除汇总，幂等可回滚', () => {
  it('migrates legacy aggregates to clean per-entry + SQLite, idempotent, rollback restores', async () => {
    const { store, memoryRoot, indexPath } = await fixture()
    const a = serializeMemoryEntry({ type: 'preference', id: 'mem-a', createdAt: '2026-11-12T02:00:00.000Z', privacy: 'private', topic: '输出风格', value: '先给结论' } as never)
    const b = serializeMemoryEntry({ type: 'preference', id: 'mem-b', createdAt: '2026-11-12T02:00:00.000Z', privacy: 'private', topic: '日期格式', value: 'YYYY-MM-DD' } as never)
    await writeFile(join(memoryRoot, MEMORY_PREFERENCE_FILE), `# 偏好\n\n${a}\n${b}`, 'utf8')

    const result = await store.migrateToPerEntry()
    expect(result.perType.preference).toBe(2)
    expect(result.backupDir).toBeTruthy()
    // per-entry 干净 + SQLite 权威。
    const perEntry = await read(join(memoryRoot, memoryEntryRelPath('preference', 'mem-a')))
    expect(perEntry).not.toContain(MEMORY_ENTRY_MARKER)
    expect(perEntry).toContain('先给结论')
    // 汇总文件已备份后删除。
    await expect(read(join(memoryRoot, MEMORY_PREFERENCE_FILE))).rejects.toMatchObject({ code: 'ENOENT' })
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const rows = db.prepare('SELECT entry_id FROM kb_memory_meta WHERE entry_json IS NOT NULL ORDER BY entry_id').all() as Array<{ entry_id: string }>
      expect(rows.map(row => row.entry_id)).toEqual(['mem-a', 'mem-b'])
    } finally {
      db.close()
    }
    // 迁移后读取仍无损（SQLite 权威）。
    const after = await store.listEntries()
    expect(after.filter(entry => entry.type === 'preference').map(entry => entry.id).sort()).toEqual(['mem-a', 'mem-b'])

    // 幂等：再次迁移不搬动、不产生新备份。
    const again = await store.migrateToPerEntry()
    expect(again.migrated).toBe(0)
    expect(again.backupDir).toBeUndefined()

    // 回滚：还原旧 frontmatter 聚合，删除迁移新建的 per-entry。
    const rollback = await store.rollbackMigration(result.backupDir!)
    expect(rollback.removed).toBe(2)
    expect(rollback.restored).toBe(1)
    const restoredAgg = await read(join(memoryRoot, MEMORY_PREFERENCE_FILE))
    expect(restoredAgg).toContain(MEMORY_ENTRY_MARKER)
    await expect(read(join(memoryRoot, memoryEntryRelPath('preference', 'mem-a')))).rejects.toMatchObject({ code: 'ENOENT' })
    // 回滚还原的是迁移前的文件字节（供旧版本代码读取）；当前读取面仍是纯 per-entry。
    const rolled = await store.listEntries()
    expect(rolled.filter(entry => entry.type === 'preference')).toHaveLength(0)
  })
})

describe('治理计数权威迁到 SQLite（阈值/衰减不变，纯计数）', () => {
  it('records signals and applies decisions in SQLite; JSON is a compat mirror', async () => {
    const { root, indexPath } = await fixture()
    const usersRoot = join(root, 'users')
    const store = new RuleGovernanceStore(usersRoot, { indexPath })
    const thresholds = DEFAULT_RULE_GOVERNANCE_THRESHOLDS
    const now = '2026-11-12T10:00:00.000Z'
    // 4 条 violation（> 阈值 3）→ enforced（纯计数，不看置信度）。
    await store.recordSignals('u1', [
      { ruleId: 'r1', graphId: 'g1', kind: 'violation' },
      { ruleId: 'r1', graphId: 'g1', kind: 'violation' },
      { ruleId: 'r1', graphId: 'g1', kind: 'violation' },
      { ruleId: 'r1', graphId: 'g1', kind: 'violation' },
    ], thresholds, now)
    const decisions = await store.applyDecisions('u1', thresholds, now)
    expect(decisions.enforced).toEqual([{ ruleId: 'r1', graphId: 'g1' }])
    // SQLite 权威承载决策。
    const sqlite = await readGovernanceSqlite(indexPath, 'u1')
    expect(sqlite?.rules.find(rule => rule.ruleId === 'r1')?.enforced).toBe(true)
    // 读取面以 SQLite 为权威。
    const state = await store.read('u1')
    expect(state?.rules.find(rule => rule.ruleId === 'r1')?.enforced).toBe(true)
    // JSON 兼容镜像仍存在（回退/旧代码可读）。
    const json = JSON.parse(await readFile(join(usersRoot, 'u1', 'rule-governance.json'), 'utf8'))
    expect(json.rules.find((rule: { ruleId: string }) => rule.ruleId === 'r1').enforced).toBe(true)
  })

  it('legacy low-confidence events count under pure counting; pendingReview is dropped (SQLite)', async () => {
    const { root, indexPath } = await fixture()
    const usersRoot = join(root, 'users')
    const now = '2026-11-12T10:00:00.000Z'
    // 旧 JSON 权威带 confidence/pendingReview；迁移后纯计数，低置信事件同样计数。
    const legacy = {
      version: 1, userId: 'u1', updatedAt: now,
      rules: [{
        ruleId: 'r2', graphId: 'g1', missCount: 0, violationCount: 0,
        missEvents: [],
        violationEvents: Array.from({ length: 4 }, () => ({ at: now, confidence: 0.4 })),
        pendingReview: [{ ruleId: 'r2', graphId: 'g1', at: now, confidence: 0.4 }],
        enforced: false, promoted: false, updatedAt: now,
      }],
    }
    await mkdir(join(usersRoot, 'u1'), { recursive: true })
    await writeFile(join(usersRoot, 'u1', 'rule-governance.json'), JSON.stringify(legacy), 'utf8')
    const migrated = await migrateGovernanceToSqlite({ indexPath, usersRoot, userId: 'u1' })
    expect(migrated.migrated).toBe(1)

    const store = new RuleGovernanceStore(usersRoot, { indexPath })
    const decisions = await store.applyDecisions('u1', DEFAULT_RULE_GOVERNANCE_THRESHOLDS, now)
    expect(decisions.enforced).toEqual([{ ruleId: 'r2', graphId: 'g1' }])
    const sqlite = await readGovernanceSqlite(indexPath, 'u1')
    const record = sqlite?.rules.find(rule => rule.ruleId === 'r2')
    expect(record?.enforced).toBe(true)
    expect((record as unknown as Record<string, unknown>).pendingReview).toBeUndefined()
  })

  it('migrateGovernanceToSqlite seeds from legacy JSON once, idempotent', async () => {
    const { root, indexPath } = await fixture()
    const usersRoot = join(root, 'users')
    // 先以 JSON 权威写入旧计数。
    const jsonStore = new RuleGovernanceStore(usersRoot)
    await jsonStore.recordSignals('u1', [{ ruleId: 'r3', graphId: 'g1', kind: 'miss' }], DEFAULT_RULE_GOVERNANCE_THRESHOLDS, '2026-11-12T10:00:00.000Z')
    const first = await migrateGovernanceToSqlite({ indexPath, usersRoot, userId: 'u1' })
    expect(first.migrated).toBe(1)
    expect(first.skipped).toBe(false)
    const second = await migrateGovernanceToSqlite({ indexPath, usersRoot, userId: 'u1' })
    expect(second.skipped).toBe(true)
    const sqlite = await readGovernanceSqlite(indexPath, 'u1')
    expect(sqlite?.rules.find(rule => rule.ruleId === 'r3')).toBeTruthy()
  })
})

describe('P0/P1 不破坏：干净 md 仍单 chunk 入 FTS、memory_search query 召回', () => {
  it('indexes clean per-entry md via entry_json as one atomic chunk, no double-index', async () => {
    const { store, actual, indexPath } = await fixture()
    const written = await store.upsertPreference({ type: 'preference', topic: '住宿标准', value: '出差住宿每晚五百元' })
    await syncIndex({ actualRoot: actual, indexPath })
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const chunks = db.prepare('SELECT id FROM kb_chunks WHERE chunk_key = ?').all(written.id)
      expect(chunks).toHaveLength(1)
      const meta = db.prepare('SELECT entry_id, doc_id, chunk_id FROM kb_memory_meta WHERE entry_id = ?').get(written.id) as { entry_id: string; doc_id: number; chunk_id: number }
      expect(meta.doc_id).toBeGreaterThan(0)
      expect(meta.chunk_id).toBeGreaterThan(0)
    } finally {
      db.close()
    }
    const result = await searchMemoryIndex({ indexPath, query: '住宿标准', ownerId: 'u1', topK: 10 })
    expect(result.hits.some(hit => hit.entryId === written.id)).toBe(true)
  })

  it('no aggregate file is written or indexed; per-entry carries the chunk', async () => {
    const { store, actual, indexPath } = await fixture()
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K', statement: 'V' })
    await syncIndex({ actualRoot: actual, indexPath })
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const aggDoc = db.prepare('SELECT id FROM kb_docs WHERE path LIKE ?').all('%个人记忆图谱/事实.md')
      expect(aggDoc).toHaveLength(0)
    } finally {
      db.close()
    }
  })
})
